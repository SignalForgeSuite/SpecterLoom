"""Central, deterministic observation freshness policy.

USGS policy: a successful retrieval within 5 minutes is LIVE; within 24 hours
of both retrieval and observation is RECENT; older data is STALE.  When a
source is not healthy, persisted records are always OFFLINE_CACHE.  Missing or
future-invalid timestamps are UNKNOWN.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from ..models import FeedHealthState, FreshnessState


@dataclass(frozen=True)
class FreshnessPolicy:
    live_retrieval: timedelta = timedelta(minutes=5)
    recent_observation: timedelta = timedelta(hours=24)
    future_tolerance: timedelta = timedelta(minutes=5)


USGS_FRESHNESS_POLICY = FreshnessPolicy()


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def evaluate_freshness(
    *, observed_at: datetime | None, source_updated_at: datetime | None,
    retrieved_at: datetime | None, now: datetime,
    source_health: FeedHealthState, policy: FreshnessPolicy = USGS_FRESHNESS_POLICY,
) -> FreshnessState:
    """Evaluate freshness without mutating data or consulting wall-clock state."""
    current = _aware(now)
    observed, updated, retrieved = map(_aware, (observed_at, source_updated_at, retrieved_at))
    if current is None or observed is None or retrieved is None:
        return FreshnessState.UNKNOWN
    if observed > current + policy.future_tolerance or retrieved > current + policy.future_tolerance:
        return FreshnessState.UNKNOWN
    if source_health in {FeedHealthState.DEGRADED, FeedHealthState.OFFLINE}:
        return FreshnessState.OFFLINE_CACHE
    if source_health != FeedHealthState.HEALTHY:
        return FreshnessState.UNKNOWN
    retrieval_age, observation_age = current - retrieved, current - observed
    if retrieval_age <= policy.live_retrieval and (updated is None or updated <= current + policy.future_tolerance):
        return FreshnessState.LIVE
    if retrieval_age <= policy.recent_observation and observation_age <= policy.recent_observation:
        return FreshnessState.RECENT
    return FreshnessState.STALE
