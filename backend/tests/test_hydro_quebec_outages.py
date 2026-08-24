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
