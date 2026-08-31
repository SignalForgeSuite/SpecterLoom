"""NWS alert refresh orchestration and durable EventObservation upserts."""

from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..adapters.nws_alerts import NWSAlertsAdapter
from ..database import serialized_write
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, FreshnessState, utc_now
from .usgs_earthquakes import _write_observation
from ..source_errors import classify_source_error


def _health(session: Session) -> FeedHealth:
    health = session.get(FeedHealth, NWSAlertsAdapter.metadata.id)
    if health is None:
        health = FeedHealth(source_id=NWSAlertsAdapter.metadata.id)
        session.add(health)
    return health


def record_failure(session: Session, error: Exception) -> FeedHealth:
    with serialized_write():
        now, health = utc_now(), _health(session)
        health.last_attempt_at = now; health.last_failure_at = now
        health.consecutive_failures = (health.consecutive_failures or 0) + 1
        health.status = FeedHealthState.OFFLINE if health.consecutive_failures >= 3 else FeedHealthState.DEGRADED
        health.last_error = classify_source_error(health.source_id, error).display()
        for record in session.scalars(select(EventObservation).where(EventObservation.source_id == health.source_id)):
            record.cache_state = CacheState.AVAILABLE
            record.freshness_state = FreshnessState.OFFLINE_CACHE
        session.commit(); session.refresh(health)
        return health


async def refresh_nws(session: Session, adapter: NWSAlertsAdapter | None = None) -> tuple[int, int, FeedHealth]:
    source = adapter or NWSAlertsAdapter()
    try:
        normalized = source.deduplicate(source.normalize(feature) for feature in await source.fetch())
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
                else:
                    incoming.first_observed = record.first_observed.replace(tzinfo=timezone.utc) if record.first_observed.tzinfo is None else record.first_observed
                    updated += 1
                _write_observation(record, incoming)
            health, now = _health(session), utc_now()
            health.status = FeedHealthState.HEALTHY; health.last_attempt_at = now; health.last_success_at = now
            health.consecutive_failures = 0; health.last_error = None
            for record in session.scalars(select(EventObservation).where(EventObservation.source_id == health.source_id)):
                record.cached_at = now; record.last_successful_refresh = now
                record.source_health_at_cache = FeedHealthState.HEALTHY; record.cache_state = CacheState.CURRENT
            session.commit(); session.refresh(health)
            health.refresh_retry_count = getattr(source, "last_retry_count", 0)
            return created, updated, health
    except Exception as exc:
        session.rollback(); health = record_failure(session, exc)
        health.refresh_retry_count = getattr(source, "last_retry_count", 0)
        raise
