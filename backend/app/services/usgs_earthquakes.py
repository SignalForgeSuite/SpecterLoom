"""USGS refresh orchestration and durable EventObservation upserts."""

import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..adapters.usgs_earthquake import USGSEarthquakeAdapter
from ..domain import EventObservationInput
from ..database import serialized_write
from ..source_errors import classify_source_error
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, FreshnessState, utc_now
from .freshness import evaluate_freshness


def _health(session: Session) -> FeedHealth:
    health = session.get(FeedHealth, USGSEarthquakeAdapter.metadata.id)
    if health is None:
        health = FeedHealth(source_id=USGSEarthquakeAdapter.metadata.id)
        session.add(health)
    return health


def record_failure(session: Session, error: Exception) -> FeedHealth:
    with serialized_write():
        now = utc_now(); health = _health(session)
        health.last_attempt_at = now; health.last_failure_at = now
        health.consecutive_failures = (health.consecutive_failures or 0) + 1
        health.status = FeedHealthState.OFFLINE if health.consecutive_failures >= 3 else FeedHealthState.DEGRADED
        health.last_error = classify_source_error(health.source_id, error).display()
        for record in session.scalars(select(EventObservation).where(EventObservation.source_id == health.source_id)):
            record.cache_state = CacheState.AVAILABLE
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
    # Case links are local preservation state. A source refresh must never erase them.
    record.tags = json.dumps(incoming.tags)


async def refresh_usgs(session: Session, adapter: USGSEarthquakeAdapter | None = None) -> tuple[int, int, FeedHealth]:
    source = adapter or USGSEarthquakeAdapter()
    try:
        features = await source.fetch()
        normalized = source.deduplicate(source.normalize(feature) for feature in features)
        with serialized_write():
            created = updated = 0
            existing_by_id = {
                record.source_record_id: record
                for record in session.scalars(
                    select(EventObservation).where(EventObservation.source_id == source.metadata.id)
                )
            }
            for incoming in normalized:
                record = existing_by_id.get(incoming.source_record_id)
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
            for record in session.scalars(select(EventObservation).where(EventObservation.source_id == health.source_id)):
                record.cached_at = now; record.last_successful_refresh = now
                record.source_health_at_cache = FeedHealthState.HEALTHY; record.cache_state = CacheState.CURRENT
            session.commit(); session.refresh(health)
            return created, updated, health
    except Exception as exc:
        session.rollback()
        record_failure(session, exc)
        raise


def list_observations(session: Session) -> list[EventObservation]:
    records = list(session.scalars(select(EventObservation).order_by(EventObservation.observed_at.desc())))
    health_by_source = {item.source_id: item for item in session.scalars(select(FeedHealth))}
    now = utc_now()
    for record in records:
        health = health_by_source.get(record.source_id)
        record.freshness_state = evaluate_freshness(
            observed_at=record.observed_at, source_updated_at=record.source_updated_at,
            retrieved_at=record.retrieved_at, now=now,
            source_health=health.status if health else FeedHealthState.UNKNOWN,
        )
        if record.source_id == "nws-alerts":
            try:
                expires = datetime.fromisoformat(json.loads(record.properties).get("expires_at"))
                if expires.tzinfo is None: expires = expires.replace(tzinfo=timezone.utc)
                if expires <= now: record.freshness_state = FreshnessState.STALE
            except (TypeError, ValueError, json.JSONDecodeError):
                pass
    return records


def cleanup_observations(session: Session, *, older_than: datetime) -> int:
    """Retention hook: remove transient cache only; case-linked evidence is protected."""
    candidates = session.scalars(select(EventObservation).where(EventObservation.observed_at < older_than)).all()
    removed = 0
    for record in candidates:
        if json.loads(record.case_links or "[]"):
            continue
        session.delete(record); removed += 1
    session.commit()
    return removed
