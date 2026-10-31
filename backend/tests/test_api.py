from pathlib import Path
import hashlib
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.api.dns import get_dns_adapter
from app.main import create_app
from app.services.dns_adapter import DNSAdapter


@pytest.fixture
def database_path(tmp_path: Path) -> Path:
    return tmp_path / "specterloom.db"


def make_client(database_path: Path, *, authenticated: bool = True) -> TestClient:
    engine = create_engine(
        f"sqlite:///{database_path}", connect_args={"check_same_thread": False}
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(dbapi_connection, _connection_record) -> None:
        dbapi_connection.execute("PRAGMA foreign_keys=ON")

    session_factory = sessionmaker(bind=engine, expire_on_commit=False)
    Base.metadata.create_all(engine)
    application = create_app(initialize_database=False)

    def override_database():
        with session_factory() as session:
            yield session

    application.dependency_overrides[get_db] = override_database
    client = TestClient(application)
    if authenticated:
        # Exercise real bearer validation; never override the authentication guard.
        from app.auth import issue_token, session_expiry
        from app.models import AuthSession, User, UserRole
        from sqlalchemy import select
        with session_factory() as session:
            user = session.scalar(select(User).where(User.username == "fixture-operator"))
            if user is None:
                user = User(username="fixture-operator", display_name="Test operator",
                            password_hash="not-a-login-credential", role=UserRole.MANAGER,
                            is_active=True, preferences="{}")
                session.add(user)
                session.flush()
            token, digest = issue_token()
            session.add(AuthSession(user_id=user.id, token_hash=digest, expires_at=session_expiry()))
            session.commit()
        client.headers["Authorization"] = f"Bearer {token}"
    return client


def test_health_endpoint(database_path: Path) -> None:
    with make_client(database_path) as client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "app": "SpecterLoom",
        "database": "connected",
    }


def test_create_and_get_empty_investigation(database_path: Path) -> None:
    with make_client(database_path) as client:
        created = client.post(
            "/investigations", json={"name": "Authorized review", "target": "example.org"}
        )
        assert created.status_code == 201
        investigation_id = created.json()["id"]

        detail = client.get(f"/investigations/{investigation_id}")
        listing = client.get("/investigations")

    assert listing.status_code == 200
    assert len(listing.json()) == 1
    assert detail.status_code == 200
    assert detail.json()["investigation"]["target"] == "example.org"
    assert detail.json()["entities"] == []
    assert detail.json()["relationships"] == []
    assert detail.json()["evidence"] == []


def test_database_reopens_persisted_investigation(database_path: Path) -> None:
    with make_client(database_path) as client:
        created = client.post(
            "/investigations", json={"name": "Persistent review", "target": "example.net"}
        )
        investigation_id = created.json()["id"]

    with make_client(database_path) as reopened_client:
        response = reopened_client.get(f"/investigations/{investigation_id}")

    assert response.status_code == 200
    assert response.json()["investigation"]["name"] == "Persistent review"


@pytest.mark.parametrize("invalid_id", ["0", "-1", "not-an-id"])
def test_invalid_investigation_ids_are_rejected(database_path: Path, invalid_id: str) -> None:
    with make_client(database_path) as client:
        response = client.get(f"/investigations/{invalid_id}")
    assert response.status_code == 422


def test_missing_investigation_returns_not_found(database_path: Path) -> None:
    with make_client(database_path) as client:
        response = client.get("/investigations/999")
    assert response.status_code == 404


def test_blank_investigation_fields_are_rejected(database_path: Path) -> None:
    with make_client(database_path) as client:
        response = client.post("/investigations", json={"name": "   ", "target": "example.org"})
    assert response.status_code == 422


