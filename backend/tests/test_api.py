from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import create_app


@pytest.fixture
def database_path(tmp_path: Path) -> Path:
    return tmp_path / "specterloom.db"


def make_client(database_path: Path) -> TestClient:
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
    return TestClient(application)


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
