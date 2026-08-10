"""Contact entity safety, persistence, provenance, and pivot coverage."""

import hashlib
import json

from test_api import make_client


def create_case(client) -> int:
    return client.post("/investigations", json={"name": "Public contact review", "target": "example.com"}).json()["id"]


def observation(entity_type: str, value: str, **extra) -> dict:
    return {"entity_type": entity_type, "value": value, "source_name": "Public Website", "source_reference": "https://example.com/contact", **extra}


def test_email_normalization_deduplication_evidence_and_domain_pivot(database_path) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        first = client.post(f"/investigations/{case_id}/entities/contact", json=observation("EMAIL", " User@Example.COM "))
        second = client.post(f"/investigations/{case_id}/entities/contact", json=observation("EMAIL", "User@example.com"))
        email = first.json()["entity"]
        pivot = client.post(f"/investigations/{case_id}/transforms/email-domain", json={"entity_id": email["id"]})
        detail = client.get(f"/investigations/{case_id}").json()

    assert first.status_code == 201 and second.status_code == 201
    assert email["normalized_value"] == "User@example.com"
    assert second.json()["entity"]["id"] == email["id"] and second.json()["reused"] is True
    assert pivot.status_code == 200
    domain = next(item for item in detail["entities"] if item["entity_type"] == "DOMAIN")
    relationship = next(item for item in detail["relationships"] if item["relationship_type"] == "USES_DOMAIN")
    assert domain["normalized_value"] == "example.com"
    assert relationship["source_entity_id"] == email["id"] and relationship["target_entity_id"] == domain["id"]
    assert not any(item["entity_type"] == "PERSON" for item in detail["entities"])
    for evidence in detail["evidence"]:
        canonical = json.dumps(json.loads(evidence["raw_data"]), sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        assert evidence["sha256"] == hashlib.sha256(canonical.encode()).hexdigest()


def test_invalid_email_and_empty_provenance_are_rejected(database_path) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        malformed = client.post(f"/investigations/{case_id}/entities/contact", json=observation("EMAIL", "not-an-email"))
        no_source = client.post(f"/investigations/{case_id}/entities/contact", json={**observation("PERSON", "Jane Example"), "source_reference": " "})
    assert malformed.status_code == 422
    assert no_source.status_code == 422


def test_phone_normalization_and_ambiguous_number_does_not_invent_country(database_path) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        international = client.post(f"/investigations/{case_id}/entities/contact", json=observation("PHONE", "+18175551212")).json()["entity"]
        ambiguous = client.post(f"/investigations/{case_id}/entities/contact", json=observation("PHONE", "817 555 1212")).json()["entity"]
    assert international["normalized_value"] == "+18175551212"
    assert json.loads(international["attributes"])["region"] == "US"
    ambiguous_metadata = json.loads(ambiguous["attributes"])
    assert ambiguous_metadata["e164"] is None and ambiguous_metadata["region"] is None


def test_username_normalization_deduplicates_handle_without_creating_identity(database_path) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        first = client.post(f"/investigations/{case_id}/entities/contact", json=observation("USERNAME", "@sampleuser")).json()
        second = client.post(f"/investigations/{case_id}/entities/contact", json=observation("USERNAME", "sampleuser", source_name="Public Profile", source_reference="https://social.example/sampleuser")).json()
        detail = client.get(f"/investigations/{case_id}").json()
    assert first["entity"]["normalized_value"] == "sampleuser"
    assert second["entity"]["id"] == first["entity"]["id"]
    assert not detail["relationships"] and not any(item["entity_type"] == "PERSON" for item in detail["entities"])


def test_people_with_same_name_are_not_merged_and_reopen(database_path) -> None:
    with make_client(database_path) as client:
        case_id = create_case(client)
        first = client.post(f"/investigations/{case_id}/entities/contact", json=observation("PERSON", "Jane Example", raw_observation="Jane Example is the listed director.")).json()
        second = client.post(f"/investigations/{case_id}/entities/contact", json=observation("PERSON", "Jane Example", raw_observation="Jane Example is quoted as the author.", source_reference="https://example.com/article")).json()
    with make_client(database_path) as reopened:
        detail = reopened.get(f"/investigations/{case_id}").json()
    assert first["entity"]["id"] != second["entity"]["id"]
    assert len([item for item in detail["entities"] if item["entity_type"] == "PERSON"]) == 2
    assert len(detail["evidence"]) == 2


def test_email_domain_rejects_wrong_type_and_cross_case_entity(database_path) -> None:
    with make_client(database_path) as client:
        first_case = create_case(client); second_case = create_case(client)
        username = client.post(f"/investigations/{first_case}/entities/contact", json=observation("USERNAME", "sampleuser")).json()["entity"]
        wrong_type = client.post(f"/investigations/{first_case}/transforms/email-domain", json={"entity_id": username["id"]})
        cross_case = client.post(f"/investigations/{second_case}/transforms/email-domain", json={"entity_id": username["id"]})
    assert wrong_type.status_code == 422
    assert cross_case.status_code == 404
