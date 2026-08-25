"""NASA FIRMS refresh, durable upsert, and truthful aggregate health."""
from dataclasses import replace

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..adapters.firms_thermal import FirmsThermalAdapter
from ..database import serialized_write
from ..source_errors import classify_source_error
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, utc_now
from .usgs_earthquakes import _write_observation


def _health(session: Session) -> FeedHealth:
    health = session.get(FeedHealth, FirmsThermalAdapter.metadata.id)
    if health is None:
        health = FeedHealth(source_id=FirmsThermalAdapter.metadata.id)
        session.add(health)
    return health


def record_failure(session: Session, error: Exception) -> FeedHealth:
    with serialized_write():
        now = utc_now()
        health = _health(session)
        health.last_attempt_at = now
        health.last_failure_at = now
        health.consecutive_failures = (health.consecutive_failures or 0) + 1
        cached_records = list(session.scalars(select(EventObservation).where(EventObservation.source_id == health.source_id)))
        health.status = FeedHealthState.OFFLINE if isinstance(error, RuntimeError) or health.consecutive_failures >= 3 else FeedHealthState.DEGRADED
        health.last_error = classify_source_error(health.source_id, error).display()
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
        with serialized_write():
            created = updated = 0
            # Load the source set once. The previous path issued one SELECT per detection,
            # which dominated refresh time for dense FIRMS payloads.
            existing_records = list(session.scalars(
                select(EventObservation).where(EventObservation.source_id == source.metadata.id)
            ))
            existing_by_id = {record.source_record_id: record for record in existing_records}
            # Only observations returned by successful current chunks become current.
            for existing in existing_records:
                existing.cache_state = CacheState.AVAILABLE
            for incoming in normalized:
                record = existing_by_id.get(incoming.source_record_id)
                if record is None:
                    record = EventObservation(source_id=incoming.source_id, source_record_id=incoming.source_record_id, first_observed=incoming.first_observed)
                    session.add(record)
                    created += 1
                else:
                    incoming.first_observed = record.first_observed
                    # The evidence hash excludes retrieval bookkeeping and represents
                    # meaningful normalized source content. Avoid dirtying an unchanged
                    # row while still recording successful cache coverage below.
                    if record.evidence_hash == incoming.evidence_hash:
                        record.cache_state = CacheState.CURRENT
                        continue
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
            # Include newly added objects without another database scan.
            current_records = existing_by_id | {
                record.source_record_id: record for record in session.new
                if isinstance(record, EventObservation) and record.source_id == health.source_id
            }
            for record in current_records.values():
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
