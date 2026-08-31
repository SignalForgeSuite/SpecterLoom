"""Source registry, health, refresh, and normalized monitor observations."""

import json
from datetime import datetime
from time import perf_counter
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..adapters.usgs_earthquake import USGSEarthquakeAdapter, USGS_FEED_URL
from ..adapters.nws_alerts import NWSAlertsAdapter, NWS_ALERTS_URL
from ..adapters.firms_thermal import FirmsThermalAdapter, FIRMS_BASE_URL
from ..adapters.hydro_quebec_outages import HydroQuebecOutageAdapter, HYDRO_QUEBEC_OUTAGES_URL
from ..adapters.drivebc_open511 import DriveBCOpen511Adapter, DRIVEBC_OPEN511_URL
from ..api.auth import current_user
from ..database import get_db
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, SystemState, User
from ..repositories import investigations
from ..schemas import ObservationHandoffCreate, ObservationHandoffRead
from ..services.observation_handoff import preserve_observation
from ..services.usgs_earthquakes import list_observations, refresh_usgs
from ..services.nws_alerts import refresh_nws
from ..services.firms_thermal import refresh_firms
from ..services.hydro_quebec_outages import refresh_outages
from ..services.drivebc_transport import refresh_transport
from ..services.aircraft import broker as aircraft_broker
from ..source_errors import classify_source_error

router = APIRouter(tags=["monitor"], dependencies=[Depends(current_user)])


class SourceRead(BaseModel):
    id: str; name: str; source_type: str; geography: str; requires_credentials: bool
    configured: bool = True
    supports_history: bool; supports_live: bool; supports_offline_cache: bool
    license: str; attribution: str; feed_url: str


class HealthRead(BaseModel):
    source_id: str; status: FeedHealthState; last_attempt_at: datetime | None = None
    last_success_at: datetime | None = None; last_failure_at: datetime | None = None
    consecutive_failures: int = 0; last_error: str | None = None
    fetched_record_count: int = 0; cache_status: CacheState = CacheState.EMPTY; geographic_coverage: str | None = None


class ObservationRead(BaseModel):
    id: str; event_type: str; entity_type: str | None; label: str; latitude: float | None; longitude: float | None
    geometry: dict[str, Any] | None; observed_at: datetime; source_updated_at: datetime | None; retrieved_at: datetime
    first_observed: datetime; last_observed: datetime; source_id: str; source_record_id: str; source_reference: str | None
    confidence: float | None; verification_state: str; freshness_state: str; severity: str | None; status: str | None
    properties: dict[str, Any]; raw_evidence_ref: str | None; evidence_hash: str | None; tags: list[str]; case_links: list[int]
    cached_at: datetime | None; last_successful_refresh: datetime | None
    source_health_at_cache: FeedHealthState; cache_state: CacheState


class MonitorStatusRead(BaseModel):
    system_state: SystemState; configured_sources: int; healthy: int; degraded: int; offline: int
    cached_observations: int; cache_state: CacheState; last_success_at: datetime | None

class AircraftSnapshotRead(BaseModel):
    tracks: list[dict[str, Any]]; primary_provider: str = "OPEN_SKY"; fallback_provider: str = "ADSB_LOL"
    active_provider: str | None; status: str; last_attempt: datetime; last_success: datetime | None
    records_received: int; latency_ms: int | None; cached: bool; error_category: str | None


SOURCES = {USGSEarthquakeAdapter.metadata.id: (USGSEarthquakeAdapter.metadata, USGS_FEED_URL), NWSAlertsAdapter.metadata.id: (NWSAlertsAdapter.metadata, NWS_ALERTS_URL), FirmsThermalAdapter.metadata.id: (FirmsThermalAdapter.metadata, FIRMS_BASE_URL), HydroQuebecOutageAdapter.metadata.id: (HydroQuebecOutageAdapter.metadata, HYDRO_QUEBEC_OUTAGES_URL), DriveBCOpen511Adapter.metadata.id: (DriveBCOpen511Adapter.metadata, DRIVEBC_OPEN511_URL)}

def _source(metadata: Any, feed_url: str) -> SourceRead:
    values = {key: getattr(metadata, key) for key in SourceRead.model_fields if key not in {"feed_url", "configured"}}
    configured = FirmsThermalAdapter().configured if metadata.id == FirmsThermalAdapter.metadata.id else True
    return SourceRead(**values, configured=configured, feed_url=feed_url)


