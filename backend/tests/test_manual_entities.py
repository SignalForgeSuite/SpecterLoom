"""Manual location entity allowlist, normalization, and provenance coverage."""

import hashlib
import json

import pytest

from test_api import make_client


def create_case(client) -> int:
    return client.post("/investigations", json={"name": "Manual review", "target": "example.com"}).json()["id"]


@pytest.mark.parametrize("entity_type", ["BUSINESS", "ADDRESS", "PLACE"])
def test_supported_manual_entity_persists_observation(database_path, entity_type: str) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        response = client.post(f"/investigations/{case_id}/entities", json={
            "entity_type": entity_type,
            "value": "  Barrel & Bones NRH  ",
            "source_name": "Operator Observation",
            "source_reference": "field-note-7",
            "notes": "Observed on public signage",
        })
        detail = client.get(f"/investigations/{case_id}").json()

    assert response.status_code == 201
    assert response.json()["investigation_id"] == case_id
    assert response.json()["entity"]["normalized_value"] == "barrel & bones nrh"
    evidence = response.json()["evidence"]
    raw = json.loads(evidence["raw_data"])
    assert evidence["evidence_class"] == "OBSERVATION"
    assert evidence["transform_name"] == "ManualEntityIngest"
    assert raw["entity_type"] == entity_type and raw["source_reference"] == "field-note-7"
    assert hashlib.sha256(evidence["raw_data"].encode()).hexdigest() == evidence["sha256"]
    assert len(detail["entities"]) == 1 and len(detail["evidence"]) == 1


@pytest.mark.parametrize("entity_type", ["IP", "DOMAIN", "PERSON", "EMAIL", "LOCATION"])
def test_manual_endpoint_rejects_types_outside_explicit_allowlist(database_path, entity_type: str) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        response = client.post(f"/investigations/{case_id}/entities", json={"entity_type": entity_type, "value": "unsafe"})
        detail = client.get(f"/investigations/{case_id}").json()
    assert response.status_code == 422
    assert detail["entities"] == [] and detail["evidence"] == []


def test_manual_entity_defaults_source_without_inventing_reference(database_path) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        response = client.post(f"/investigations/{case_id}/entities", json={"entity_type": "BUSINESS", "value": "KCL"})
    raw = json.loads(response.json()["evidence"]["raw_data"])
    assert response.status_code == 201
    assert response.json()["evidence"]["source_name"] == "Manual Investigation Entry"
    assert raw["source_reference"] is None and raw["notes"] is None
