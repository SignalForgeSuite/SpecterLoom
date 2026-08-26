"""Process-local aircraft poll/cache governor; one in-flight request per region."""
from __future__ import annotations
import asyncio
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Protocol
import httpx
from ..adapters.aircraft import AdsbLolAdapter, AircraftFix, OpenSkyAdapter

class Provider(Protocol):
    provider: str
    async def fetch(self,bounds:tuple[float,float,float,float],client:httpx.AsyncClient)->list[AircraftFix]: ...

@dataclass
class Snapshot:
    tracks:list[AircraftFix]; active_provider:str|None; last_attempt:datetime; last_success:datetime|None
    latency_ms:int|None; error_category:str|None; cached:bool; fallback_active:bool

class AircraftBroker:
    def __init__(self, primary:Provider|None=None, fallback:Provider|None=None, ttl_seconds:float=15):
        self.primary=primary or OpenSkyAdapter(); self.fallback=fallback or AdsbLolAdapter(); self.ttl=ttl_seconds
        self._cache:dict[str,tuple[float,Snapshot]]={}; self._locks:dict[str,asyncio.Lock]={}
    @staticmethod
    def key(bounds:tuple[float,float,float,float])->str: return ":".join(str(round(value,1)) for value in bounds)
    async def get(self,bounds:tuple[float,float,float,float])->Snapshot:
        key=self.key(bounds); cached=self._cache.get(key); now=time.monotonic()
        if cached and now-cached[0] < self.ttl: return Snapshot(**{**cached[1].__dict__,"cached":True})
        lock=self._locks.setdefault(key,asyncio.Lock())
        async with lock:
            cached=self._cache.get(key); now=time.monotonic()
            if cached and now-cached[0] < self.ttl: return Snapshot(**{**cached[1].__dict__,"cached":True})
            attempt=datetime.now(timezone.utc); started=time.monotonic(); errors=[]
            async with httpx.AsyncClient(timeout=httpx.Timeout(12,connect=4),headers={"User-Agent":"SpecterLoom/0.6 public-aircraft-monitor"}) as client:
                for provider,is_fallback in ((self.primary,False),(self.fallback,True)):
                    try:
                        tracks=await provider.fetch(bounds,client); snapshot=Snapshot(tracks,provider.provider,attempt,datetime.now(timezone.utc),round((time.monotonic()-started)*1000),None,False,is_fallback); self._cache[key]=(time.monotonic(),snapshot); return snapshot
                    except Exception as exc: errors.append(f"{provider.provider}:{self.error_category(exc)}")
            if cached: return Snapshot(**{**cached[1].__dict__,"last_attempt":attempt,"error_category":";".join(errors),"cached":True})
            return Snapshot([],None,attempt,None,round((time.monotonic()-started)*1000),";".join(errors),False,False)

    @staticmethod
    def error_category(exc: Exception) -> str:
        """Return stable operator-safe failure classes without leaking provider bodies."""
        if isinstance(exc, httpx.TimeoutException): return "TIMEOUT"
        if isinstance(exc, httpx.HTTPStatusError):
            status = exc.response.status_code
            if status == 429: return "RATE_LIMIT"
            if 500 <= status < 600: return "UPSTREAM_5XX"
            return f"UPSTREAM_{status}"
        if isinstance(exc, (ValueError, TypeError)): return "MALFORMED_PAYLOAD"
        if isinstance(exc, httpx.RequestError): return "NETWORK"
        return "INTERNAL"

broker=AircraftBroker()
