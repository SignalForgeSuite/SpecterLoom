import asyncio
import json

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.adapters.usgs_earthquake import USGSEarthquakeAdapter
from app.auth import hash_password
from app.database import Base
from app.models import Entity, EntityEvidence, Evidence, EventObservation, Investigation, Relationship, RelationshipEvidence, User, UserRole
from app.services.usgs_earthquakes import refresh_usgs
from test_api import make_client
from test_auth_core import create_user
from test_usgs_earthquakes import client_for, feature


def seed_observation(path):
    engine = create_engine(f"sqlite:///{path}")
    Base.metadata.create_all(engine)
    source = client_for({"type": "FeatureCollection", "features": [feature()]})
    async def refresh():
        with Session(engine) as session:
            await refresh_usgs(session, USGSEarthquakeAdapter(client=source))
        await source.aclose()
    asyncio.run(refresh())


def auth_headers(client):
    response = client.post("/auth/login", json={"username": "operator", "password": "correct horse battery"})
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_handoff_existing_case_preserves_provenance_and_deduplicates(database_path):
    create_user(database_path); seed_observation(database_path)
    with make_client(database_path) as client:
        case_id = client.post("/investigations", json={"name": "Seismic review", "target": "Test Region"}).json()["id"]
        headers = auth_headers(client)
        first = client.post("/monitor/observations/1/handoff", json={"investigation_id": case_id}, headers=headers)
        second = client.post("/monitor/observations/1/handoff", json={"investigation_id": case_id}, headers=headers)
        detail = client.get(f"/investigations/{case_id}").json()
    assert first.status_code == 200 and first.json()["reused"] is False
    assert second.status_code == 200 and second.json()["reused"] is True
    assert len(detail["entities"]) == 2 and len(detail["relationships"]) == 1 and len(detail["evidence"]) == 1
    raw = json.loads(detail["evidence"][0]["raw_data"])
    assert raw["external_event_id"] == "test1" and raw["source_id"] == "usgs-earthquake"
    assert raw["source_reference"].endswith("/test1") and raw["adapter_origin"] == "USGSEarthquakeAdapter"
    assert raw["normalizer_origin"] == "EventObservation" and raw["preserved_at"]
    engine = create_engine(f"sqlite:///{database_path}")
    with Session(engine) as session:
        observation = session.get(EventObservation, 1)
        assert json.loads(observation.case_links) == [case_id]
        assert session.scalar(select(EntityEvidence).limit(1)) is not None
        assert session.scalar(select(RelationshipEvidence).limit(1)) is not None


def test_handoff_can_create_case_and_round_trip_graph(database_path):
    create_user(database_path); seed_observation(database_path)
    with make_client(database_path) as client:
        old_case = client.post("/investigations", json={"name": "DNS case", "target": "kreativeconsultinglab.com"}).json()
        old_entity = client.post(f"/investigations/{old_case['id']}/entities", json={"entity_type": "BUSINESS", "value": "kreativeconsultinglab.com"}).json()
        response = client.post("/monitor/observations/1/handoff", json={"new_investigation": {"name": "Earthquake case", "target": "Test Region"}}, headers=auth_headers(client))
        payload = response.json(); new_case_id = payload["investigation"]["id"]
        detail = client.get(f"/investigations/{new_case_id}").json()
        old_detail = client.get(f"/investigations/{old_case['id']}").json()
    assert response.status_code == 200 and payload["investigation"]["name"] == "Earthquake case"
    assert new_case_id != old_case["id"]
    assert {item["investigation_id"] for item in detail["entities"]} == {new_case_id}
    assert {item["value"] for item in detail["entities"]} == {"M 4.2 - Test Region", "USGS Earthquake Hazards Program"}
    assert [item["id"] for item in old_detail["entities"]] == [old_entity["entity"]["id"]]
    assert detail["evidence"][0]["transform_name"] == "MonitorObservationPreservation"


def test_handoff_rejects_missing_records_and_unauthorized_requests(database_path):
    create_user(database_path); seed_observation(database_path)
    with make_client(database_path) as client:
        case_id = client.post("/investigations", json={"name": "Case", "target": "Target"}).json()["id"]
        client.headers.pop("Authorization", None)
        unauthorized = client.post("/monitor/observations/1/handoff", json={"investigation_id": case_id})
        headers = auth_headers(client)
        missing_observation = client.post("/monitor/observations/999/handoff", json={"investigation_id": case_id}, headers=headers)
        missing_case = client.post("/monitor/observations/1/handoff", json={"investigation_id": 999}, headers=headers)
    assert unauthorized.status_code == 401
    assert missing_observation.status_code == 404 and missing_observation.json()["detail"] == "Observation no longer exists"
    assert missing_case.status_code == 404 and missing_case.json()["detail"] == "Investigation not found"


def test_handoff_same_observation_into_different_cases_is_isolated(database_path):
    create_user(database_path); seed_observation(database_path)
    with make_client(database_path) as client:
        headers = auth_headers(client)
        first_case = client.post("/investigations", json={"name": "First", "target": "Region A"}).json()["id"]
        second_case = client.post("/investigations", json={"name": "Second", "target": "Region B"}).json()["id"]
        first = client.post("/monitor/observations/1/handoff", json={"investigation_id": first_case}, headers=headers)
        second = client.post("/monitor/observations/1/handoff", json={"investigation_id": second_case}, headers=headers)
        first_detail = client.get(f"/investigations/{first_case}").json()
        second_detail = client.get(f"/investigations/{second_case}").json()
    assert first.status_code == second.status_code == 200
    assert first.json()["reused"] is second.json()["reused"] is False
    assert first.json()["evidence"]["id"] != second.json()["evidence"]["id"]
    assert len(first_detail["entities"]) == len(second_detail["entities"]) == 2
    assert {item["investigation_id"] for item in first_detail["entities"]} == {first_case}
    assert {item["investigation_id"] for item in second_detail["entities"]} == {second_case}
