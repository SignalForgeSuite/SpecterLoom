from datetime import datetime, timezone
import asyncio
import json

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.adapters.drivebc_open511 import DriveBCOpen511Adapter
from app.database import Base, build_engine
from app.models import CacheState, EventObservation, FeedHealth, FeedHealthState, FreshnessState
from app.services.drivebc_transport import refresh_transport

NOW = datetime.now(timezone.utc).isoformat()

def event(identifier="drivebc.ca/1", geography=None, event_type="INCIDENT", subtypes=None):
    return {"id":identifier, "url":f"https://www.drivebc.ca/mobile/pub/events/id/{identifier.rsplit('/',1)[-1]}.html",
            "headline":"Highway 1 incident", "description":"Lane blocked", "status":"ACTIVE", "severity":"MAJOR",
            "event_type":event_type, "event_subtypes":subtypes or [], "created":NOW, "updated":NOW,
            "geography":geography, "roads":[{"name":"Highway 1", "direction":"E", "from":"A", "to":"B"}],
            "schedule":{"intervals":[[NOW, None]]}}

class FixedAdapter(DriveBCOpen511Adapter):
    def __init__(self, rows): self.rows=rows
    async def fetch(self, **query): return self.rows

class FailedAdapter(DriveBCOpen511Adapter):
    async def fetch(self, **query): raise RuntimeError("DriveBC unavailable")

def test_normalizes_point_and_preserves_provenance():
    item=DriveBCOpen511Adapter().normalize(event(geography={"type":"Point","coordinates":[-123.1,49.2]}))
    assert (item.longitude,item.latitude)==(-123.1,49.2)
    assert item.geometry == {"type":"Point","coordinates":[-123.1,49.2]}
    assert item.event_type=="TRAFFIC_INCIDENT" and item.properties["road_name"]=="Highway 1"
    assert item.properties["adapter"]=="DriveBCOpen511Adapter" and item.evidence_hash

def test_polyline_validates_and_text_only_is_not_geocoded():
    line=DriveBCOpen511Adapter().normalize(event("line", {"type":"LineString","coordinates":[[-123.1,49.2],[-123.0,49.3]]}, "CONSTRUCTION"))
    assert line.geometry["type"]=="LineString" and line.latitude is None and line.longitude is None
    text=DriveBCOpen511Adapter().normalize(event("text"))
    assert text.geometry is None and text.latitude is None and text.longitude is None
    with pytest.raises(ValueError): DriveBCOpen511Adapter().normalize(event("bad", {"type":"Point","coordinates":[200,49]}))

def test_closure_semantics_dedupe_lifecycle_cache_and_health_independence(database_path):
    async def run():
        adapter=DriveBCOpen511Adapter(); closed=adapter.normalize(event("same", {"type":"Point","coordinates":[-123,49]}, subtypes=["CLOSURE"])); assert closed.event_type=="ROAD_CLOSURE"
        assert len(adapter.deduplicate([closed,closed]))==1
        engine=build_engine(database_path); Base.metadata.create_all(engine); Session=sessionmaker(bind=engine,expire_on_commit=False)
        with Session() as session:
            session.add(FeedHealth(source_id="usgs-earthquake",status=FeedHealthState.HEALTHY)); session.commit()
            assert (await refresh_transport(session,FixedAdapter([event("same")])))[0:2]==(1,0)
            assert (await refresh_transport(session,FixedAdapter([event("same")])))[0:2]==(0,1)
            record=session.scalar(select(EventObservation).where(EventObservation.source_record_id=="same")); assert record.status=="UPDATED"
            await refresh_transport(session,FixedAdapter([])); session.refresh(record); assert record.status=="CLEARED"
            with pytest.raises(RuntimeError): await refresh_transport(session,FailedAdapter())
            session.refresh(record); assert record.cache_state==CacheState.AVAILABLE and record.freshness_state==FreshnessState.OFFLINE_CACHE
            assert session.get(FeedHealth,"drivebc-open511").status==FeedHealthState.DEGRADED
            assert session.get(FeedHealth,"usgs-earthquake").status==FeedHealthState.HEALTHY
    asyncio.run(run())

def test_fetch_accepts_only_open511_events_envelope():
    import httpx
    def handler(request):
        assert request.url.params["status"]=="ACTIVE"
        return httpx.Response(200,json={"events":[event()]})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            rows=list(await DriveBCOpen511Adapter(client).fetch()); assert len(rows)==1
    asyncio.run(run())

def test_upstream_500_retries_are_bounded(monkeypatch):
    import httpx
    attempts=0
    async def no_wait(_delay): pass
    monkeypatch.setattr("app.adapters.drivebc_open511.asyncio.sleep", no_wait)
    def handler(request):
        nonlocal attempts
        attempts += 1
        return httpx.Response(500,request=request,json={"error":"provider failure"})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with pytest.raises(httpx.HTTPStatusError): await DriveBCOpen511Adapter(client).fetch()
    asyncio.run(run())
    assert attempts==3
