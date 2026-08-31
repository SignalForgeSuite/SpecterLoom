"""Official National Weather Service active-alert GeoJSON adapter."""

from __future__ import annotations

import hashlib
import json
import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable
from urllib.parse import urlparse

import httpx

from .base import SourceAdapter, SourceMetadata
from ..domain import EventObservationInput, FeedHealthSnapshot
from ..models import FeedHealthState, FreshnessState, VerificationState

NWS_ALERTS_URL = "https://api.weather.gov/alerts/active"
MAX_RESPONSE_BYTES = 20 * 1024 * 1024
MAX_TEXT = 100_000
RETRY_BACKOFF_SECONDS = (0.1, 0.25)
TOTAL_TIMEOUT_SECONDS = 25.0


def _text(value: Any, maximum: int = MAX_TEXT) -> str | None:
    return value.strip()[:maximum] if isinstance(value, str) and value.strip() else None


def _time(value: Any, field: str, *, required: bool = False) -> datetime | None:
    if value is None and not required:
        return None
    if not isinstance(value, str) or len(value) > 64:
        raise ValueError(f"NWS {field} must be an ISO timestamp")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"NWS {field} must be an ISO timestamp") from exc
    if parsed.tzinfo is None:
        raise ValueError(f"NWS {field} must include a timezone")
    return parsed.astimezone(timezone.utc)


def _geometry(value: Any) -> dict[str, Any] | None:
    if value is None:
        return None
    if not isinstance(value, dict) or value.get("type") not in {"Polygon", "MultiPolygon"}:
        raise ValueError("NWS geometry must be Polygon, MultiPolygon, or null")
    coordinates = value.get("coordinates")
    polygons = coordinates if value["type"] == "MultiPolygon" else [coordinates]
    if not isinstance(polygons, list) or not polygons or len(polygons) > 500:
        raise ValueError("NWS geometry has invalid polygon coordinates")
    count = 0
    for polygon in polygons:
        if not isinstance(polygon, list) or not polygon:
            raise ValueError("NWS polygon must contain rings")
        for ring in polygon:
            if not isinstance(ring, list) or len(ring) < 4:
                raise ValueError("NWS polygon ring is invalid")
            for point in ring:
                count += 1
                if count > 50_000 or not isinstance(point, list) or len(point) < 2:
                    raise ValueError("NWS geometry exceeds safety limits")
                lon, lat = point[:2]
                if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in (lon, lat)) or not (-180 <= lon <= 180 and -90 <= lat <= 90):
                    raise ValueError("NWS geometry coordinate is out of range")
            if ring[0][:2] != ring[-1][:2]:
                raise ValueError("NWS polygon ring must be closed")
    return {"type": value["type"], "coordinates": coordinates}


