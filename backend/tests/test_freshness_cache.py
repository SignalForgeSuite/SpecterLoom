from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import sessionmaker

from app.database import Base, build_engine
from app.models import EventObservation, FeedHealthState, FreshnessState
from app.services.freshness import evaluate_freshness
from app.services.usgs_earthquakes import cleanup_observations


NOW = datetime(2026, 1, 1, 12, tzinfo=timezone.utc)


def test_freshness_policy_is_deterministic():
    common = dict(source_updated_at=NOW - timedelta(minutes=2), now=NOW, source_health=FeedHealthState.HEALTHY)
    assert evaluate_freshness(observed_at=NOW - timedelta(minutes=10), retrieved_at=NOW - timedelta(minutes=2), **common) == FreshnessState.LIVE
    assert evaluate_freshness(observed_at=NOW - timedelta(hours=2), retrieved_at=NOW - timedelta(hours=1), **common) == FreshnessState.RECENT
    assert evaluate_freshness(observed_at=NOW - timedelta(days=2), retrieved_at=NOW - timedelta(days=2), **common) == FreshnessState.STALE
    assert evaluate_freshness(observed_at=NOW, retrieved_at=NOW, source_updated_at=NOW, now=NOW, source_health=FeedHealthState.DEGRADED) == FreshnessState.OFFLINE_CACHE
    assert evaluate_freshness(observed_at=None, retrieved_at=NOW, **common) == FreshnessState.UNKNOWN


def _record(record_id: str, case_links: str) -> EventObservation:
    old = NOW - timedelta(days=31)
    return EventObservation(event_type="EARTHQUAKE", label=record_id, observed_at=old, retrieved_at=old,
        first_observed=old, last_observed=old, source_id="usgs-earthquake", source_record_id=record_id,
        properties="{}", tags="[]", case_links=case_links)


def test_retention_cleanup_protects_case_linked_observations(database_path):
    engine = build_engine(database_path); Base.metadata.create_all(engine); Session = sessionmaker(bind=engine)
    with Session() as session:
        session.add_all([_record("transient", "[]"), _record("evidence", "[42]")]); session.commit()
        assert cleanup_observations(session, older_than=NOW - timedelta(days=30)) == 1
        assert [item.source_record_id for item in session.query(EventObservation).all()] == ["evidence"]
