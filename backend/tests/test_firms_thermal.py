import asyncio
from datetime import datetime, timezone
import httpx, pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from app.adapters.firms_thermal import FirmsThermalAdapter, MAX_RECORDS
from app.database import Base, build_engine
from app.models import CacheState, EventObservation, FeedHealth, FeedHealthState
from app.services.firms_thermal import refresh_firms

CSV = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,bright_ti5,frp,daynight\n34.1234,-118.1234,341.2,0.4,0.5,2026-08-24,0715,N,VIIRS,n,295.4,12.8,D\n"
def client(body=CSV, status=200):
    return httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(status,text=body,headers={"content-type":"text/csv"})))

def test_valid_record_normalizes_real_fields_and_truth_semantics():
    item=FirmsThermalAdapter(map_key="test").normalize(next(csv_row(CSV)))
    assert item.event_type=="THERMAL_DETECTION" and item.verification_state.value=="SOURCE_REPORTED"
    assert (item.latitude,item.longitude)==(34.1234,-118.1234)
    assert item.observed_at==datetime(2026,8,24,7,15,tzinfo=timezone.utc)
    assert item.properties["confidence"]=="n" and item.confidence is None
    assert item.properties["brightness"]==341.2 and item.properties["frp"]==12.8
    assert item.source_id=="nasa-firms" and len(item.source_record_id)==64 and len(item.evidence_hash)==64

def csv_row(text):
    import csv, io
    yield from csv.DictReader(io.StringIO(text))

def test_malformed_coordinates_rejected_and_credentials_truthful():
    row=next(csv_row(CSV)); row["latitude"]="91"
    with pytest.raises(ValueError,match="out of range"): FirmsThermalAdapter(map_key="x").normalize(row)
    with pytest.raises(RuntimeError,match="credentials required"): asyncio.run(FirmsThermalAdapter(map_key="").fetch())

def test_duplicate_refresh_upserts_and_failure_preserves_cache(database_path):
    async def run():
        engine=build_engine(database_path); Base.metadata.create_all(engine); Session=sessionmaker(bind=engine,expire_on_commit=False)
        good=client(CSV+CSV.split("\n",1)[1])
        with Session() as session:
            created,updated,health=await refresh_firms(session,FirmsThermalAdapter(client=good,map_key="x")); assert created==1 and updated==0 and health.status==FeedHealthState.HEALTHY
        await good.aclose(); again=client()
        with Session() as session:
            created,updated,_=await refresh_firms(session,FirmsThermalAdapter(client=again,map_key="x")); assert created==0 and updated==1
        await again.aclose(); bad=client("down",503)
        with Session() as session:
            with pytest.raises(httpx.HTTPStatusError): await refresh_firms(session,FirmsThermalAdapter(client=bad,map_key="x"))
            record=session.scalar(select(EventObservation)); assert record.cache_state==CacheState.AVAILABLE
            assert session.get(FeedHealth,"nasa-firms").status==FeedHealthState.DEGRADED
        await bad.aclose()
    asyncio.run(run())