def _health_read(record: FeedHealth | None, source_id: str, session: Session) -> HealthRead:
    count = _source_count(session, source_id)
    values = {column: getattr(record, column) for column in ("source_id", "status", "last_attempt_at", "last_success_at", "last_failure_at", "consecutive_failures", "last_error")} if record else {"source_id":source_id, "status":FeedHealthState.UNKNOWN}
    return HealthRead(**values, fetched_record_count=count, cache_status=CacheState.AVAILABLE if count and (not record or record.status != FeedHealthState.HEALTHY) else CacheState.CURRENT if count else CacheState.EMPTY, geographic_coverage=SOURCES[source_id][0].geography)


def _source_count(session: Session, source_id: str) -> int:
    """Count one feed without materializing and decoding the monitor dataset."""
    return session.scalar(select(func.count()).select_from(EventObservation).where(EventObservation.source_id == source_id)) or 0


def _json(value: str | None, fallback: Any) -> Any:
    try: return json.loads(value) if value else fallback
    except (TypeError, json.JSONDecodeError): return fallback


def _observation(record: Any) -> ObservationRead:
    return ObservationRead(
        id=str(record.id), event_type=record.event_type, entity_type=record.entity_type, label=record.label,
        latitude=record.latitude, longitude=record.longitude, geometry=_json(record.geometry, None), observed_at=record.observed_at,
        source_updated_at=record.source_updated_at, retrieved_at=record.retrieved_at, first_observed=record.first_observed,
        last_observed=record.last_observed, source_id=record.source_id, source_record_id=record.source_record_id,
        source_reference=record.source_reference, confidence=record.confidence, verification_state=record.verification_state.value,
        freshness_state=record.freshness_state.value, severity=record.severity, status=record.status,
        properties=_json(record.properties, {}), raw_evidence_ref=record.raw_evidence_ref, evidence_hash=record.evidence_hash,
        tags=_json(record.tags, []), case_links=_json(record.case_links, []),
        cached_at=record.cached_at, last_successful_refresh=record.last_successful_refresh,
        source_health_at_cache=record.source_health_at_cache, cache_state=record.cache_state,
    )


@router.get("/sources", response_model=list[SourceRead])
def sources(_user: User = Depends(current_user)) -> list[SourceRead]: return [_source(*item) for item in SOURCES.values()]


@router.get("/sources/{source_id}/health", response_model=HealthRead)
def source_health(source_id: str, session: Session = Depends(get_db), _user: User = Depends(current_user)) -> HealthRead:
    if source_id not in SOURCES: raise HTTPException(404, "Source not found")
    return _health_read(session.get(FeedHealth, source_id), source_id, session)


