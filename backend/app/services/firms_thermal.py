"""NASA FIRMS refresh, durable upsert, and independent health state."""
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..adapters.firms_thermal import FirmsThermalAdapter
from ..models import CacheState, EventObservation, FeedHealth, FeedHealthState, utc_now
from .usgs_earthquakes import _write_observation

def _health(session: Session) -> FeedHealth:
    health=session.get(FeedHealth,FirmsThermalAdapter.metadata.id)
    if health is None: health=FeedHealth(source_id=FirmsThermalAdapter.metadata.id); session.add(health)
    return health

def record_failure(session: Session,error: Exception) -> FeedHealth:
    now=utc_now(); health=_health(session); health.last_attempt_at=now; health.last_failure_at=now; health.consecutive_failures=(health.consecutive_failures or 0)+1; health.status=FeedHealthState.OFFLINE if isinstance(error,RuntimeError) or health.consecutive_failures>=3 else FeedHealthState.DEGRADED; health.last_error=str(error)[:500]
    for record in session.scalars(select(EventObservation).where(EventObservation.source_id==health.source_id)): record.cache_state=CacheState.AVAILABLE
    session.commit(); session.refresh(health); return health

async def refresh_firms(session: Session,adapter: FirmsThermalAdapter|None=None):
    source=adapter or FirmsThermalAdapter()
    try:
        normalized=source.deduplicate(source.normalize(row) for row in await source.fetch()); created=updated=0
        for incoming in normalized:
            record=session.scalar(select(EventObservation).where(EventObservation.source_id==incoming.source_id,EventObservation.source_record_id==incoming.source_record_id))
            if record is None: record=EventObservation(source_id=incoming.source_id,source_record_id=incoming.source_record_id,first_observed=incoming.first_observed); session.add(record); created+=1
            else: incoming.first_observed=record.first_observed; updated+=1
            _write_observation(record,incoming)
        now=utc_now(); health=_health(session); health.status=FeedHealthState.HEALTHY; health.last_attempt_at=now; health.last_success_at=now; health.consecutive_failures=0; health.last_error=None
        for record in session.scalars(select(EventObservation).where(EventObservation.source_id==health.source_id)): record.cached_at=now; record.last_successful_refresh=now; record.source_health_at_cache=FeedHealthState.HEALTHY; record.cache_state=CacheState.CURRENT
        session.commit(); session.refresh(health); return created,updated,health
    except Exception as exc: session.rollback(); record_failure(session,exc); raise
