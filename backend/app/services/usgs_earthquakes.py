"""USGS refresh orchestration and durable EventObservation upserts."""

import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..adapters.usgs_earthquake import USGSEarthquakeAdapter
from ..domain import EventObservationInput
from ..models import EventObservation, FeedHealth, FeedHealthState, FreshnessState, utc_now


def freshness_for(observed_at: datetime, *, now: datetime | None = None) -> FreshnessState:
    current = now or utc_now()
    timestamp = observed_at if observed_at.tzinfo else observed_at.replace(tzinfo=timezone.utc)
    age = current - timestamp
    if age <= timedelta(minutes=15): return FreshnessState.LIVE
    if age <= timedelta(hours=24): return FreshnessState.RECENT
    return FreshnessState.STALE


def _health(session: Session) -> FeedHealth:
    health = session.get(FeedHealth, USGSEarthquakeAdapter.metadata.id)
    if health is None:
        health = FeedHealth(source_id=USGSEarthquakeAdapter.metadata.id)
        session.add(health)
    return health


def record_failure(session: Session, error: Exception) -> FeedHealth:
    now = utc_now(); health = _health(session)
    health.last_attempt_at = now; health.last_failure_at = now
    health.consecutive_failures = (health.consecutive_failures or 0) + 1
    health.status = FeedHealthState.OFFLINE if health.consecutive_failures >= 3 else FeedHealthState.DEGRADED
    health.last_error = str(error)[:500]
    session.commit(); session.refresh(health)
    return health


def _write_observation(record: EventObservation, incoming: EventObservationInput) -> None:
    record.event_type = incoming.event_type; record.entity_type = incoming.entity_type; record.label = incoming.label
    record.latitude = incoming.latitude; record.longitude = incoming.longitude
    record.geometry = json.dumps(incoming.geometry, sort_keys=True) if incoming.geometry else None
    record.observed_at = incoming.observed_at; record.source_updated_at = incoming.source_updated_at
    record.retrieved_at = incoming.retrieved_at; record.last_observed = incoming.last_observed
    record.source_reference = incoming.source_reference; record.confidence = incoming.confidence
    record.verification_state = incoming.verification_state; record.freshness_state = incoming.freshness_state
    record.severity = incoming.severity; record.status = incoming.status
    record.properties = json.dumps(incoming.properties, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    record.raw_evidence_ref = incoming.raw_evidence_ref; record.evidence_hash = incoming.evidence_hash
    record.tags = json.dumps(incoming.tags); record.case_links = json.dumps(incoming.case_links)


async def refresh_usgs(session: Session, adapter: USGSEarthquakeAdapter | None = None) -> tuple[int, int, FeedHealth]:
    source = adapter or USGSEarthquakeAdapter()
    try:
        features = await source.fetch()
        normalized = source.deduplicate(source.normalize(feature) for feature in features)
        created = updated = 0
        for incoming in normalized:
            record = session.scalar(select(EventObservation).where(
                EventObservation.source_id == incoming.source_id,
                EventObservation.source_record_id == incoming.source_record_id,
            ))
            if record is None:
                record = EventObservation(source_id=incoming.source_id, source_record_id=incoming.source_record_id, first_observed=incoming.first_observed)
                session.add(record); created += 1
                _write_observation(record, incoming)
            else:
                existing_updated = record.source_updated_at
                comparable_updated = existing_updated.replace(tzinfo=timezone.utc) if existing_updated and existing_updated.tzinfo is None else existing_updated
                if comparable_updated is None or incoming.source_updated_at is None or incoming.source_updated_at >= comparable_updated:
                    first_observed = record.first_observed
                    _write_observation(record, incoming); record.first_observed = first_observed; updated += 1
        health = _health(session); now = utc_now()
        health.status = FeedHealthState.HEALTHY; health.last_attempt_at = now; health.last_success_at = now
        health.consecutive_failures = 0; health.last_error = None
        session.commit(); session.refresh(health)
        return created, updated, health
    except Exception as exc:
        session.rollback()
        record_failure(session, exc)
        raise


def list_observations(session: Session) -> list[EventObservation]:
    records = list(session.scalars(select(EventObservation).order_by(EventObservation.observed_at.desc())))
    for record in records:
        record.freshness_state = freshness_for(record.observed_at)
    return records
