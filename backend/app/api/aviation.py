"""FAA NAS airport operational events. Source-linked, fail-explicit, no causality inference.

Official keyless FAA snapshot. This is airport-level disruption data, NOT
individual flight status, and absence of a record never proves normal operations.
"""
from __future__ import annotations

import asyncio
import re
import time
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Query

from ..api.auth import current_user

FAA_URL = "https://nasstatus.faa.gov/api/airport-events"
router = APIRouter(prefix="/aviation", tags=["aviation"], dependencies=[Depends(current_user)])
_CACHE: dict[str, Any] = {}
_LOCK = asyncio.Lock()
CACHE_SECONDS = 120
TYPES = {
    "groundStop": "GROUND_STOP",
    "groundDelay": "GROUND_DELAY",
    "airportClosure": "AIRPORT_CLOSURE",
    "arrivalDepartureDelay": "ARRIVAL_DEPARTURE_DELAY",
    "freeForm": "FAA_ADVISORY",
    "deicing": "DEICING",
}


def normalize_events(payload: Any) -> list[dict[str, Any]]:
    if not isinstance(payload, list):
        raise ValueError("FAA airport events payload is not an array")
    events: list[dict[str, Any]] = []
    for airport in payload:
        if not isinstance(airport, dict):
            continue
        code = str(airport.get("airportId") or "").upper().strip()
        if not re.fullmatch(r"[A-Z0-9]{3,4}", code):
            continue
        for field, event_type in TYPES.items():
            raw = airport.get(field)
            if not raw:
                continue
            items = raw if isinstance(raw, list) else [raw]
            for detail in items:
                if not isinstance(detail, dict):
                    continue
                # Retain only documented-ish, non-sensitive public metadata.
                reason = str(detail.get("reason") or detail.get("simpleText") or detail.get("message") or "")[:800]
                events.append({
                    "airport": code,
                    "event_type": event_type,
                    "event_id": str(detail.get("id") or "")[:128] or None,
                    "reason": reason,
                    "start_time": detail.get("startTime"),
                    "end_time": detail.get("endTime"),
                    "updated_at": detail.get("updatedAt"),
                    "source_url": FAA_URL,
                })
    return events


async def fetch_snapshot() -> dict[str, Any]:
    now = time.monotonic()
    if _CACHE.get("value") is not None and now < _CACHE.get("expires", 0):
        return _CACHE["value"]
    async with _LOCK:
        if _CACHE.get("value") is not None and time.monotonic() < _CACHE.get("expires", 0):
            return _CACHE["value"]
        checked_at = datetime.now(timezone.utc).isoformat()
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=4.0), follow_redirects=False) as client:
                response = await client.get(FAA_URL, headers={"Accept": "application/json", "User-Agent": "SpecterLoom/0.1 FAA-status-reader"})
                response.raise_for_status()
                events = normalize_events(response.json())
            result = {
                "status": "OK", "checked_at": checked_at, "events": events,
                "source_url": FAA_URL, "provider": "FAA NAS Status",
                "disclaimer": "FAA airport-level operational notices only. Not individual flight status, a comprehensive flight listing, or proof of a cyberattack. No notice does not imply normal operation.",
            }
            _CACHE["value"] = result
            _CACHE["expires"] = time.monotonic() + CACHE_SECONDS
            return result
        except (httpx.HTTPError, ValueError, TypeError):
            previous = _CACHE.get("value")
            return {
                "status": "STALE" if previous else "UNAVAILABLE",
                "checked_at": checked_at,
                "events": previous["events"] if previous else [],
                "last_success_at": previous["checked_at"] if previous else None,
                "source_url": FAA_URL, "provider": "FAA NAS Status",
                "disclaimer": "FAA source could not be refreshed. Cached notices may be outdated. Verify directly with FAA and the airline.",
            }


@router.get("/faa-events")
async def faa_airport_events(
    airports: str = Query("DFW,DAL,AUS", max_length=100),
) -> dict[str, Any]:
    requested = [p.strip().upper() for p in airports.split(",") if p.strip()]
    if len(requested) > 12 or any(not re.fullmatch(r"[A-Z0-9]{3,4}", p) for p in requested):
        from fastapi import HTTPException
        raise HTTPException(status_code=422, detail="Provide at most 12 valid airport codes")
    snapshot = await fetch_snapshot()
    return {
        **snapshot, "airports": requested,
        "events": [event for event in snapshot["events"] if not requested or event["airport"] in requested],
        "all_airport_event_count": len(snapshot["events"]),
    }
