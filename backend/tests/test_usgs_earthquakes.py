import asyncio
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from app.adapters.usgs_earthquake import USGSEarthquakeAdapter
from app.database import Base, build_engine
from app.models import EventObservation, FeedHealth, FeedHealthState
from app.services.usgs_earthquakes import refresh_usgs


def feature(updated=1_700_000_100_000, optional=True):
    properties = {"time": 1_700_000_000_000, "updated": updated, "title": "M 4.2 - Test Region", "place": "Test Region", "mag": 4.2, "url": "https://earthquake.usgs.gov/earthquakes/eventpage/test1", "status": "reviewed", "type": "earthquake"}
    if optional: properties.update({"alert": None, "felt": None, "sig": 271, "tsunami": 0})
    return {"type": "Feature", "id": "test1", "properties": properties, "geometry": {"type": "Point", "coordinates": [-122.5, 37.25, 8.4]}}


def client_for(payload, status=200):
    return httpx.AsyncClient(transport=httpx.MockTransport(lambda _request: httpx.Response(status, json=payload, headers={"content-type": "application/geo+json"})))


def test_adapter_fetch_normalizes_coordinates_optional_fields_and_provenance():
    async def scenario():
        client = client_for({"type": "FeatureCollection", "features": [feature(optional=False)]}); adapter = USGSEarthquakeAdapter(client=client)
        records = await adapter.fetch(); observation = adapter.normalize(list(records)[0]); await client.aclose()
        assert observation.longitude == -122.5 and observation.latitude == 37.25
        assert observation.properties["depth_km"] == 8.4 and observation.properties["felt"] is None
        assert observation.source_record_id == "test1" and observation.retrieved_at.tzinfo is not None
        assert len(observation.evidence_hash or "") == 64
    asyncio.run(scenario())


def test_invalid_geojson_is_rejected():
    async def scenario():
        client = client_for({"type": "not-a-feed", "features": []})
        with pytest.raises(ValueError, match="FeatureCollection"): await USGSEarthquakeAdapter(client=client).fetch()
        await client.aclose()
    asyncio.run(scenario())
    with pytest.raises(ValueError, match="geometry"): USGSEarthquakeAdapter().normalize({"type": "Feature", "id": "bad", "properties": {}})


def test_refresh_deduplicates_updates_and_preserves_first_observed(database_path):
    async def scenario():
        engine = build_engine(database_path); Base.metadata.create_all(engine); Session = sessionmaker(bind=engine, expire_on_commit=False)
        first_client = client_for({"type": "FeatureCollection", "features": [feature(), feature()]})
        with Session() as session:
            created, _, health = await refresh_usgs(session, USGSEarthquakeAdapter(client=first_client)); record = session.scalar(select(EventObservation)); first_observed = record.first_observed
            assert created == 1 and health.status == FeedHealthState.HEALTHY
        await first_client.aclose(); second = feature(updated=1_700_000_200_000); second["properties"]["mag"] = 4.8; second_client = client_for({"type": "FeatureCollection", "features": [second]})
        with Session() as session:
            created, updated, _ = await refresh_usgs(session, USGSEarthquakeAdapter(client=second_client)); records = list(session.scalars(select(EventObservation)))
            assert created == 0 and updated == 1 and len(records) == 1
            assert records[0].first_observed == first_observed and '\"magnitude\":4.8' in records[0].properties
        await second_client.aclose()
    asyncio.run(scenario())


def test_source_failure_updates_health_without_deleting_cache(database_path):
    async def scenario():
        engine = build_engine(database_path); Base.metadata.create_all(engine); Session = sessionmaker(bind=engine, expire_on_commit=False)
        good = client_for({"type": "FeatureCollection", "features": [feature()]})
        with Session() as session: await refresh_usgs(session, USGSEarthquakeAdapter(client=good))
        await good.aclose(); bad = client_for({"error": "unavailable"}, status=503)
        with Session() as session:
            with pytest.raises(httpx.HTTPStatusError): await refresh_usgs(session, USGSEarthquakeAdapter(client=bad))
            assert session.scalar(select(FeedHealth)).status == FeedHealthState.DEGRADED
            assert len(list(session.scalars(select(EventObservation)))) == 1
        await bad.aclose()
    asyncio.run(scenario())
