from datetime import datetime, timezone

import asyncio
import json
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.database import Base, build_engine

from app.adapters.hydro_quebec_outages import HydroQuebecOutageAdapter
from app.models import CacheState, EventObservation, FeedHealth, FeedHealthState, FreshnessState
from app.services.hydro_quebec_outages import refresh_outages


NOW = datetime.now(timezone.utc).isoformat()


class FixedAdapter(HydroQuebecOutageAdapter):
    def __init__(self, rows): self.rows = rows
    async def fetch(self, **query): return self.rows


def row(identifier="p-1", affected=1200, served=6000):
    return {"id_panne":identifier, "municipalite":"Trois-Rivières", "clients_hors_service":affected,
            "clients_total":served, "date_debut":NOW, "date_maj":NOW}


def test_normalizes_distinct_impact_without_fabricating_geography():
    item=HydroQuebecOutageAdapter().normalize(row())
    assert item.properties["customers_affected"] == 1200
    assert item.properties["customers_served"] == 6000
    assert item.properties["percent_affected"] == 20
    assert item.latitude is None and item.longitude is None and item.geometry is None
    assert item.status == "ACTIVE" and item.verification_state.value == "SOURCE_REPORTED"


def test_rejects_invalid_counts_and_partial_coordinates():
    with pytest.raises(ValueError): HydroQuebecOutageAdapter().normalize(row(affected=7000, served=6000))
    bad=row(); bad["latitude"]=46.3
    with pytest.raises(ValueError): HydroQuebecOutageAdapter().normalize(bad)


def test_upsert_lifecycle_cache_and_independent_health(database_path):
    async def run():
        engine=build_engine(database_path); Base.metadata.create_all(engine); Session=sessionmaker(bind=engine,expire_on_commit=False)
        with Session() as session:
            created,updated,_=await refresh_outages(session,FixedAdapter([row()])); assert (created,updated)==(1,0)
            created,updated,_=await refresh_outages(session,FixedAdapter([row(affected=800)])); assert (created,updated)==(0,1)
            outage=session.scalar(select(EventObservation).where(EventObservation.source_record_id=="p-1")); assert outage and json.loads(outage.properties)['customers_affected']==800
            session.add(FeedHealth(source_id="unrelated",status=FeedHealthState.HEALTHY)); session.commit()
            await refresh_outages(session,FixedAdapter([])); session.refresh(outage)
            assert outage.status=="RESTORED" and session.get(FeedHealth,"unrelated").status==FeedHealthState.HEALTHY
            with pytest.raises(RuntimeError): await refresh_outages(session,FixedAdapterFailure())
            session.refresh(outage); assert outage.cache_state==CacheState.AVAILABLE and outage.freshness_state==FreshnessState.OFFLINE_CACHE
    asyncio.run(run())

class FixedAdapterFailure(HydroQuebecOutageAdapter):
    async def fetch(self, **query): raise RuntimeError("source unavailable")


def test_fetch_uses_versioned_current_marker_flow_and_dataset_reference():
    requested = []
    def handler(request):
        requested.append(str(request.url))
        if request.url.path.endswith("/bisversion.json"):
            return __import__('httpx').Response(200, json={"version": "20260824_2200"})
        if request.url.path.endswith("/bismarkers20260824_2200.json"):
            return __import__('httpx').Response(200, json={"outages": [row()]})
        return __import__('httpx').Response(404)
    async def run():
        import httpx
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            adapter = HydroQuebecOutageAdapter(client=client)
            records = list(await adapter.fetch())
            assert len(records) == 1
            normalized = adapter.normalize(records[0])
            assert normalized.source_reference.endswith("/bismarkers20260824_2200.json")
    asyncio.run(run())
    assert [url.rsplit('/', 1)[-1] for url in requested] == ["bisversion.json", "bismarkers20260824_2200.json"]


@pytest.mark.parametrize("payload", [{}, {"version": "../private"}, {"version": True}, []])
def test_invalid_version_response_is_rejected_without_dataset_request(payload):
    requested = []
    def handler(request):
        requested.append(str(request.url)); return __import__('httpx').Response(200, json=payload)
    async def run():
        import httpx
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with pytest.raises(ValueError, match="invalid outage dataset version"):
                await HydroQuebecOutageAdapter(client=client).fetch()
    asyncio.run(run())
    assert len(requested) == 1 and requested[0].endswith("/bisversion.json")


def test_marker_404_degrades_only_power_and_preserves_healthy_usgs(database_path):
    import httpx
    def handler(request):
        if request.url.path.endswith("/bisversion.json"): return httpx.Response(200, json={"version": 42})
        return httpx.Response(404, request=request)
    async def run():
        engine=build_engine(database_path); Base.metadata.create_all(engine); Session=sessionmaker(bind=engine,expire_on_commit=False)
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with Session() as session:
                session.add(FeedHealth(source_id="usgs-earthquake", status=FeedHealthState.HEALTHY)); session.commit()
                with pytest.raises(httpx.HTTPStatusError): await refresh_outages(session, HydroQuebecOutageAdapter(client=client))
                assert session.get(FeedHealth, "hydro-quebec-outages").status == FeedHealthState.DEGRADED
                assert session.get(FeedHealth, "hydro-quebec-outages").last_error.startswith("Client error '404")
                assert session.get(FeedHealth, "usgs-earthquake").status == FeedHealthState.HEALTHY
    asyncio.run(run())


def test_monitor_aggregate_counts_each_source_health_independently(database_path):
    from app.api.monitor import monitor_status
    engine=build_engine(database_path); Base.metadata.create_all(engine); Session=sessionmaker(bind=engine,expire_on_commit=False)
    with Session() as session:
        session.add_all([
            FeedHealth(source_id="usgs-earthquake", status=FeedHealthState.HEALTHY),
            FeedHealth(source_id="nws-alerts", status=FeedHealthState.HEALTHY),
            FeedHealth(source_id="nasa-firms", status=FeedHealthState.HEALTHY),
            FeedHealth(source_id="hydro-quebec-outages", status=FeedHealthState.DEGRADED, last_error="marker 404"),
            FeedHealth(source_id="drivebc-open511", status=FeedHealthState.HEALTHY),
        ]); session.commit()
        status = monitor_status(session=session)
        assert (status.configured_sources, status.healthy, status.degraded, status.offline) == (5, 4, 1, 0)
        assert status.system_state.value == "DEGRADED"
