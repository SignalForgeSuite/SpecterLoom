"""Camera Atlas v0.1: public source metadata, never private camera access."""
from __future__ import annotations

from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, Query
from ..api.auth import current_user
from ..models import User

router = APIRouter(prefix="/camera-atlas", tags=["camera-atlas"], dependencies=[Depends(current_user)])
TXDOT = "https://maps.txdot.gov/createags/rest/services/Hosted/CCTV_Point/FeatureServer/3"
OVERPASS = "https://overpass-api.de/api/interpreter"
# Bounded Fort Worth / Hurst / Dallas demonstration extent.
BBOX = (32.40, -98.15, 33.30, -96.40)


@router.get("/locations")
async def list_camera_locations(
    traffic: bool = Query(True),
    alpr: bool = Query(True),
    _user: User = Depends(current_user),
) -> dict:
    checked_at = datetime.now(timezone.utc).isoformat()
    points: list[dict] = []
    sources: list[dict] = []
    async with httpx.AsyncClient(timeout=httpx.Timeout(14, connect=5), follow_redirects=False) as client:
        if traffic:
            try:
                response = await client.get(TXDOT + "/query", params={
                    "where": "1=1", "geometry": "-98.15,32.40,-96.40,33.30",
                    "geometryType": "esriGeometryEnvelope", "spatialRel": "esriSpatialRelIntersects",
                    "inSR": "4326", "outSR": "4326", "outFields": "objectid,highway,name,latitude,longitude",
                    "returnGeometry": "true", "resultRecordCount": 300, "f": "geojson",
                })
                response.raise_for_status()
                payload = response.json()
                if not isinstance(payload.get("features"), list):
                    raise ValueError("Provider returned no feature array")
                for feature in payload["features"][:300]:
                    p = feature.get("properties") or {}
                    coords = (feature.get("geometry") or {}).get("coordinates") or []
                    if len(coords) < 2: continue
                    lon, lat = coords[:2]
                    if not (BBOX[0] <= lat <= BBOX[2] and BBOX[1] <= lon <= BBOX[3]): continue
                    points.append({
                        "id": "txdot:" + str(p.get("objectid") or len(points)),
                        "type": "traffic", "name": str(p.get("name") or p.get("highway") or "TxDOT camera")[:120],
                        "lat": lat, "lon": lon, "source": "Texas Department of Transportation",
                        "source_url": TXDOT, "viewer_url": "https://www.txdot.gov/discover/live-traffic-cameras.html",
                        "access": "OFFICIAL_VIEWER", "manufacturer": None,
                        "confidence": "PROVIDER_REPORTED", "retrieved_at": checked_at,
                    })
                sources.append({"type": "traffic", "status": "AVAILABLE", "count": sum(x["type"] == "traffic" for x in points)})
            except (httpx.HTTPError, ValueError, TypeError, KeyError):
                sources.append({"type": "traffic", "status": "UNAVAILABLE", "count": 0})
        if alpr:
            # Public OSM node metadata only. Never infer private feeds, plate records, or manufacturer.
            query = '[out:json][timeout:16];(node["man_made"="surveillance"]["surveillance:type"~"^(ALPR|ANPR)$",i](32.40,-98.15,33.30,-96.40);node["man_made"="surveillance"]["camera:type"~"ALPR",i](32.40,-98.15,33.30,-96.40););out body 250;'
            try:
                response = await client.post(OVERPASS, data={"data": query}, timeout=19)
                response.raise_for_status()
                payload = response.json()
                if not isinstance(payload.get("elements"), list):
                    raise ValueError("Invalid OSM response")
                for entry in payload["elements"][:250]:
                    if entry.get("type") != "node": continue
                    lat, lon = entry.get("lat"), entry.get("lon")
                    if not isinstance(lat, (int,float)) or not isinstance(lon, (int,float)): continue
                    tags = entry.get("tags") or {}
                    maker = str(tags.get("manufacturer") or "").strip()
                    points.append({
                        "id": "osm:" + str(entry.get("id")),
                        "type": "alpr", "name": str(tags.get("name") or "Community-mapped ALPR")[:120],
                        "lat": lat, "lon": lon, "source": "OpenStreetMap contributors",
                        "source_url": "https://www.openstreetmap.org/node/" + str(entry["id"]),
                        "viewer_url": None, "access": "LOCATION_ONLY",
                        "manufacturer": maker[:80] if maker else None,
                        "confidence": "COMMUNITY_REPORTED", "retrieved_at": checked_at,
                    })
                sources.append({"type": "alpr", "status": "AVAILABLE", "count": sum(x["type"] == "alpr" for x in points)})
            except (httpx.HTTPError, ValueError, TypeError, KeyError):
                sources.append({"type": "alpr", "status": "UNAVAILABLE", "count": 0})
    sources.append({"type": "weather", "status": "CATALOG_ONLY", "count": 0, "viewer_url": "https://weathercams.faa.gov/"})
    return {"locations": points, "sources": sources, "retrieved_at": checked_at,
            "coverage": "North Texas pilot, bounded geographic extent. Coverage is incomplete.",
            "disclaimer": "Traffic pins are camera locations, not embeddable video URLs. OSM ALPR locations are unverified community reports and have no playable feed."}
