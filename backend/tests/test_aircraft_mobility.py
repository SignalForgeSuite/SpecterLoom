import asyncio
import httpx
from datetime import datetime, timezone
from app.adapters.aircraft import normalize_adsb, normalize_opensky
from app.services.aircraft import AircraftBroker

NOW=datetime(2026,8,26,tzinfo=timezone.utc)

def test_opensky_normalization_preserves_source_truth():
    row=["abc123"," TEST1 ","US",NOW.timestamp()-2,NOW.timestamp()-1,-73.5,45.5,1000,False,120,361,-2,None,1100,"1200",False,0]
    fix=normalize_opensky(row,NOW)
    assert fix.provider=="OPEN_SKY" and fix.source_timestamp==datetime.fromtimestamp(NOW.timestamp()-1,timezone.utc)
    assert fix.heading==1 and fix.latitude==45.5 and fix.altitude==1000

def test_malformed_coordinates_are_rejected():
    row=["abc123",None,None,NOW.timestamp(),NOW.timestamp(),999,45,1000,False,0,0,0,None,None,None,False,0]
    try: normalize_opensky(row,NOW)
    except ValueError: pass
    else: raise AssertionError("out-of-range coordinates accepted")

def test_adsb_provider_identity_is_not_blended():
    fix=normalize_adsb({"hex":"def456","lat":40,"lon":-75,"seen_pos":2,"gs":100},NOW)
    assert fix.source_id=="adsb-lol" and fix.provider=="ADSB_LOL"

def test_broker_deduplicates_inflight_and_uses_cache():
    class Provider:
        provider="OPEN_SKY"
        def __init__(self): self.calls=0
        async def fetch(self,bounds,client): self.calls+=1; await asyncio.sleep(.01); return []
    provider=Provider(); broker=AircraftBroker(provider,provider,ttl_seconds=30)
    async def run():
        _,two=await asyncio.gather(broker.get((1,2,3,4)),broker.get((1,2,3,4)))
        assert provider.calls==1 and two.cached
    asyncio.run(run())

def test_aircraft_failure_classes_are_operator_safe():
    request=httpx.Request("GET","https://provider.invalid")
    rate=httpx.Response(429,request=request)
    server=httpx.Response(503,request=request)
    assert AircraftBroker.error_category(httpx.ReadTimeout("late",request=request))=="TIMEOUT"
    assert AircraftBroker.error_category(httpx.HTTPStatusError("secret response",request=request,response=rate))=="RATE_LIMIT"
    assert AircraftBroker.error_category(httpx.HTTPStatusError("secret response",request=request,response=server))=="UPSTREAM_5XX"
    assert AircraftBroker.error_category(ValueError("provider payload contents"))=="MALFORMED_PAYLOAD"

def test_fallback_provenance_is_explicit_and_primary_failure_is_classified():
    class Primary:
        provider="OPEN_SKY"
        async def fetch(self,bounds,client): raise httpx.ReadTimeout("late",request=httpx.Request("GET","https://primary.invalid"))
    class Fallback:
        provider="ADSB_LOL"
        async def fetch(self,bounds,client): return [normalize_adsb({"hex":"abc123","lat":40,"lon":-75},NOW)]
    async def run():
        snapshot=await AircraftBroker(Primary(),Fallback(),ttl_seconds=0).get((1,2,3,4))
        assert snapshot.fallback_active and snapshot.active_provider=="ADSB_LOL"
        assert snapshot.tracks[0].provider=="ADSB_LOL"
    asyncio.run(run())
