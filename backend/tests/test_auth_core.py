from datetime import datetime, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.adapters.base import SourceAdapter
from app.auth import hash_password, verify_password
from app.database import Base
from app.domain import EventObservationInput
from app.models import FeedHealthState, FreshnessState, User, UserRole, VerificationState
from test_api import make_client


def create_user(path, *, active=True, role=UserRole.MANAGER):
    engine = create_engine(f"sqlite:///{path}")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        user = User(username="operator", display_name="Local Operator", password_hash=hash_password("correct horse battery"), role=role, is_active=active)
        session.add(user); session.commit()


def test_password_hash_is_salted_and_not_plaintext():
    first = hash_password("correct horse battery"); second = hash_password("correct horse battery")
    assert first != second and "correct horse battery" not in first
    assert verify_password("correct horse battery", first)
    assert not verify_password("wrong password", first)


def test_login_success_failure_role_and_persistence(database_path):
    create_user(database_path)
    with make_client(database_path, authenticated=False) as client:
        denied = client.post("/auth/login", json={"username": "operator", "password": "wrong"})
        accepted = client.post("/auth/login", json={"username": "operator", "password": "correct horse battery"})
        token = accepted.json()["access_token"]
        me = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert denied.status_code == 401
    assert accepted.status_code == 200 and accepted.json()["user"]["role"] == "MANAGER"
    assert me.status_code == 200 and me.json()["username"] == "operator"


def test_inactive_user_rejected(database_path):
    create_user(database_path, active=False)
    with make_client(database_path, authenticated=False) as client:
        response = client.post("/auth/login", json={"username": "operator", "password": "correct horse battery"})
    assert response.status_code == 403


def test_observation_states_and_validation_are_independent():
    now = datetime.now(timezone.utc)
    item = EventObservationInput(event_type="field_note", label="Operator observation", observed_at=now, retrieved_at=now, first_observed=now, last_observed=now, source_id="local", source_record_id="1", confidence=.7, freshness_state=FreshnessState.OFFLINE_CACHE, verification_state=VerificationState.UNVERIFIED)
    assert item.freshness_state is FreshnessState.OFFLINE_CACHE
    assert item.verification_state is VerificationState.UNVERIFIED
    assert set(FeedHealthState) == {FeedHealthState.HEALTHY, FeedHealthState.DEGRADED, FeedHealthState.OFFLINE, FeedHealthState.UNKNOWN}
    assert issubclass(SourceAdapter, object)
    with pytest.raises(ValueError, match="supplied together"):
        EventObservationInput(event_type="bad", label="Bad", latitude=1, observed_at=now, retrieved_at=now, first_observed=now, last_observed=now, source_id="local", source_record_id="2")
