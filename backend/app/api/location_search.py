"""Operator-triggered place search with bounded, provenance-preserving results.

This endpoint intentionally has no autocomplete: upstream public Nominatim usage
is limited and is invoked only on explicit operator submit.
"""
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from ..api.auth import current_user
from ..models import User
from ..services.geocode_adapter import (
    GeocodeAdapter, GeocodeAdapterError, GeocodeNotFoundError, GeocodeRateLimitError,
    GeocodeTimeoutError,
)

router = APIRouter(prefix="/locations", tags=["locations"], dependencies=[Depends(current_user)])


@router.get("/search")
def search_locations(
    q: str = Query(min_length=3, max_length=180),
    _user: User = Depends(current_user),
) -> dict[str, Any]:
    # Do not log, persist or echo the query. Private addresses can be searched.
    adapter = GeocodeAdapter()
    try:
        results, _, retrieved_at = adapter._request({
            "q": q.strip(), "format": "json", "limit": "5", "addressdetails": "0",
        })
    except GeocodeRateLimitError as exc:
        raise HTTPException(status_code=429, detail="Geocoder rate limited. Try again shortly.") from exc
    except GeocodeTimeoutError as exc:
        raise HTTPException(status_code=504, detail="Geocoder timed out. Try again.") from exc
    except GeocodeAdapterError as exc:
        raise HTTPException(status_code=502, detail="Location search unavailable. Try again.") from exc
    if not results:
        raise HTTPException(status_code=404, detail="No matching locations. Try another description.")
    locations = []
    for item in results:
        try:
            lat = float(item["lat"])
            lon = float(item["lon"])
        except (ValueError, KeyError, TypeError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        box = item.get("boundingbox")
        bounds = None
        if isinstance(box, list) and len(box) == 4:
            try:
                south, north, west, east = (float(v) for v in box)
                if -90 <= south <= north <= 90 and -180 <= west <= east <= 180:
                    bounds = {"south": south, "north": north, "west": west, "east": east}
            except (TypeError, ValueError):
                pass
        locations.append({
            "name": str(item.get("display_name", ""))[:300],
            "latitude": lat, "longitude": lon,
            "bounds": bounds,
            "source": "OpenStreetMap Nominatim",
        })
    return {"locations": locations, "retrieved_at": retrieved_at, "source": "OpenStreetMap Nominatim"}
