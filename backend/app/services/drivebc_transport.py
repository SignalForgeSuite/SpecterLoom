"""Stateful DriveBC refresh, upsert, lifecycle, cache, and independent health."""
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..adapters.drivebc_open511 import DriveBCOpen511Adapter
from ..database import serialized_write
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, FreshnessState, utc_now
from .usgs_earthquakes import _write_observation
from ..source_errors import classify_source_error

def _health(session: Session) -> FeedHealth:
    item=session.get(FeedHealth,DriveBCOpen511Adapter.metadata.id)
    if item is None: item=FeedHealth(source_id=DriveBCOpen511Adapter.metadata.id); session.add(item)
    return item

def record_failure(session: Session,error: Exception) -> FeedHealth:
    with serialized_write():
        now=utc_now(); health=_health(session); health.last_attempt_at=now; health.last_failure_at=now; health.consecutive_failures=(health.consecutive_failures or 0)+1; health.status=FeedHealthState.OFFLINE if health.consecutive_failures>=3 else FeedHealthState.DEGRADED; health.last_error=classify_source_error(health.source_id,error).display()
        for record in session.scalars(select(EventObservation).where(EventObservation.source_id==health.source_id)): record.cache_state=CacheState.AVAILABLE; record.freshness_state=FreshnessState.OFFLINE_CACHE
        session.commit(); session.refresh(health); return health

async def refresh_transport(session: Session,adapter: DriveBCOpen511Adapter|None=None):
    source=adapter or DriveBCOpen511Adapter()
    try:
        normalized=source.deduplicate(source.normalize(row) for row in await source.fetch()); incoming_ids={item.source_record_id for item in normalized}; created=updated=0
        with serialized_write():
            existing=list(session.scalars(select(EventObservation).where(EventObservation.source_id==source.metadata.id)))
            by_id={item.source_record_id:item for item in existing}
            for incoming in normalized:
                record=by_id.get(incoming.source_record_id)
                if record is None: record=EventObservation(source_id=incoming.source_id,source_record_id=incoming.source_record_id,first_observed=incoming.first_observed); session.add(record); created+=1
                else: incoming.first_observed=record.first_observed; incoming.status="UPDATED" if record.status in {"ACTIVE","UPDATED"} and incoming.status == "ACTIVE" else incoming.status; updated+=1
                _write_observation(record,incoming)
            for record in existing:
                if record.source_record_id not in incoming_ids and record.status in {"ACTIVE","UPDATED","UNKNOWN"}: record.status="CLEARED"; record.last_observed=utc_now(); record.freshness_state=FreshnessState.RECENT
            now=utc_now(); health=_health(session); health.status=FeedHealthState.HEALTHY; health.last_attempt_at=now; health.last_success_at=now; health.consecutive_failures=0; health.last_error=None
            for record in session.scalars(select(EventObservation).where(EventObservation.source_id==health.source_id)): record.cached_at=now; record.last_successful_refresh=now; record.source_health_at_cache=FeedHealthState.HEALTHY; record.cache_state=CacheState.CURRENT
            session.commit(); session.refresh(health); health.refresh_retry_count=getattr(source,"last_retry_count",0); return created,updated,health
    except Exception as exc:
        session.rollback(); health=record_failure(session,exc); health.refresh_retry_count=getattr(source,"last_retry_count",0); raise
