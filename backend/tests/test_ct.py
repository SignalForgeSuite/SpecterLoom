"""Deterministic Certificate Transparency parsing, persistence, and API tests."""

import hashlib
import json

import httpx
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.database import Base
from app.models import Entity, EntityType, Investigation
from app.services.ct_adapter import CTAdapter, CTAdapterError, CTValidationError


RECORDS = [
    {"id": 123, "common_name": "WWW.Example.com", "name_value": "www.example.com\napi.example.com\n*.example.com\ntotallydifferentdomain.com", "issuer_name": "Test CA", "not_before": "2025-01-01", "not_after": "2025-04-01", "serial_number": "01"},
    {"id": 124, "common_name": "api.example.com", "name_value": "api.example.com."},
]


class StubClient:
    def __init__(self, payload=RECORDS, status=200):
        self.payload, self.status = payload, status

    def get(self, url, params):
        request = httpx.Request("GET", url, params=params)
        return httpx.Response(self.status, request=request, json=self.payload)


@pytest.fixture
def case():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        investigation = Investigation(name="Existing case", target="example.com")
        session.add(investigation); session.flush()
        domain = Entity(investigation_id=investigation.id, entity_type=EntityType.DOMAIN, value="example.com", normalized_value="example.com")
        session.add(domain); session.commit()
        yield session, investigation, domain


@pytest.mark.parametrize("value", ["localhost", "https://example.com", "bad domain.com", "127.0.0.1"])
def test_validation_happens_before_request(value):
    with pytest.raises(ValueError):
        CTAdapter(StubClient()).fetch(value)


def test_parsing_newlines_wildcards_scope_and_deduplication():
    names = CTAdapter.names(RECORDS[0], "example.com")
    assert names == {"example.com", "www.example.com", "api.example.com"}


def test_persists_supported_graph_evidence_and_is_idempotent(case):
    session, investigation, domain = case
    adapter = CTAdapter(StubClient())
    first = adapter.run(session, investigation, domain)
    second = adapter.run(session, investigation, domain)
    entities, relationships, evidence, metadata = first
    assert {item.value for item in entities if item.entity_type == EntityType.CERTIFICATE} == {"crt.sh:123", "crt.sh:124"}
    assert {item.value for item in entities if item.entity_type == EntityType.HOST} == {"example.com", "www.example.com", "api.example.com"}
    kinds = [item.relationship_type for item in relationships]
    assert kinds.count("HAS_CERTIFICATE") == 2
    assert kinds.count("COVERS_HOST") == 4
    assert kinds.count("HAS_SUBDOMAIN") == 2
    root = next(item for item in entities if item.entity_type == EntityType.HOST and item.value == "example.com")
    assert not any(item.relationship_type == "HAS_SUBDOMAIN" and item.target_entity_id == root.id for item in relationships)
    assert all(item.sha256 == hashlib.sha256(item.raw_data.encode()).hexdigest() for item in evidence)
    assert all(item.relationships for item in evidence)
    assert metadata == {"truncated": False, "returned_records": 2, "total_records": 2, "record_cap": 500}
    assert tuple(len(items) for items in second[:3]) == tuple(len(items) for items in first[:3])
    assert session.query(Entity).count() == 6
    assert len({item.id for item in second[2]}) == 2


def test_unsupported_entity_and_failure_preserve_case(case):
    session, investigation, domain = case
    host = Entity(investigation_id=investigation.id, entity_type=EntityType.HOST, value="www.example.com", normalized_value="www.example.com")
    session.add(host); session.commit()
    with pytest.raises(CTValidationError):
        CTAdapter(StubClient()).run(session, investigation, host)
    with pytest.raises(CTAdapterError):
        CTAdapter(StubClient(status=503)).run(session, investigation, domain)
    session.rollback()
    assert session.get(Investigation, investigation.id).name == "Existing case"


def test_record_cap_is_reported():
    records = [{"id": number, "common_name": "example.com"} for number in range(501)]
    returned, _, truncated, total = CTAdapter(StubClient(records)).fetch("example.com")
    assert len(returned) == 500 and truncated is True and total == 501
