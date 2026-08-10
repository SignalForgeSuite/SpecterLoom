"""Deterministic RDAP validation, discovery, persistence, and API tests."""

import hashlib
import json
from pathlib import Path

import httpx
import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker

from app.api.rdap import get_rdap_adapter
from app.database import Base
from app.models import Entity, EntityType, Investigation, RelationshipEvidence
from app.services.rdap_adapter import RDAPAdapter, RDAPResponseError, RDAPValidationError
from test_api import make_client, make_dns_client


DOMAIN_BOOTSTRAP = {"services": [[[["com"]][0], ["https://rdap.example/"]]]}
IPV4_BOOTSTRAP = {"services": [[[["0.0.0.0/0"]][0], ["https://rdap.example/"]]]}
IPV6_BOOTSTRAP = {"services": [[[["::/0"]][0], ["https://rdap.example/"]]]}
DOMAIN_RESPONSE = {
    "objectClassName": "domain",
    "ldhName": "EXAMPLE.COM",
    "status": ["active"],
    "entities": [{"objectClassName": "entity", "handle": "REG-1", "roles": ["registrar"], "vcardArray": ["vcard", [["fn", {}, "text", "Example Registrar"]]]}],
    "nameservers": [{"objectClassName": "nameserver", "ldhName": "NS1.EXAMPLE.COM"}],
    "secureDNS": {"delegationSigned": True},
}
IP_RESPONSE = {
    "objectClassName": "ip network",
    "handle": "NET-104-20-23-0-1",
    "startAddress": "104.20.23.0",
    "endAddress": "104.20.23.255",
    "country": "US",
    "entities": [{"handle": "ORG-1", "roles": ["registrant"], "vcardArray": ["vcard", [["org", {}, "text", "Example Network Org"]]]}],
}


class FakeRDAPClient:
    def __init__(self, rdap_response=DOMAIN_RESPONSE):
        self.rdap_response = rdap_response

    def get(self, url: str):
        if url.endswith("dns.json"):
            body = DOMAIN_BOOTSTRAP
        elif url.endswith("ipv4.json"):
            body = IPV4_BOOTSTRAP
        elif url.endswith("ipv6.json"):
            body = IPV6_BOOTSTRAP
        else:
            body = self.rdap_response
        return httpx.Response(200, json=body, request=httpx.Request("GET", url))


@pytest.fixture
def database_path(tmp_path: Path) -> Path:
    return tmp_path / "specterloom.db"


@pytest.fixture(autouse=True)
def clear_bootstrap_cache():
    RDAPAdapter._bootstrap_cache.clear()
    yield
    RDAPAdapter._bootstrap_cache.clear()


@pytest.mark.parametrize("kind,value,expected", [(EntityType.DOMAIN, "EXAMPLE.COM.", ("DOMAIN", "example.com")), (EntityType.IP, "104.20.23.154", ("IPv4", "104.20.23.154")), (EntityType.IP, "2001:0db8::1", ("IPv6", "2001:db8::1"))])
def test_rdap_input_validation(kind, value, expected):
    assert RDAPAdapter.validate(kind, value) == expected


def test_rdap_rejects_unsupported_entity_type():
    with pytest.raises(RDAPValidationError, match="only DOMAIN and IP"):
        RDAPAdapter.validate(EntityType.HOST, "ns.example.com")


def test_bootstrap_resolution_is_deterministic():
    adapter = RDAPAdapter(FakeRDAPClient())
    assert adapter.resolve_service("DOMAIN", "example.com") == "https://rdap.example/"
    assert adapter.resolve_service("IPv4", "104.20.23.154") == "https://rdap.example/"
    assert adapter.resolve_service("IPv6", "2001:db8::1") == "https://rdap.example/"


def _rdap_client(database_path: Path, response):
    client = make_dns_client(database_path)
    client.app.dependency_overrides[get_rdap_adapter] = lambda: RDAPAdapter(FakeRDAPClient(response))
    return client


def test_domain_rdap_persists_registrar_nameserver_evidence_and_is_idempotent(database_path: Path):
    with _rdap_client(database_path, DOMAIN_RESPONSE) as client:
        investigation_id = client.post("/investigations", json={"name": "RDAP", "target": "example.com"}).json()["id"]
        dns = client.post(f"/investigations/{investigation_id}/transforms/dns", json={"domain": "example.com"}).json()
        domain_id = next(item["id"] for item in dns["entities"] if item["entity_type"] == "DOMAIN")
        endpoint = f"/investigations/{investigation_id}/transforms/rdap"
        first = client.post(endpoint, json={"entity_id": domain_id})
        second = client.post(endpoint, json={"entity_id": domain_id})
        detail = client.get(f"/investigations/{investigation_id}").json()

    assert first.status_code == second.status_code == 200
    assert first.json()["investigation_id"] == investigation_id
    assert {item["entity_type"] for item in first.json()["entities"]} == {"DOMAIN", "REGISTRAR", "HOST"}
    assert {item["relationship_type"] for item in first.json()["relationships"]} == {"REGISTERED_VIA", "RDAP_NAMESERVER"}
    evidence = first.json()["evidence"][0]
    assert evidence["sha256"] == hashlib.sha256(evidence["raw_data"].encode()).hexdigest()
    assert second.json()["evidence"][0]["id"] == evidence["id"]
    assert len([item for item in detail["entities"] if item["entity_type"] == "REGISTRAR"]) == 1
    assert len([item for item in detail["evidence"] if item["source_name"] == "RDAP"]) == 1

    engine = create_engine(f"sqlite:///{database_path}")
    with Session(engine) as session:
        links = session.scalars(select(RelationshipEvidence).where(RelationshipEvidence.evidence_id == evidence["id"])).all()
    assert len(links) == 2


