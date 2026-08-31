"""Official DriveBC Open511 road-event adapter.

The adapter deliberately uses only the documented, public Open511 endpoint.  It
does not geocode textual locations and therefore never manufactures geometry.
"""
from __future__ import annotations

import hashlib
import json
import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

import httpx

from .base import SourceAdapter, SourceMetadata
from ..domain import EventObservationInput, FeedHealthSnapshot
from ..models import FeedHealthState, FreshnessState, VerificationState

DRIVEBC_OPEN511_URL = "https://api.open511.gov.bc.ca/events"
MAX_RESPONSE_BYTES = 12 * 1024 * 1024
MAX_RECORDS = 10_000
RETRY_BACKOFF_SECONDS = (0.1, 0.25)
TOTAL_TIMEOUT_SECONDS = 35.0


def _text(value: Any, maximum: int = 512) -> str | None:
    if not isinstance(value, (str, int)) or isinstance(value, bool): return None
    return str(value).strip()[:maximum] or None


def _time(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip(): return None
    try: parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError: return None
    return parsed.replace(tzinfo=parsed.tzinfo or timezone.utc).astimezone(timezone.utc)


def _geometry(value: Any) -> tuple[dict[str, Any] | None, float | None, float | None]:
    if value is None: return None, None, None
    if not isinstance(value, dict): raise ValueError("Open511 geography must be GeoJSON")
    kind, coordinates = value.get("type"), value.get("coordinates")
    if kind not in {"Point", "LineString", "MultiLineString", "Polygon", "MultiPolygon"}: raise ValueError("Unsupported Open511 geometry type")
    def validate(node: Any) -> None:
        if isinstance(node, list) and len(node) >= 2 and all(isinstance(part, (int, float)) and not isinstance(part, bool) for part in node[:2]):
            if not -180 <= node[0] <= 180 or not -90 <= node[1] <= 90: raise ValueError("Open511 coordinate is outside WGS84 bounds")
            return
        if not isinstance(node, list) or not node: raise ValueError("Open511 geometry has invalid coordinates")
        for child in node: validate(child)
    validate(coordinates)
    latitude = float(coordinates[1]) if kind == "Point" else None
    longitude = float(coordinates[0]) if kind == "Point" else None
    return {"type": kind, "coordinates": coordinates}, latitude, longitude


EVENT_TYPES = {
    "CONSTRUCTION": "CONSTRUCTION", "SPECIAL_EVENT": "TRAFFIC_INCIDENT",
    "INCIDENT": "TRAFFIC_INCIDENT", "WEATHER_CONDITION": "HAZARD",
    "ROAD_CONDITION": "HAZARD", "CLOSURE": "ROAD_CLOSURE",
}


class DriveBCOpen511Adapter(SourceAdapter):
    metadata = SourceMetadata(
        id="drivebc-open511", name="DriveBC Open511 road events", source_type="ROAD_TRANSPORT",
        version="Open511", license="Open Government Licence – British Columbia",
        attribution="Source: DriveBC, Province of British Columbia (Open511)",
        geography="BRITISH COLUMBIA, CANADA", requires_credentials=False, supports_history=False,
        supports_live=True, supports_offline_cache=True, poll_interval=timedelta(minutes=5),
        rate_limit="No published numeric limit; SpecterLoom polls no faster than every 5 minutes.")

    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self._client = client
        self.last_retry_count = 0

    async def _fetch_once(self) -> Iterable[Any]:
        owns = self._client is None
        client = self._client or httpx.AsyncClient(timeout=httpx.Timeout(connect=5, read=25, write=5, pool=5), follow_redirects=False, headers={"User-Agent":"SpecterLoom/0.5 transport-disruption monitor"})
        try:
            async with client.stream("GET", DRIVEBC_OPEN511_URL, params={"status":"ACTIVE", "limit":MAX_RECORDS}, headers={"Accept":"application/json"}) as response:
                if response.is_redirect: raise RuntimeError("DriveBC returned an unexpected redirect")
                response.raise_for_status(); body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE_BYTES: raise ValueError("DriveBC response exceeded the size limit")
            try: payload = json.loads(body)
            except json.JSONDecodeError as exc: raise ValueError("DriveBC returned invalid JSON") from exc
            events = payload.get("events") if isinstance(payload, dict) else None
            if not isinstance(events, list): raise ValueError("DriveBC response has no Open511 events array")
            return events[:MAX_RECORDS]
        finally:
            if owns: await client.aclose()

    async def fetch(self, **query: Any) -> Iterable[Any]:
        if query: raise ValueError("DriveBC source scope cannot be changed")
        self.last_retry_count = 0
        for attempt in range(3):
            try:
                async with asyncio.timeout(TOTAL_TIMEOUT_SECONDS):
                    return await self._fetch_once()
            except (httpx.TimeoutException, httpx.TransportError, httpx.HTTPStatusError) as exc:
                retryable = not isinstance(exc, httpx.HTTPStatusError) or exc.response.status_code == 429 or exc.response.status_code >= 500
                if not retryable or attempt == 2:
                    setattr(exc, "retry_count", self.last_retry_count)
                    raise
                self.last_retry_count += 1
                await asyncio.sleep(RETRY_BACKOFF_SECONDS[attempt])
        raise AssertionError("bounded DriveBC retry loop exhausted")

    async def health_check(self) -> FeedHealthSnapshot:
        now = datetime.now(timezone.utc)
        try: await self.fetch(); return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.HEALTHY, last_attempt_at=now, last_success_at=now)
        except Exception as exc: return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.DEGRADED, last_attempt_at=now, last_failure_at=now, consecutive_failures=1, last_error=str(exc)[:500])

    def normalize(self, record: Any) -> EventObservationInput:
        if not isinstance(record, dict): raise ValueError("Open511 event must be an object")
        external_id = _text(record.get("id"), 512)
        if not external_id: raise ValueError("Open511 event has no stable id")
        source_term = (_text(record.get("event_type"), 128) or "INCIDENT").upper()
        subtypes = [str(item).upper() for item in record.get("event_subtypes", []) if isinstance(item, str)] if isinstance(record.get("event_subtypes", []), list) else []
        headline = _text(record.get("headline")) or f"DriveBC {source_term.replace('_', ' ').lower()}"
        description = _text(record.get("description"), 4000)
        status = (_text(record.get("status"), 64) or "UNKNOWN").upper()
        severity = _text(record.get("severity"), 64)
        geometry, latitude, longitude = _geometry(record.get("geography"))
        roads = record.get("roads") if isinstance(record.get("roads"), list) else []
        road = next((item for item in roads if isinstance(item, dict)), {})
        road_name = _text(road.get("name")); direction = _text(road.get("direction"))
        area = _text(record.get("area"))
        schedule = record.get("schedule") if isinstance(record.get("schedule"), dict) else {}
        intervals = schedule.get("intervals") if isinstance(schedule.get("intervals"), list) else []
        first_interval = intervals[0] if intervals and isinstance(intervals[0], list) else []
        start = _time(first_interval[0]) if first_interval else _time(record.get("created"))
        expected_end = _time(first_interval[1]) if len(first_interval) > 1 else None
        updated = _time(record.get("updated")); retrieved = datetime.now(timezone.utc); observed = updated or start or retrieved
        source_url = _text(record.get("url"), 4096) or DRIVEBC_OPEN511_URL
        event_type = "ROAD_CLOSURE" if "CLOSURE" in subtypes else EVENT_TYPES.get(source_term, "TRAFFIC_INCIDENT")
        evidence = json.dumps(record, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        properties = {"title":headline, "description":description, "source_event_type":source_term, "source_event_subtypes":subtypes, "road_name":road_name, "direction":direction, "area":area, "from":_text(road.get("from")), "to":_text(road.get("to")), "affected_segment":_text(road.get("name")), "start_time":start.isoformat() if start else None, "updated_at":updated.isoformat() if updated else None, "expected_end":expected_end.isoformat() if expected_end else None, "coverage_scope":self.metadata.geography, "adapter":"DriveBCOpen511Adapter", "normalizer":"EventObservation", "source_reported":True}
        result = EventObservationInput(event_type=event_type, entity_type="LOCATION" if geometry else None, label=headline, latitude=latitude, longitude=longitude, geometry=geometry, observed_at=observed, source_updated_at=updated, retrieved_at=retrieved, first_observed=retrieved, last_observed=retrieved, source_id=self.metadata.id, source_record_id=external_id, source_reference=source_url, verification_state=VerificationState.SOURCE_REPORTED, freshness_state=FreshnessState.UNKNOWN, severity=severity, status=status, properties=properties, raw_evidence_ref=source_url, evidence_hash=hashlib.sha256(evidence.encode()).hexdigest(), tags=["ROAD TRANSPORT", source_term, "SOURCE REPORTED"])
        result.freshness_state = self.get_freshness(result)
        return self.validate(result)

    def validate(self, observation: EventObservationInput) -> EventObservationInput:
        if observation.source_id != self.metadata.id or observation.event_type not in set(EVENT_TYPES.values()) | {"ROAD_CLOSURE"}: raise ValueError("Observation does not belong to DriveBC transport")
        return EventObservationInput.model_validate(observation)

    def deduplicate(self, observations: Iterable[EventObservationInput]) -> list[EventObservationInput]: return list({item.source_record_id:item for item in observations}.values())

    def get_freshness(self, observation: EventObservationInput) -> FreshnessState:
        age = datetime.now(timezone.utc) - observation.observed_at
        return FreshnessState.LIVE if age <= timedelta(minutes=30) else FreshnessState.RECENT if age <= timedelta(hours=24) else FreshnessState.STALE
