"""Vigilance v0.1 read-only grouping, boundaries, and auth acceptance."""
from datetime import datetime, timezone
from types import SimpleNamespace

from app.api.vigilance import distance_km, group_observations
from app.models import FreshnessState, VerificationState
from test_api import make_client


def record(record_id=1, lat=32.82, lon=-97.20, label="Public source event"):
    time = datetime(2026, 11, 6, 12, 0, tzinfo=timezone.utc)
    return SimpleNamespace(
        id=record_id, latitude=lat, longitude=lon, event_type="WEATHER",
        observed_at=time, retrieved_at=time, label=label, source_id="nws-alerts",
        source_reference="https://www.weather.gov/",
        verification_state=VerificationState.SOURCE_REPORTED,
        freshness_state=FreshnessState.RECENT, severity="MODERATE",
    )


def test_distance_zero_and_far():
    assert distance_km(32.82, -97.2, 32.82, -97.2) == 0
    assert distance_km(32.82, -97.2, 40.7, -74) > 1000


def test_zone_selection_and_provenance():
    events = group_observations([record(), record(2, 40.7, -74)], 32.82, -97.2, 40)
    assert len(events) == 1
    assert events[0]["observation_ids"] == [1]
    assert events[0]["signal_brief"]["source_observation_ids"] == [1]
    assert events[0]["grouping_disclaimer"]


def test_missing_location_excluded():
    assert group_observations([record(lat=None)], 32.82, -97.2, 40) == []


def test_read_only_endpoint_empty_and_auth(database_path):
    with make_client(database_path) as client:
        response = client.get("/api/vigilance/signals?lat=32.82&lon=-97.2&radius_km=40")
        assert response.status_code == 200
        assert response.json()["events"] == []
        assert response.json()["zone"]["saved"] is False
        invalid = client.get("/api/vigilance/signals?lat=200&lon=-97.2")
        assert invalid.status_code == 422
    with make_client(database_path, authenticated=False) as client:
        assert client.get("/api/vigilance/signals?lat=32.82&lon=-97.2").status_code == 401
