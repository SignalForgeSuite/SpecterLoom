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
from ..models import FeedHealth, FeedHealthState, User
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


@router.post("/sources/usgs-earthquake/refresh")
async def refresh(session: Session = Depends(get_db), _user: User = Depends(current_user)) -> dict[str, Any]:
    try: created, updated, health = await refresh_usgs(session)
    except Exception as exc:
        cached = len(list_observations(session))
        raise HTTPException(503, {"message": "USGS feed refresh failed; cached observations remain available.", "cached_observations": cached, "cause": str(exc)[:200]}) from exc
    return {"source_id": health.source_id, "health": health.status.value, "created": created, "updated": updated, "observations": len(list_observations(session))}