def test_case_metadata_updates_without_mutating_persisted_graph(database_path: Path) -> None:
    with make_dns_client(database_path) as client:
        created = client.post(
            "/investigations", json={"name": "Investigation: example.com", "target": "example.com"}
        ).json()
        investigation_id = created["id"]
        client.post(
            f"/investigations/{investigation_id}/transforms/dns", json={"domain": "example.com"}
        )
        before = client.get(f"/investigations/{investigation_id}").json()
        read_timestamp = before["investigation"]["updated_at"]

        assert client.get(f"/investigations/{investigation_id}").json()["investigation"]["updated_at"] == read_timestamp
        renamed = client.patch(
            f"/investigations/{investigation_id}",
            json={
                "name": "Example.com Infrastructure Training",
                "description": "Training case used to validate SpecterLoom infrastructure discovery and pivot workflows.",
                "status": "ARCHIVED",
            },
        )
        after = client.get(f"/investigations/{investigation_id}").json()

    assert renamed.status_code == 200
    assert renamed.json()["id"] == investigation_id
    assert renamed.json()["updated_at"] != read_timestamp
    assert after["investigation"]["name"] == "Example.com Infrastructure Training"
    assert after["investigation"]["description"].startswith("Training case")
    assert after["investigation"]["status"] == "ARCHIVED"
    assert after["entities"] == before["entities"]
    assert after["relationships"] == before["relationships"]
    assert after["evidence"] == before["evidence"]

    with make_client(database_path) as reopened_client:
        reopened = reopened_client.patch(
            f"/investigations/{investigation_id}", json={"status": "OPEN"}
        )
        persisted = reopened_client.get(f"/investigations/{investigation_id}").json()

    assert reopened.status_code == 200
    assert persisted["investigation"]["description"] == after["investigation"]["description"]
    assert persisted["investigation"]["status"] == "OPEN"
    assert persisted["entities"] == before["entities"]


@pytest.mark.parametrize(
    ("payload", "expected_status"),
    [
        ({"name": "   "}, 422),
        ({"status": "DELETED"}, 422),
        ({"target": "changed.example"}, 422),
        ({}, 422),
    ],
)
def test_case_metadata_update_rejects_invalid_or_unsupported_fields(
    database_path: Path, payload: dict[str, str], expected_status: int
) -> None:
    with make_client(database_path) as client:
        investigation_id = client.post(
            "/investigations", json={"name": "Case", "target": "example.org"}
        ).json()["id"]
        response = client.patch(f"/investigations/{investigation_id}", json=payload)
    assert response.status_code == expected_status


def test_case_metadata_update_returns_not_found(database_path: Path) -> None:
    with make_client(database_path) as client:
        response = client.patch("/investigations/999", json={"name": "Missing"})
    assert response.status_code == 404


class FakeAnswer(list):
    @property
    def rrset(self):
        return self if self else None


class FakeResolver:
    def __init__(self) -> None:
        self.answers = {
            "A": FakeAnswer(["93.184.216.34", "93.184.216.34"]),
            "AAAA": FakeAnswer(["2606:2800:220:1:248:1893:25c8:1946"]),
            "MX": FakeAnswer([SimpleNamespace(preference=10, exchange="Mail.EXAMPLE.com.")]),
            "NS": FakeAnswer([SimpleNamespace(target="NS1.EXAMPLE.com.")]),
            "TXT": FakeAnswer([SimpleNamespace(strings=(b"v=spf1 ", b"-all"))]),
            "CNAME": FakeAnswer([SimpleNamespace(target="Alias.EXAMPLE.com.")]),
        }

    def resolve(self, _domain, record_type, **_kwargs):
        return self.answers[record_type]


def make_dns_client(database_path: Path) -> TestClient:
    client = make_client(database_path)
    client.app.dependency_overrides[get_dns_adapter] = lambda: DNSAdapter(FakeResolver())
    return client


@pytest.mark.parametrize(
    "domain",
    [
        "https://example.com",
        "example.com/path",
        "example.com:8080",
        '"; rm -rf /"',
        " example.com",
        "example .com",
        "localhost",
        "127.0.0.1",
        "-bad.example",
    ],
)
def test_dns_transform_rejects_non_domain_input(database_path: Path, domain: str) -> None:
    with make_dns_client(database_path) as client:
        investigation_id = client.post(
            "/investigations", json={"name": "DNS review", "target": "example.com"}
        ).json()["id"]
        response = client.post(
            f"/investigations/{investigation_id}/transforms/dns", json={"domain": domain}
        )
    assert response.status_code == 422