@router.get("/monitor/observations", response_model=list[ObservationRead])
def observations(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> list[ObservationRead]:
    return [_observation(record) for record in list_observations(session)]

@router.get("/monitor/mobility/aircraft", response_model=AircraftSnapshotRead)
async def aircraft(lamin: float, lomin: float, lamax: float, lomax: float, _user: User = Depends(current_user)) -> AircraftSnapshotRead:
    if not (-90 <= lamin < lamax <= 90 and -180 <= lomin < lomax <= 180): raise HTTPException(422,"Invalid WGS84 bounds")
    if (lamax-lamin)*(lomax-lomin)>10_000: raise HTTPException(422,"Aircraft viewport is too large")
    snapshot=await aircraft_broker.get((lamin,lomin,lamax,lomax))
    status="FALLBACK_ACTIVE" if snapshot.fallback_active else "HEALTHY" if snapshot.last_success else "OFFLINE"
    if snapshot.cached and snapshot.error_category: status="DEGRADED"
    return AircraftSnapshotRead(tracks=[item.model_dump(mode="json") for item in snapshot.tracks],active_provider=snapshot.active_provider,status=status,last_attempt=snapshot.last_attempt,last_success=snapshot.last_success,records_received=len(snapshot.tracks),latency_ms=snapshot.latency_ms,cached=snapshot.cached,error_category=snapshot.error_category)


@router.get("/monitor/status", response_model=MonitorStatusRead)
def monitor_status(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> MonitorStatusRead:
    health_records = [session.get(FeedHealth, source_id) for source_id in SOURCES]
    observations = list_observations(session)
    statuses = [item.status if item else FeedHealthState.UNKNOWN for item in health_records]
    healthy = statuses.count(FeedHealthState.HEALTHY); offline = statuses.count(FeedHealthState.OFFLINE)
    degraded = len(statuses) - healthy - offline
    system = SystemState.ONLINE if healthy == len(statuses) else SystemState.OFFLINE if offline == len(statuses) else SystemState.DEGRADED
    cache_state = CacheState.EMPTY if not observations else CacheState.CURRENT if healthy == len(statuses) else CacheState.AVAILABLE
    return MonitorStatusRead(
        system_state=system, configured_sources=len(SOURCES), healthy=healthy, degraded=degraded, offline=offline,
        cached_observations=len(observations), cache_state=cache_state,
        last_success_at=max((item.last_success_at for item in health_records if item and item.last_success_at), default=None),
    )


@router.post("/sources/usgs-earthquake/refresh")
async def refresh(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> dict[str, Any]:
    try: created, updated, health = await refresh_usgs(session)
    except Exception as exc:
        cached = _source_count(session, "usgs-earthquake")
        raise HTTPException(503, {"message": "USGS feed refresh failed; cached observations remain available.", "cached_observations": cached, "cause": str(exc)[:200]}) from exc
    return {"source_id": health.source_id, "health": health.status.value, "created": created, "updated": updated, "observations": _source_count(session, health.source_id)}


@router.post("/sources/nws-alerts/refresh")
async def refresh_weather(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> dict[str, Any]:
    started = perf_counter()
    try: created, updated, health = await refresh_nws(session)
    except Exception as exc:
        cached = _source_count(session, "nws-alerts")
        failure = classify_source_error("nws-alerts", exc)
        raise HTTPException(503, {"message": "NWS refresh failed; cached alerts remain available.", "cached_observations": cached, "cause": failure.display(), "duration_ms": round((perf_counter()-started)*1000, 2), "retry_count": getattr(exc, "retry_count", 0)}) from exc
    return {"source_id": health.source_id, "health": health.status.value, "created": created, "updated": updated, "observations": _source_count(session, health.source_id), "duration_ms": round((perf_counter()-started)*1000, 2), "retry_count": getattr(health, "refresh_retry_count", 0)}


@router.post("/sources/nasa-firms/refresh")
async def refresh_thermal(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> dict[str, Any]:
    try: created, updated, health = await refresh_firms(session)
    except Exception as exc:
        cached = _source_count(session, "nasa-firms")
        raise HTTPException(503, {"message": "FIRMS refresh unavailable; cached detections remain available.", "cached_observations": cached, "cause": str(exc)[:200]}) from exc
    return {"source_id": health.source_id, "health": health.status.value, "created": created, "updated": updated, "observations": _source_count(session, health.source_id)}


@router.post("/sources/hydro-quebec-outages/refresh")
async def refresh_power_outages(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> dict[str, Any]:
    try: created, updated, health = await refresh_outages(session)
    except Exception as exc:
        cached = _source_count(session, "hydro-quebec-outages")
        raise HTTPException(503, {"message": "Hydro-Québec refresh failed; cached outage history remains available and is not live.", "cached_observations": cached, "cause": str(exc)[:200]}) from exc
    return {"source_id": health.source_id, "health": health.status.value, "created": created, "updated": updated, "observations": _source_count(session, health.source_id)}

@router.post("/sources/drivebc-open511/refresh")
async def refresh_road_transport(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> dict[str, Any]:
    started = perf_counter()
    try: created, updated, health = await refresh_transport(session)
    except Exception as exc:
        cached = _source_count(session, "drivebc-open511")
        failure = classify_source_error("drivebc-open511", exc)
        raise HTTPException(503, {"message":"DriveBC refresh failed; cached road events remain available.", "cached_observations":cached, "cause":failure.display(), "duration_ms":round((perf_counter()-started)*1000,2), "retry_count":getattr(exc,"retry_count",0)}) from exc
    return {"source_id":health.source_id, "health":health.status.value, "created":created, "updated":updated, "observations":_source_count(session,health.source_id), "duration_ms":round((perf_counter()-started)*1000,2), "retry_count":getattr(health,"refresh_retry_count",0)}


@router.post("/monitor/observations/{observation_id}/handoff", response_model=ObservationHandoffRead)
def handoff_observation(observation_id: int, data: ObservationHandoffCreate, session: Session = Depends(get_db), _user: User = Depends(current_user)) -> ObservationHandoffRead:
    observation = session.get(EventObservation, observation_id)
    if observation is None:
        raise HTTPException(404, "Observation no longer exists")
    if data.investigation_id is None and data.new_investigation is None:
        raise HTTPException(422, "Choose an existing investigation or provide a new investigation")
    investigation = investigations.get_detail(session, data.investigation_id) if data.investigation_id else None
    if data.investigation_id and investigation is None:
        raise HTTPException(404, "Investigation not found")
    try:
        case, entity, source_entity, relationship, evidence, reused = preserve_observation(
            session, observation, investigation=investigation, new_investigation=data.new_investigation)
    except ValueError as exc:
        session.rollback(); raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        session.rollback(); raise HTTPException(500, "Observation persistence failed") from exc
    return ObservationHandoffRead(investigation=case, entity=entity, source_entity=source_entity,
                                  relationship=relationship, evidence=evidence, reused=reused,
                                  message="Event already preserved in this case." if reused else "Event added to case.")
