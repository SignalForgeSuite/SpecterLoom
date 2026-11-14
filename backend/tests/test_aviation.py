"""FAA NAS status normalization, validation, and auth contract."""
from app.api import aviation
from test_api import make_client


def test_normalize_official_airport_events():
    records = aviation.normalize_events([
        {"airportId": "DFW", "groundStop": {"id": "gs-1", "reason": "weather", "startTime": "2026-11-13T20:00:00Z"}},
        {"airportId": "AUS", "freeForm": {"simpleText": "FAA airport closure notice"}},
        {"airportId": "INVALID AIRPORT", "groundDelay": {"reason": "invalid"}},
        {"airportId": "DAL", "groundDelay": None},
    ])
    assert len(records) == 2
    assert records[0]["airport"] == "DFW"
    assert records[0]["event_type"] == "GROUND_STOP"
    assert records[0]["source_url"] == aviation.FAA_URL
    assert records[1]["reason"] == "FAA airport closure notice"


def test_invalid_payload_fails_closed():
    import pytest
    with pytest.raises(ValueError):
        aviation.normalize_events({"unexpected": "structure"})


def test_auth_and_airport_code_validation(database_path):
    with make_client(database_path, authenticated=False) as client:
        assert client.get("/api/aviation/faa-events").status_code == 401
    with make_client(database_path) as client:
        assert client.get("/api/aviation/faa-events?airports=DFW,NOTVALIDCODE").status_code == 422


def test_endpoint_filters_airports_without_network(database_path, monkeypatch):
    import asyncio
    async def fake_snapshot():
        return {
            "status": "OK", "checked_at": "2026-11-13T20:00:00Z",
            "source_url": aviation.FAA_URL, "provider": "FAA NAS Status",
            "disclaimer": "Source-only", "events": [
                {"airport": "DFW", "event_type": "GROUND_STOP"},
                {"airport": "JFK", "event_type": "GROUND_DELAY"},
            ],
        }
    monkeypatch.setattr(aviation, "fetch_snapshot", fake_snapshot)
    with make_client(database_path) as client:
        result = client.get("/api/aviation/faa-events?airports=DFW,DAL,AUS")
        assert result.status_code == 200
        data = result.json()
        assert data["airports"] == ["DFW", "DAL", "AUS"]
        assert data["all_airport_event_count"] == 2
        assert [item["airport"] for item in data["events"]] == ["DFW"]