def test_dns_transform_persists_graph_evidence_and_prevents_duplicates(
    database_path: Path,
) -> None:
    with make_dns_client(database_path) as client:
        investigation_id = client.post(
            "/investigations", json={"name": "DNS review", "target": "example.com"}
        ).json()["id"]
        endpoint = f"/investigations/{investigation_id}/transforms/dns"
        first = client.post(endpoint, json={"domain": "EXAMPLE.COM."})
        second = client.post(endpoint, json={"domain": "example.com"})

    assert first.status_code == 200
    payload = first.json()
    assert payload["target"] == "example.com"
    assert payload["transform"] == "DNSAdapter"
    assert len(payload["entities"]) == 7
    assert len(payload["relationships"]) == 6
    assert len(payload["evidence"]) == 6
    assert {item["relationship_type"] for item in payload["relationships"]} == {
        "RESOLVES_TO",
        "USES_MAILSERVER",
        "USES_NAMESERVER",
        "HAS_DNS_RECORD",
        "ALIASES_TO",
    }
    assert len(second.json()["entities"]) == 7
    assert len(second.json()["relationships"]) == 6
    assert len(second.json()["evidence"]) == 6

    for evidence in payload["evidence"]:
        canonical = json.dumps(
            json.loads(evidence["raw_data"]),
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=True,
        )
        assert evidence["evidence_class"] == "FACT"
        assert evidence["source_name"] == "DNS"
        assert evidence["transform_name"] == "DNSAdapter"
        assert evidence["sha256"] == hashlib.sha256(canonical.encode()).hexdigest()


def test_reopened_investigation_returns_persisted_dns_entities(database_path: Path) -> None:
    with make_dns_client(database_path) as client:
        investigation_id = client.post(
            "/investigations", json={"name": "DNS review", "target": "example.com"}
        ).json()["id"]
        transformed = client.post(
            f"/investigations/{investigation_id}/transforms/dns",
            json={"domain": "sub.example.com"},
        )
        assert transformed.status_code == 200

    with make_client(database_path) as reopened_client:
        detail = reopened_client.get(f"/investigations/{investigation_id}")

    assert detail.status_code == 200
    assert len(detail.json()["entities"]) == 7
    assert len(detail.json()["relationships"]) == 6
    assert len(detail.json()["evidence"]) == 6


def test_dns_host_pivot_keeps_selected_host_as_relationship_origin(database_path: Path) -> None:
    with make_dns_client(database_path) as client:
        investigation_id = client.post(
            "/investigations", json={"name": "DNS pivots", "target": "example.com"}
        ).json()["id"]
        endpoint = f"/investigations/{investigation_id}/transforms/dns"
        initial = client.post(endpoint, json={"domain": "example.com"}).json()
        host = next(item for item in initial["entities"] if item["entity_type"] == "HOST")

        pivot = client.post(
            endpoint, json={"domain": host["value"], "entity_id": host["id"]}
        )
        detail = client.get(f"/investigations/{investigation_id}").json()

    assert pivot.status_code == 200
    assert any(
        item["source_entity_id"] == host["id"] for item in pivot.json()["relationships"]
    )
    assert not any(
        item["entity_type"] == "DOMAIN" and item["value"] == host["value"]
        for item in detail["entities"]
    )


def test_dns_entity_pivot_rejects_mismatched_value(database_path: Path) -> None:
    with make_dns_client(database_path) as client:
        investigation_id = client.post(
            "/investigations", json={"name": "DNS pivots", "target": "example.com"}
        ).json()["id"]
        endpoint = f"/investigations/{investigation_id}/transforms/dns"
        initial = client.post(endpoint, json={"domain": "example.com"}).json()
        domain = next(item for item in initial["entities"] if item["entity_type"] == "DOMAIN")
        response = client.post(
            endpoint, json={"domain": "different.example.com", "entity_id": domain["id"]}
        )

    assert response.status_code == 422
    assert response.json()["detail"] == "DNS target does not match selected entity"
