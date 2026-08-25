"""NASA FIRMS Area API adapter with bounded global geographic ingestion."""
from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import json
import os
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable
from urllib.parse import quote, urlparse

import httpx

from .base import SourceAdapter, SourceMetadata
from ..domain import EventObservationInput, FeedHealthSnapshot
from ..models import FeedHealthState, FreshnessState, VerificationState

FIRMS_BASE_URL = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"
FIRMS_DATASET = "VIIRS_SNPP_NRT"
FIRMS_DAY_RANGE = 1
MAX_RECORDS_PER_CHUNK = 5000
MAX_RECORDS = MAX_RECORDS_PER_CHUNK  # Backwards-compatible safety constant.
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
MAX_SUBDIVISION_DEPTH = 4
MIN_LAT_SPAN = 2.5
MIN_LON_SPAN = 2.5
MAX_TOTAL_CHUNKS_PER_REFRESH = 384
MAX_CONCURRENCY = 3


@dataclass(frozen=True)
class GeographicChunk:
    west: float
    south: float
    east: float
    north: float
    depth: int = 0

    def __post_init__(self) -> None:
        values = (self.west, self.south, self.east, self.north)
        if not all(isinstance(value, (int, float)) for value in values):
            raise ValueError("FIRMS bounding box coordinates must be numeric")
        if not (-180 <= self.west < self.east <= 180):
            raise ValueError("FIRMS bounding box longitude range is invalid or crosses the antimeridian")
        if not (-90 <= self.south < self.north <= 90):
            raise ValueError("FIRMS bounding box latitude range is invalid")
        if self.depth < 0:
            raise ValueError("FIRMS chunk depth cannot be negative")

    @property
    def area(self) -> str:
        return ",".join(f"{value:g}" for value in (self.west, self.south, self.east, self.north))

    @property
    def label(self) -> str:
        return f"d{self.depth}:{self.area}"

    @property
    def lat_span(self) -> float:
        return self.north - self.south

    @property
    def lon_span(self) -> float:
        return self.east - self.west

    @property
    def can_subdivide(self) -> bool:
        return (
            self.depth < MAX_SUBDIVISION_DEPTH
            and self.lat_span / 2 >= MIN_LAT_SPAN
            and self.lon_span / 2 >= MIN_LON_SPAN
        )

    def subdivide(self) -> tuple["GeographicChunk", ...]:
        mid_lon = (self.west + self.east) / 2
        mid_lat = (self.south + self.north) / 2
        depth = self.depth + 1
        return (
            GeographicChunk(self.west, self.south, mid_lon, mid_lat, depth),
            GeographicChunk(mid_lon, self.south, self.east, mid_lat, depth),
            GeographicChunk(self.west, mid_lat, mid_lon, self.north, depth),
            GeographicChunk(mid_lon, mid_lat, self.east, self.north, depth),
        )


# Six non-overlapping longitude strips cover [-180, 180] without crossing the antimeridian.
GLOBAL_CHUNKS = tuple(GeographicChunk(west, -90, west + 60, 90) for west in range(-180, 180, 60))


@dataclass(frozen=True)
class FirmsFetchReport:
    intended_chunks: int
    successful_chunks: tuple[str, ...]
    failed_chunks: tuple[str, ...]
    subdivided_chunks: int = 0
    normalized_records: int = 0
    deduplicated_records: int = 0
    duration_seconds: float = 0

    @property
    def complete(self) -> bool:
        return not self.failed_chunks


class ChunkTooLargeError(ValueError):
    """A bounded response exceeded a local safety control and needs subdivision."""


class _ChunkBudget:
    """Atomically bounds dynamically generated requests across concurrent roots."""

    def __init__(self, initial: int) -> None:
        self.total = initial
        self.subdivided = 0
        self._lock = asyncio.Lock()

    async def reserve_children(self, count: int) -> bool:
        async with self._lock:
            if self.total + count > MAX_TOTAL_CHUNKS_PER_REFRESH:
                return False
            self.total += count
            self.subdivided += count
            return True


def _text(value: Any, maximum: int = 256) -> str | None:
    value = value.strip() if isinstance(value, str) else ""
    return value[:maximum] or None


def _number(value: Any, field: str, low: float | None = None, high: float | None = None) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"FIRMS {field} must be numeric") from exc
    if low is not None and result < low or high is not None and result > high:
        raise ValueError(f"FIRMS {field} is out of range")
    return result


def _detected(date: Any, time: Any) -> datetime:
    if not isinstance(date, str) or not isinstance(time, str):
        raise ValueError("FIRMS acquisition date/time is required")
    digits = time.strip().zfill(4)
    if len(digits) != 4 or not digits.isdigit():
        raise ValueError("FIRMS acq_time must be HHMM")
    try:
        return datetime.strptime(f"{date.strip()} {digits}", "%Y-%m-%d %H%M").replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise ValueError("FIRMS acquisition timestamp is invalid") from exc