def test_ip_rdap_expands_same_investigation_with_network_and_organization(database_path: Path):
    with _rdap_client(database_path, IP_RESPONSE) as client:
        investigation_id = client.post("/investigations", json={"name": "RDAP IP", "target": "example.com"}).json()["id"]
        dns = client.post(f"/investigations/{investigation_id}/transforms/dns", json={"domain": "example.com"}).json()
        ip_id = next(item["id"] for item in dns["entities"] if item["entity_type"] == "IP" and ":" not in item["value"])
        response = client.post(f"/investigations/{investigation_id}/transforms/rdap", json={"entity_id": ip_id})
        detail = client.get(f"/investigations/{investigation_id}").json()

    assert response.status_code == 200
    assert {item["entity_type"] for item in response.json()["entities"]} == {"IP", "NETWORK", "ORGANIZATION"}
    assert {item["relationship_type"] for item in response.json()["relationships"]} == {"BELONGS_TO_NETWORK", "REGISTERED_TO"}
    assert detail["investigation"]["id"] == investigation_id
    assert any(item["source_name"] == "DNS" for item in detail["evidence"])
    assert any(item["source_name"] == "RDAP" for item in detail["evidence"])


def test_redacted_or_missing_fields_are_not_guessed(database_path: Path):
    minimal = {"objectClassName": "domain", "ldhName": "EXAMPLE.COM", "entities": [{"roles": ["registrant"]}]}
    with _rdap_client(database_path, minimal) as client:
        iid = client.post("/investigations", json={"name": "minimal", "target": "example.com"}).json()["id"]
        domain_id = next(item["id"] for item in client.post(f"/investigations/{iid}/transforms/dns", json={"domain": "example.com"}).json()["entities"] if item["entity_type"] == "DOMAIN")
        response = client.post(f"/investigations/{iid}/transforms/rdap", json={"entity_id": domain_id})
    assert response.status_code == 200
    assert [item["entity_type"] for item in response.json()["entities"]] == ["DOMAIN"]
    assert response.json()["relationships"] == []


def test_rdap_failure_rolls_back_without_corrupting_investigation(database_path: Path):
    class MalformedClient(FakeRDAPClient):
        def get(self, url):
            if url.endswith("dns.json"):
                return super().get(url)
            return httpx.Response(200, content=b"not-json", request=httpx.Request("GET", url))

    with make_dns_client(database_path) as client:
        client.app.dependency_overrides[get_rdap_adapter] = lambda: RDAPAdapter(MalformedClient())
        iid = client.post("/investigations", json={"name": "failure", "target": "example.com"}).json()["id"]
        dns = client.post(f"/investigations/{iid}/transforms/dns", json={"domain": "example.com"}).json()
        domain_id = next(item["id"] for item in dns["entities"] if item["entity_type"] == "DOMAIN")
        failed = client.post(f"/investigations/{iid}/transforms/rdap", json={"entity_id": domain_id})
        detail = client.get(f"/investigations/{iid}")
    assert failed.status_code == 502
    assert detail.status_code == 200
    assert all(item["source_name"] == "DNS" for item in detail.json()["evidence"])


def test_existing_entity_enum_values_reopen_after_vocabulary_extension(database_path: Path):
    engine = create_engine(f"sqlite:///{database_path}")
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    with factory() as session:
        investigation = Investigation(name="legacy", target="example.com")
        session.add(investigation); session.flush()
        for kind in (EntityType.DOMAIN, EntityType.IP, EntityType.DNS_RECORD, EntityType.HOST, EntityType.SOURCE):
            session.add(Entity(investigation_id=investigation.id, entity_type=kind, value=kind.value, normalized_value=kind.value))
        session.commit(); iid = investigation.id
    with factory() as session:
        assert {item.entity_type for item in session.scalars(select(Entity).where(Entity.investigation_id == iid))} == {EntityType.DOMAIN, EntityType.IP, EntityType.DNS_RECORD, EntityType.HOST, EntityType.SOURCE}
