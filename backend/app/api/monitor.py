"""Source registry, health, refresh, and normalized monitor observations."""

import json
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..adapters.usgs_earthquake import USGSEarthquakeAdapter, USGS_FEED_URL
from ..api.auth import current_user
from ..database import get_db
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, SystemState, User
from ..repositories import investigations
from ..schemas import ObservationHandoffCreate, ObservationHandoffRead
from ..services.observation_handoff import preserve_observation
from ..services.usgs_earthquakes import list_observations, refresh_usgs

router = APIRouter(tags=["monitor"], dependencies=[Depends(current_user)])


class SourceRead(BaseModel):
    id: str; name: str; source_type: str; geography: str; requires_credentials: bool
    supports_history: bool; supports_live: bool; supports_offline_cache: bool
    license: str; attribution: str; feed_url: str


class HealthRead(BaseModel):
    source_id: str; status: FeedHealthState; last_attempt_at: datetime | None = None
    last_success_at: datetime | None = None; last_failure_at: datetime | None = None
    consecutive_failures: int = 0; last_error: str | None = None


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


def _source() -> SourceRead:
    metadata = USGSEarthquakeAdapter.metadata
    return SourceRead(**{key: getattr(metadata, key) for key in SourceRead.model_fields if key != "feed_url"}, feed_url=USGS_FEED_URL)


def _health_read(record: FeedHealth | None) -> HealthRead:
    if record is None: return HealthRead(source_id=USGSEarthquakeAdapter.metadata.id, status=FeedHealthState.UNKNOWN)
    return HealthRead.model_validate({column: getattr(record, column) for column in HealthRead.model_fields})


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
def sources(_user: User = Depends(current_user)) -> list[SourceRead]: return [_source()]


@router.get("/sources/{source_id}/health", response_model=HealthRead)
def source_health(source_id: str, session: Session = Depends(get_db), _user: User = Depends(current_user)) -> HealthRead:
    if source_id != USGSEarthquakeAdapter.metadata.id: raise HTTPException(404, "Source not found")
    return _health_read(session.get(FeedHealth, source_id))


@router.get("/monitor/observations", response_model=list[ObservationRead])
def observations(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> list[ObservationRead]:
    return [_observation(record) for record in list_observations(session)]


@router.get("/monitor/status", response_model=MonitorStatusRead)
def monitor_status(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> MonitorStatusRead:
    health = session.get(FeedHealth, USGSEarthquakeAdapter.metadata.id)
    observations = list_observations(session)
    status = health.status if health else FeedHealthState.UNKNOWN
    # A first transient source failure is degraded; OFFLINE requires the deterministic 3-failure threshold.
    system = SystemState.ONLINE if status == FeedHealthState.HEALTHY else SystemState.OFFLINE if status == FeedHealthState.OFFLINE else SystemState.DEGRADED
    cache_state = CacheState.EMPTY if not observations else CacheState.CURRENT if status == FeedHealthState.HEALTHY else CacheState.AVAILABLE
    return MonitorStatusRead(
        system_state=system, configured_sources=1, healthy=int(status == FeedHealthState.HEALTHY),
        degraded=int(status in {FeedHealthState.DEGRADED, FeedHealthState.UNKNOWN}), offline=int(status == FeedHealthState.OFFLINE),
        cached_observations=len(observations), cache_state=cache_state,
        last_success_at=health.last_success_at if health else None,
    )


@router.post("/sources/usgs-earthquake/refresh")
async def refresh(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> dict[str, Any]:
    try: created, updated, health = await refresh_usgs(session)
    except Exception as exc:
        cached = len(list_observations(session))
        raise HTTPException(503, {"message": "USGS feed refresh failed; cached observations remain available.", "cached_observations": cached, "cause": str(exc)[:200]}) from exc
    return {"source_id": health.source_id, "health": health.status.value, "created": created, "updated": updated, "observations": len(list_observations(session))}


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
