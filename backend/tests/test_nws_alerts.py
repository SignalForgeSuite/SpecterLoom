import asyncio
from datetime import datetime, timedelta, timezone
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from app.adapters.nws_alerts import NWSAlertsAdapter
from app.database import Base, build_engine
from app.models import CacheState, EventObservation, FeedHealthState, FreshnessState
from app.services.nws_alerts import refresh_nws
from app.services.usgs_earthquakes import list_observations
from app.source_errors import SourceErrorCategory, classify_source_error


def feature(*, geometry=True, expires=None):
    now = datetime.now(timezone.utc)
    alert_id = "https://api.weather.gov/alerts/urn:oid:2.49.0.1.test"
    return {"id": alert_id, "type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[-100, 35], [-99, 35], [-99, 36], [-100, 35]]]} if geometry else None, "properties": {"id": alert_id, "event": "Severe Thunderstorm Warning", "headline": "Severe Thunderstorm Warning issued for Test County", "description": "Official test-compatible description", "instruction": "Move indoors.", "severity": "Severe", "certainty": "Observed", "urgency": "Immediate", "status": "Actual", "messageType": "Alert", "sent": now.isoformat(), "effective": now.isoformat(), "onset": now.isoformat(), "expires": (expires or now + timedelta(hours=1)).isoformat(), "ends": None, "areaDesc": "Test County", "affectedZones": ["https://api.weather.gov/zones/county/TXC001"]}}


def client(payload, status=200):
    def handler(request):
        assert "SpecterLoom" in request.headers["user-agent"]
        return httpx.Response(status, json=payload, headers={"content-type": "application/geo+json"})
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_fetch_normalize_truth_geometry_and_distinct_nws_semantics():
    async def run():
        http = client({"type": "FeatureCollection", "features": [feature()]}); adapter = NWSAlertsAdapter(client=http)
        item = adapter.normalize(list(await adapter.fetch())[0]); await http.aclose()
        assert item.source_record_id.startswith("https://api.weather.gov/alerts/")
        assert item.geometry["type"] == "Polygon" and item.latitude is None and item.longitude is None
        assert item.severity == "Severe" and item.properties["certainty"] == "Observed" and item.properties["urgency"] == "Immediate"
        assert item.confidence is None and item.verification_state.value == "SOURCE_REPORTED" and len(item.evidence_hash) == 64
    asyncio.run(run())


def test_missing_geometry_never_fabricates_location():
    item = NWSAlertsAdapter().normalize(feature(geometry=False))
    assert item.geometry is None and item.latitude is None and item.longitude is None
    assert item.properties["geometry_available"] is False


def test_duplicate_upsert_expiration_and_failure_preserve_cache(database_path):
    async def run():
        engine = build_engine(database_path); Base.metadata.create_all(engine); Session = sessionmaker(bind=engine, expire_on_commit=False)
        good = client({"type": "FeatureCollection", "features": [feature(), feature()]})
        with Session() as session:
            created, _, _ = await refresh_nws(session, NWSAlertsAdapter(client=good)); assert created == 1
        await good.aclose()
        expired = client({"type": "FeatureCollection", "features": [feature(expires=datetime.now(timezone.utc)-timedelta(minutes=1))]})
        with Session() as session:
            created, updated, _ = await refresh_nws(session, NWSAlertsAdapter(client=expired)); assert created == 0 and updated == 1
            records = list_observations(session); assert len(records) == 1 and records[0].freshness_state == FreshnessState.STALE
        await expired.aclose(); bad = client({"error": "down"}, 503)
        with Session() as session:
            with pytest.raises(httpx.HTTPStatusError): await refresh_nws(session, NWSAlertsAdapter(client=bad))
            record = session.scalar(select(EventObservation)); assert record is not None and record.cache_state == CacheState.AVAILABLE
            assert record.freshness_state == FreshnessState.OFFLINE_CACHE
            assert session.get(__import__('app.models', fromlist=['FeedHealth']).FeedHealth, 'nws-alerts').status == FeedHealthState.DEGRADED
        await bad.aclose()
    asyncio.run(run())


def test_disconnect_is_network_not_payload_invalid_and_retries(monkeypatch):
    attempts = 0
    async def no_wait(_delay): pass
    monkeypatch.setattr("app.adapters.nws_alerts.asyncio.sleep", no_wait)
    def handler(request):
        nonlocal attempts
        attempts += 1
        if attempts < 3: raise httpx.RemoteProtocolError("Server disconnected without sending a response.", request=request)
        return httpx.Response(200, json={"type":"FeatureCollection", "features":[]}, headers={"content-type":"application/geo+json"})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            assert list(await NWSAlertsAdapter(client=http).fetch()) == []
    asyncio.run(run())
    assert attempts == 3
    error = classify_source_error("nws-alerts", httpx.RemoteProtocolError("Server disconnected without sending a response."))
    assert error.category == SourceErrorCategory.NETWORK


def test_nws_5xx_retries_bounded_and_malformed_json_is_payload_invalid(monkeypatch):
    attempts = 0
    async def no_wait(_delay): pass
    monkeypatch.setattr("app.adapters.nws_alerts.asyncio.sleep", no_wait)
    def handler(request):
        nonlocal attempts
        attempts += 1
        return httpx.Response(503, request=request, json={"error":"down"}, headers={"content-type":"application/json"})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            with pytest.raises(httpx.HTTPStatusError): await NWSAlertsAdapter(client=http).fetch()
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(200, text="{", headers={"content-type":"application/json"}))) as http:
            with pytest.raises(ValueError) as caught: await NWSAlertsAdapter(client=http).fetch()
            assert classify_source_error("nws-alerts", caught.value).category == SourceErrorCategory.PAYLOAD_INVALID
    asyncio.run(run())
    assert attempts == 3