class NWSAlertsAdapter(SourceAdapter):
    metadata = SourceMetadata(
        id="nws-alerts", name="National Weather Service Alerts", source_type="WEATHER_ALERT",
        version="NWS API GeoJSON", license="Official U.S. Government weather alert data.",
        attribution="National Weather Service", geography="UNITED STATES", requires_credentials=False,
        supports_history=True, supports_live=True, supports_offline_cache=True, poll_interval=timedelta(minutes=5),
    )

    def __init__(self, *, client: httpx.AsyncClient | None = None) -> None:
        self._client = client
        self.last_retry_count = 0

    async def _request_payload_once(self) -> dict[str, Any]:
        parsed = urlparse(NWS_ALERTS_URL)
        if parsed.scheme != "https" or parsed.hostname != "api.weather.gov":
            raise RuntimeError("NWS endpoint safety policy rejected the URL")
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(
            timeout=httpx.Timeout(connect=5.0, read=15.0, write=5.0, pool=5.0), follow_redirects=False,
            headers={"User-Agent": "SpecterLoom/0.3 (weather-alert monitor; contact: support@kreativeconsultinglabs.com)"},
        )
        try:
            async with client.stream("GET", NWS_ALERTS_URL, headers={"Accept": "application/geo+json, application/ld+json, application/json", "User-Agent": "SpecterLoom/0.3 (weather-alert monitor; contact: support@kreativeconsultinglabs.com)"}) as response:
                if response.is_redirect:
                    raise RuntimeError("NWS returned an unexpected redirect")
                response.raise_for_status()
                if "json" not in response.headers.get("content-type", "").lower():
                    raise ValueError("NWS returned a non-JSON content type")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE_BYTES:
                        raise ValueError("NWS response exceeded the configured size limit")
            payload = json.loads(body)
            if not isinstance(payload, dict):
                raise ValueError("NWS payload must be an object")
            return payload
        finally:
            if owns_client:
                await client.aclose()

    async def _request_payload(self) -> dict[str, Any]:
        self.last_retry_count = 0
        for attempt in range(3):
            try:
                async with asyncio.timeout(TOTAL_TIMEOUT_SECONDS):
                    return await self._request_payload_once()
            except (httpx.TimeoutException, httpx.TransportError, httpx.HTTPStatusError) as exc:
                retryable = not isinstance(exc, httpx.HTTPStatusError) or exc.response.status_code == 429 or exc.response.status_code >= 500
                if not retryable or attempt == 2:
                    setattr(exc, "retry_count", self.last_retry_count)
                    raise
                self.last_retry_count += 1
                await asyncio.sleep(RETRY_BACKOFF_SECONDS[attempt])
        raise AssertionError("bounded NWS retry loop exhausted")

    async def fetch(self, **query: Any) -> Iterable[Any]:
        if query:
            raise ValueError("The NWS active-alert endpoint does not accept adapter query parameters")
        payload = await self._request_payload()
        if payload.get("type") != "FeatureCollection" or not isinstance(payload.get("features"), list):
            raise ValueError("NWS payload is not a GeoJSON FeatureCollection")
        return payload["features"]

    async def health_check(self) -> FeedHealthSnapshot:
        now = datetime.now(timezone.utc)
        try:
            await self._request_payload()
            return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.HEALTHY, last_attempt_at=now, last_success_at=now)
        except Exception as exc:
            return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.DEGRADED, last_attempt_at=now, last_failure_at=now, consecutive_failures=1, last_error=str(exc)[:500])

    def normalize(self, record: Any) -> EventObservationInput:
        if not isinstance(record, dict) or record.get("type") != "Feature" or not isinstance(record.get("properties"), dict):
            raise ValueError("NWS alert must be a GeoJSON Feature")
        props = record["properties"]
        external_id = _text(record.get("id") or props.get("id"), 512)
        if not external_id:
            raise ValueError("NWS alert is missing an ID")
        sent = _time(props.get("sent"), "sent", required=True)
        assert sent is not None
        retrieved = datetime.now(timezone.utc)
        geometry = _geometry(record.get("geometry"))
        event = _text(props.get("event"), 256)
        headline = _text(props.get("headline"), 1024)
        label = headline or event or f"NWS alert {external_id}"
        source_reference = external_id if external_id.startswith("https://api.weather.gov/alerts/") else None
        effective = _time(props.get("effective"), "effective")
        onset = _time(props.get("onset"), "onset")
        expires = _time(props.get("expires"), "expires")
        ends = _time(props.get("ends"), "ends")
        retained = {
            "event": event, "headline": headline, "description": _text(props.get("description")),
            "instruction": _text(props.get("instruction")), "severity": _text(props.get("severity"), 64),
            "certainty": _text(props.get("certainty"), 64), "urgency": _text(props.get("urgency"), 64),
            "status": _text(props.get("status"), 64), "message_type": _text(props.get("messageType"), 64),
            "sender_name": _text(props.get("senderName"), 512), "area_desc": _text(props.get("areaDesc"), 4096),
            "affected_zone_codes": [z[:512] for z in props.get("affectedZones", []) if isinstance(z, str)][:1000] if isinstance(props.get("affectedZones"), list) else [],
            "sent_at": sent.isoformat(), "effective_at": effective.isoformat() if effective else None,
            "onset_at": onset.isoformat() if onset else None,
            "expires_at": expires.isoformat() if expires else None,
            "ends_at": ends.isoformat() if ends else None,
            "geometry_available": geometry is not None, "source_authoritative_for_issuance": True,
        }
        stable = json.dumps({"id": external_id, "geometry": geometry, **retained}, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        observation = EventObservationInput(
            event_type="WEATHER_ALERT", label=label[:512], latitude=None, longitude=None, geometry=geometry,
            observed_at=sent, source_updated_at=sent, retrieved_at=retrieved, first_observed=retrieved,
            last_observed=retrieved, source_id=self.metadata.id, source_record_id=external_id,
            source_reference=source_reference, confidence=None, verification_state=VerificationState.SOURCE_REPORTED,
            freshness_state=FreshnessState.UNKNOWN, severity=retained["severity"], status=retained["status"],
            properties=retained, raw_evidence_ref=source_reference or NWS_ALERTS_URL,
            evidence_hash=hashlib.sha256(stable.encode()).hexdigest(), tags=["NWS", "WEATHER", "ALERT"],
        )
        observation.freshness_state = self.get_freshness(observation)
        return self.validate(observation)

    def validate(self, observation: EventObservationInput) -> EventObservationInput:
        if observation.source_id != self.metadata.id or observation.event_type != "WEATHER_ALERT":
            raise ValueError("Observation does not belong to NWS alerts")
        return EventObservationInput.model_validate(observation)

    def deduplicate(self, observations: Iterable[EventObservationInput]) -> list[EventObservationInput]:
        return list({item.source_record_id: item for item in observations}.values())

    def get_freshness(self, observation: EventObservationInput) -> FreshnessState:
        expires = _time(observation.properties.get("expires_at"), "expires")
        now = datetime.now(timezone.utc)
        if expires and expires <= now:
            return FreshnessState.STALE
        return FreshnessState.LIVE if now - observation.observed_at <= timedelta(hours=1) else FreshnessState.RECENT