class FirmsThermalAdapter(SourceAdapter):
    metadata = SourceMetadata(
        id="nasa-firms", name="NASA FIRMS", source_type="THERMAL_DETECTION",
        version="Area API CSV / VIIRS SNPP NRT",
        license="NASA FIRMS data-use and citation policies apply; not for tactical local decision-making.",
        attribution="NASA FIRMS (Fire Information for Resource Management System)",
        geography="GLOBAL · 24H ACTIVE THERMAL DETECTIONS", requires_credentials=True,
        supports_history=False, supports_live=True, supports_offline_cache=True,
        poll_interval=timedelta(minutes=15),
        rate_limit="FIRMS transaction limits apply to the registered MAP_KEY",
    )

    def __init__(self, *, client: httpx.AsyncClient | None = None, map_key: str | None = None) -> None:
        self._client = client
        self.map_key = (map_key if map_key is not None else os.getenv("NASA_FIRMS_MAP_KEY", "")).strip()
        self.last_fetch_report: FirmsFetchReport | None = None

    @property
    def configured(self) -> bool:
        return bool(self.map_key)

    def _url(self, chunk: GeographicChunk) -> str:
        if not self.configured:
            raise RuntimeError("NASA FIRMS credentials required: set NASA_FIRMS_MAP_KEY")
        return f"{FIRMS_BASE_URL}/{quote(self.map_key, safe='')}/{FIRMS_DATASET}/{chunk.area}/{FIRMS_DAY_RANGE}"

    async def _request_chunk(self, client: httpx.AsyncClient, chunk: GeographicChunk, semaphore: asyncio.Semaphore) -> list[dict[str, str]]:
        url = self._url(chunk)
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.hostname != "firms.modaps.eosdis.nasa.gov":
            raise RuntimeError("FIRMS endpoint safety policy rejected the URL")
        async with semaphore:
            async with client.stream("GET", url, headers={"Accept": "text/csv"}) as response:
                if response.is_redirect:
                    raise RuntimeError("FIRMS returned an unexpected redirect")
                response.raise_for_status()
                body = bytearray()
                async for part in response.aiter_bytes():
                    body.extend(part)
                    if len(body) > MAX_RESPONSE_BYTES:
                        raise ChunkTooLargeError("FIRMS response exceeded the configured size limit")
        reader = csv.DictReader(io.StringIO(body.decode("utf-8-sig")))
        required = {"latitude", "longitude", "acq_date", "acq_time"}
        if not reader.fieldnames or not required.issubset(reader.fieldnames):
            raise ValueError("FIRMS returned an invalid CSV schema")
        rows = list(reader)
        if len(rows) > MAX_RECORDS_PER_CHUNK:
            raise ChunkTooLargeError("FIRMS chunk exceeded the configured record limit")
        return rows

    async def _fetch_bounded(self, client: httpx.AsyncClient, chunk: GeographicChunk, semaphore: asyncio.Semaphore, budget: _ChunkBudget) -> tuple[list[dict[str, str]], list[str], list[str]]:
        try:
            return await self._request_chunk(client, chunk, semaphore), [chunk.label], []
        except ChunkTooLargeError as exc:
            if not chunk.can_subdivide:
                return [], [], [f"{chunk.label}: {exc}"]
            children = chunk.subdivide()
            if not await budget.reserve_children(len(children)):
                return [], [], [f"{chunk.label}: subdivision stopped at total chunk limit"]
            results = await asyncio.gather(*(self._fetch_bounded(client, child, semaphore, budget) for child in children))
            rows = [row for result in results for row in result[0]]
            succeeded = [label for result in results for label in result[1]]
            failed = [label for result in results for label in result[2]]
            return rows, succeeded, failed
        except Exception as exc:
            return [], [], [f"{chunk.label}: {str(exc)[:160]}"]

    async def fetch(self, **query: Any) -> Iterable[Any]:
        if query:
            raise ValueError("FIRMS scope is fixed to documented one-day global bounded areas")
        if not self.configured:
            raise RuntimeError("NASA FIRMS credentials required: set NASA_FIRMS_MAP_KEY")
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(
            timeout=httpx.Timeout(30, connect=5), follow_redirects=False,
            headers={"User-Agent": "SpecterLoom/0.3 thermal-hazard monitor"},
        )
        try:
            started = time.monotonic()
            semaphore = asyncio.Semaphore(MAX_CONCURRENCY)
            budget = _ChunkBudget(len(GLOBAL_CHUNKS))
            results = await asyncio.gather(*(self._fetch_bounded(client, chunk, semaphore, budget) for chunk in GLOBAL_CHUNKS))
            rows = [row for result in results for row in result[0]]
            succeeded = tuple(label for result in results for label in result[1])
            failed = tuple(label for result in results for label in result[2])
            self.last_fetch_report = FirmsFetchReport(
                len(GLOBAL_CHUNKS), succeeded, failed,
                subdivided_chunks=budget.subdivided,
                duration_seconds=time.monotonic() - started,
            )
            if not succeeded:
                details = "; ".join(failed)[:500]
                raise RuntimeError(f"FIRMS current coverage unavailable: {details}")
            return rows
        finally:
            if owns_client:
                await client.aclose()

    async def health_check(self) -> FeedHealthSnapshot:
        now = datetime.now(timezone.utc)
        if not self.configured:
            return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.OFFLINE, last_attempt_at=now, last_failure_at=now, last_error="CREDENTIALS REQUIRED")
        try:
            await self.fetch()
            report = self.last_fetch_report
            if report and not report.complete:
                return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.DEGRADED, last_attempt_at=now, last_success_at=now, last_failure_at=now, last_error=f"PARTIAL COVERAGE · {len(report.failed_chunks)} CHUNKS FAILED")
            return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.HEALTHY, last_attempt_at=now, last_success_at=now)
        except Exception as exc:
            return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.OFFLINE, last_attempt_at=now, last_failure_at=now, consecutive_failures=1, last_error=str(exc)[:500])

    def normalize(self, record: Any) -> EventObservationInput:
        if not isinstance(record, dict):
            raise ValueError("FIRMS record must be a CSV row")
        lat = _number(record.get("latitude"), "latitude", -90, 90)
        lon = _number(record.get("longitude"), "longitude", -180, 180)
        detected = _detected(record.get("acq_date"), record.get("acq_time"))
        retrieved = datetime.now(timezone.utc)
        satellite = _text(record.get("satellite"), 64)
        instrument = _text(record.get("instrument"), 64)
        canonical = "|".join([satellite or "", instrument or "", detected.isoformat(), f"{lat:.6f}", f"{lon:.6f}"])
        source_id = hashlib.sha256(canonical.encode()).hexdigest()
        retained = {
            "satellite": satellite, "instrument": instrument, "confidence": _text(record.get("confidence"), 32),
            "brightness": self._optional(record.get("bright_ti4"), "brightness"),
            "bright_t31": self._optional(record.get("bright_ti5"), "bright_t31"),
            "frp": self._optional(record.get("frp"), "frp", 0), "day_night": _text(record.get("daynight"), 1),
            "scan": self._optional(record.get("scan"), "scan", 0), "track": self._optional(record.get("track"), "track", 0),
            "dataset": FIRMS_DATASET, "scope": "global, previous 24 hours, geographically partitioned",
        }
        stable = json.dumps({"canonical": canonical, **retained}, sort_keys=True, separators=(",", ":"))
        result = EventObservationInput(
            event_type="THERMAL_DETECTION", entity_type="LOCATION", label=f"Satellite thermal anomaly · {lat:.4f}, {lon:.4f}",
            latitude=lat, longitude=lon, geometry={"type": "Point", "coordinates": [lon, lat]}, observed_at=detected,
            source_updated_at=None, retrieved_at=retrieved, first_observed=retrieved, last_observed=retrieved,
            source_id=self.metadata.id, source_record_id=source_id, source_reference="https://firms.modaps.eosdis.nasa.gov/",
            confidence=None, verification_state=VerificationState.SOURCE_REPORTED, freshness_state=FreshnessState.UNKNOWN,
            properties=retained, raw_evidence_ref=f"{FIRMS_BASE_URL}/[REDACTED]/{FIRMS_DATASET}/[BOUNDED_AREA]/{FIRMS_DAY_RANGE}",
            evidence_hash=hashlib.sha256(stable.encode()).hexdigest(), tags=["NASA FIRMS", "THERMAL ANOMALY", FIRMS_DATASET],
        )
        result.freshness_state = self.get_freshness(result)
        return self.validate(result)

    @staticmethod
    def _optional(value: Any, field: str, low: float | None = None) -> float | None:
        if value in (None, ""):
            return None
        return _number(value, field, low)

    def validate(self, observation: EventObservationInput) -> EventObservationInput:
        if observation.source_id != self.metadata.id or observation.event_type != "THERMAL_DETECTION":
            raise ValueError("Observation does not belong to NASA FIRMS")
        return EventObservationInput.model_validate(observation)

    def deduplicate(self, observations: Iterable[EventObservationInput]) -> list[EventObservationInput]:
        return list({item.source_record_id: item for item in observations}.values())

    def get_freshness(self, observation: EventObservationInput) -> FreshnessState:
        age = datetime.now(timezone.utc) - observation.observed_at
        return FreshnessState.LIVE if age <= timedelta(minutes=30) else FreshnessState.RECENT if age <= timedelta(hours=24) else FreshnessState.STALE
