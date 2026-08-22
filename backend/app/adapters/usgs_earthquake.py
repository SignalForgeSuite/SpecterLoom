"""Official USGS Earthquake Hazards Program GeoJSON source adapter."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable
from urllib.parse import urlparse

import httpx

from .base import SourceAdapter, SourceMetadata
from ..domain import EventObservationInput, FeedHealthSnapshot
from ..models import FeedHealthState, FreshnessState, VerificationState

USGS_FEED_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson"
MAX_RESPONSE_BYTES = 12 * 1024 * 1024


def _utc_from_millis(value: Any, field: str) -> datetime:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        raise ValueError(f"USGS {field} must be epoch milliseconds")
    return datetime.fromtimestamp(value / 1000, tz=timezone.utc)


def _optional_number(value: Any) -> float | int | None:
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None


class USGSEarthquakeAdapter(SourceAdapter):
    metadata = SourceMetadata(
        id="usgs-earthquake",
        name="USGS Earthquake Hazards Program",
        source_type="EARTHQUAKE",
        version="GeoJSON feed v1.0",
        license="U.S. Geological Survey data; public-domain U.S. Government work. Attribution requested.",
        attribution="USGS",
        geography="GLOBAL",
        requires_credentials=False,
        supports_history=True,
        supports_live=True,
        supports_offline_cache=True,
        poll_interval=timedelta(minutes=5),
    )

    def __init__(self, *, client: httpx.AsyncClient | None = None) -> None:
        self._client = client

    async def _request_payload(self) -> dict[str, Any]:
        parsed = urlparse(USGS_FEED_URL)
        if parsed.scheme != "https" or parsed.hostname != "earthquake.usgs.gov":
            raise RuntimeError("USGS endpoint safety policy rejected the URL")
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(
            timeout=httpx.Timeout(15.0, connect=5.0),
            follow_redirects=False,
            headers={"User-Agent": "SpecterLoom/0.3 (+local situational-awareness operator)"},
        )
        try:
            async with client.stream("GET", USGS_FEED_URL, headers={"Accept": "application/geo+json, application/json"}) as response:
                if response.is_redirect:
                    raise RuntimeError("USGS feed returned an unexpected redirect")
                response.raise_for_status()
                content_type = response.headers.get("content-type", "").lower()
                if "json" not in content_type and "geo+json" not in content_type:
                    raise ValueError("USGS feed returned a non-JSON content type")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE_BYTES:
                        raise ValueError("USGS response exceeded the configured size limit")
            payload = json.loads(body)
            if not isinstance(payload, dict):
                raise ValueError("USGS payload must be an object")
            return payload
        finally:
            if owns_client:
                await client.aclose()

    async def health_check(self) -> FeedHealthSnapshot:
        attempted = datetime.now(timezone.utc)
        try:
            await self._request_payload()
            return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.HEALTHY, last_attempt_at=attempted, last_success_at=attempted)
        except (httpx.HTTPError, ValueError, RuntimeError, json.JSONDecodeError) as exc:
            return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.DEGRADED, last_attempt_at=attempted, last_failure_at=attempted, consecutive_failures=1, last_error=str(exc)[:500])

    async def fetch(self, **query: Any) -> Iterable[Any]:
        if query:
            raise ValueError("The fixed USGS past-day feed does not accept query parameters")
        payload = await self._request_payload()
        if payload.get("type") != "FeatureCollection" or not isinstance(payload.get("features"), list):
            raise ValueError("USGS payload is not a GeoJSON FeatureCollection")
        return payload["features"]

    def normalize(self, record: Any) -> EventObservationInput:
        if not isinstance(record, dict) or record.get("type") != "Feature":
            raise ValueError("USGS record must be a GeoJSON Feature")
        event_id, properties, geometry = record.get("id"), record.get("properties"), record.get("geometry")
        if not isinstance(event_id, str) or not event_id.strip() or not isinstance(properties, dict) or not isinstance(geometry, dict):
            raise ValueError("USGS feature is missing identity, properties, or geometry")
        coordinates = geometry.get("coordinates")
        if geometry.get("type") != "Point" or not isinstance(coordinates, list) or len(coordinates) < 2:
            raise ValueError("USGS feature geometry must be a Point")
        longitude, latitude = coordinates[0], coordinates[1]
        if not all(isinstance(value, (int, float)) and not isinstance(value, bool) for value in (longitude, latitude)):
            raise ValueError("USGS coordinates must be numeric")
        observed_at = _utc_from_millis(properties.get("time"), "time")
        updated_at = _utc_from_millis(properties.get("updated"), "updated")
        retrieved_at = datetime.now(timezone.utc)
        title = properties.get("title") if isinstance(properties.get("title"), str) else None
        place = properties.get("place") if isinstance(properties.get("place"), str) else None
        label = (title or place or f"USGS earthquake {event_id}").strip()
        source_url = properties.get("url") if isinstance(properties.get("url"), str) and properties["url"].startswith("https://earthquake.usgs.gov/") else None
        retained = {
            "usgs_event_id": event_id,
            "magnitude": _optional_number(properties.get("mag")),
            "place": place,
            "title": title,
            "depth_km": _optional_number(coordinates[2]) if len(coordinates) > 2 else None,
            "status": properties.get("status") if isinstance(properties.get("status"), str) else None,
            "alert": properties.get("alert") if isinstance(properties.get("alert"), str) else None,
            "significance": _optional_number(properties.get("sig")),
            "felt": _optional_number(properties.get("felt")),
            "tsunami": bool(properties.get("tsunami")) if properties.get("tsunami") in (0, 1, False, True) else None,
            "event_detail_url": properties.get("detail") if isinstance(properties.get("detail"), str) else None,
            "network": properties.get("net") if isinstance(properties.get("net"), str) else None,
            "event_code": properties.get("code") if isinstance(properties.get("code"), str) else None,
            "event_kind": properties.get("type") if isinstance(properties.get("type"), str) else None,
            "coordinates": [longitude, latitude, _optional_number(coordinates[2]) if len(coordinates) > 2 else None],
            "source_time_ms": properties.get("time"),
            "source_updated_ms": properties.get("updated"),
        }
        stable_evidence = json.dumps(retained, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        observation = EventObservationInput(
            event_type="EARTHQUAKE", label=label, latitude=float(latitude), longitude=float(longitude),
            geometry={"type": "Point", "coordinates": retained["coordinates"]}, observed_at=observed_at,
            source_updated_at=updated_at, retrieved_at=retrieved_at, first_observed=retrieved_at,
            last_observed=retrieved_at, source_id=self.metadata.id, source_record_id=event_id,
            source_reference=source_url, confidence=None, verification_state=VerificationState.SOURCE_REPORTED,
            freshness_state=FreshnessState.UNKNOWN, status=retained["status"], properties=retained,
            raw_evidence_ref=source_url or USGS_FEED_URL,
            evidence_hash=hashlib.sha256(stable_evidence.encode("utf-8")).hexdigest(), tags=["USGS", "EARTHQUAKE"],
        )
        observation.freshness_state = self.get_freshness(observation)
        return self.validate(observation)

    def validate(self, observation: EventObservationInput) -> EventObservationInput:
        if observation.source_id != self.metadata.id or observation.event_type != "EARTHQUAKE":
            raise ValueError("Observation does not belong to the USGS earthquake source")
        if observation.source_updated_at and observation.source_updated_at < observation.observed_at:
            raise ValueError("USGS updated time precedes event time")
        return EventObservationInput.model_validate(observation)

    def deduplicate(self, observations: Iterable[EventObservationInput]) -> list[EventObservationInput]:
        unique: dict[str, EventObservationInput] = {}
        for observation in observations:
            current = unique.get(observation.source_record_id)
            if current is None or (observation.source_updated_at or observation.observed_at) > (current.source_updated_at or current.observed_at):
                unique[observation.source_record_id] = observation
        return list(unique.values())

    def get_freshness(self, observation: EventObservationInput) -> FreshnessState:
        age = datetime.now(timezone.utc) - observation.observed_at
        if age <= timedelta(minutes=15): return FreshnessState.LIVE
        if age <= timedelta(hours=24): return FreshnessState.RECENT
        return FreshnessState.STALE
