"""NASA FIRMS refresh, durable upsert, and truthful aggregate health."""
from dataclasses import replace

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..adapters.firms_thermal import FirmsThermalAdapter
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, utc_now
from .usgs_earthquakes import _write_observation


def _health(session: Session) -> FeedHealth:
    health = session.get(FeedHealth, FirmsThermalAdapter.metadata.id)
    if health is None:
        health = FeedHealth(source_id=FirmsThermalAdapter.metadata.id)
        session.add(health)
    return health


def record_failure(session: Session, error: Exception) -> FeedHealth:
    now = utc_now()
    health = _health(session)
    health.last_attempt_at = now
    health.last_failure_at = now
    health.consecutive_failures = (health.consecutive_failures or 0) + 1
    cached_records = list(session.scalars(select(EventObservation).where(EventObservation.source_id == health.source_id)))
    health.status = FeedHealthState.OFFLINE if isinstance(error, RuntimeError) or health.consecutive_failures >= 3 else FeedHealthState.DEGRADED
    health.last_error = str(error)[:500]
    for record in cached_records:
        record.cache_state = CacheState.AVAILABLE
    session.commit()
    session.refresh(health)
    return health


async def refresh_firms(session: Session, adapter: FirmsThermalAdapter | None = None):
    source = adapter or FirmsThermalAdapter()
    try:
        rows = await source.fetch()
        all_normalized = [source.normalize(row) for row in rows]
        normalized = source.deduplicate(all_normalized)
        if source.last_fetch_report:
            source.last_fetch_report = replace(
                source.last_fetch_report,
                normalized_records=len(all_normalized),
                deduplicated_records=len(normalized),
            )
        created = updated = 0
        # Only observations returned by successful current chunks become current.
        for existing in session.scalars(select(EventObservation).where(EventObservation.source_id == source.metadata.id)):
            existing.cache_state = CacheState.AVAILABLE
        for incoming in normalized:
            record = session.scalar(select(EventObservation).where(
                EventObservation.source_id == incoming.source_id,
                EventObservation.source_record_id == incoming.source_record_id,
            ))
            if record is None:
                record = EventObservation(source_id=incoming.source_id, source_record_id=incoming.source_record_id, first_observed=incoming.first_observed)
                session.add(record)
                created += 1
            else:
                incoming.first_observed = record.first_observed
                updated += 1
            _write_observation(record, incoming)
            record.cache_state = CacheState.CURRENT

        now = utc_now()
        health = _health(session)
        report = source.last_fetch_report
        partial = bool(report and not report.complete)
        health.status = FeedHealthState.DEGRADED if partial else FeedHealthState.HEALTHY
        health.last_attempt_at = now
        health.last_success_at = now
        health.consecutive_failures = 0
        if partial:
            health.last_failure_at = now
            health.last_error = (
                f"PARTIAL COVERAGE · {len(report.successful_chunks)} CHUNKS SUCCEEDED · "
                f"{len(report.failed_chunks)} FAILED · {'; '.join(report.failed_chunks)}"
            )[:500]
        else:
            health.last_error = None

        current_ids = {item.source_record_id for item in normalized}
        for record in session.scalars(select(EventObservation).where(EventObservation.source_id == health.source_id)):
            if record.source_record_id in current_ids:
                record.cached_at = now
                record.last_successful_refresh = now
                record.source_health_at_cache = health.status
                record.cache_state = CacheState.CURRENT
        session.commit()
        session.refresh(health)
        return created, updated, health
    except Exception as exc:
        session.rollback()
        record_failure(session, exc)
        raise
