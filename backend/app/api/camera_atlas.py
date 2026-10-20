"""Camera Atlas v0.1: public source metadata, never private camera access."""
from __future__ import annotations

from datetime import datetime, timezone
import base64
import re
from io import BytesIO
from PIL import Image, UnidentifiedImageError

import httpx
from fastapi import APIRouter, Depends, Query, HTTPException
from fastapi.responses import Response
from ..api.auth import current_user
from ..models import User

router = APIRouter(prefix="/camera-atlas", tags=["camera-atlas"], dependencies=[Depends(current_user)])
TXDOT = "https://maps.txdot.gov/createags/rest/services/Hosted/CCTV_Point/FeatureServer/3"
OVERPASS = "https://overpass-api.de/api/interpreter"
TXDOT_ITS = "https://its.txdot.gov/its/DistrictIts"
DISTRICTS = ("FTW", "DAL")
ICD_ID = re.compile(r"^[a-zA-Z0-9_.-]{1,110}$")
# Bounded Fort Worth / Hurst / Dallas demonstration extent.
BBOX = (32.40, -98.15, 33.30, -96.40)


def _object(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Invalid provider response")
    return payload


def _district_rows(payload: object):
    groups = _object(payload).get("roadwayCctvStatuses")
    if not isinstance(groups, dict):
        raise ValueError("Invalid district catalog")
    for rows in groups.values():
        if not isinstance(rows, list):
            continue
        for row in rows:
            if isinstance(row, dict):
                yield row


def _pilot_coordinates(lat: object, lon: object) -> bool:
    return (type(lat) in (int, float) and type(lon) in (int, float)
            and BBOX[0] <= lat <= BBOX[2] and BBOX[1] <= lon <= BBOX[3])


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
            # Public TxDOT ITS district catalogs provide camera IDs required for
            # official snapshots. No anonymous proxying of arbitrary URLs or IPs.
            online_count = 0
            failed_districts: list[str] = []
            for district in DISTRICTS:
                try:
                    catalog = await client.get(
                        TXDOT_ITS + "/GetCctvStatusListByDistrict",
                        params={"districtCode": district}, timeout=11,
                    )
                    catalog.raise_for_status()
                    seen: set[str] = set()
                    for row in _district_rows(catalog.json()):
                        if not isinstance(row, dict) or row.get("statusDescription") != "Device Online":
                            continue
                        icd = str(row.get("icd_Id") or "").strip()
                        lat, lon = row.get("latitude"), row.get("longitude")
                        if not ICD_ID.fullmatch(icd) or icd in seen:
                            continue
                        if not _pilot_coordinates(lat, lon):
                            continue
                        seen.add(icd)
                        points.append({
                            "id": "its:" + district + ":" + icd,
                            "type": "traffic",
                            "name": str(row.get("name") or icd)[:120],
                            "lat": lat, "lon": lon,
                            "source": "TxDOT ITS · " + district,
                            "source_url": "https://its.txdot.gov/",
                            "viewer_url": "https://www.txdot.gov/discover/live-traffic-cameras.html",
                            "access": "PUBLIC_SNAPSHOT", "manufacturer": None,
                            "confidence": "PROVIDER_REPORTED",
                            "retrieved_at": checked_at,
                            "snapshot_district": district,
                            "snapshot_icd_id": icd,
                        })
                        online_count += 1
                except (httpx.HTTPError, ValueError, TypeError, AttributeError):
                    failed_districts.append(district)
            if online_count:
                sources.append({"type": "traffic", "status": "PARTIAL" if failed_districts else "AVAILABLE_SNAPSHOT_LINKS", "count": online_count, "failed_districts": failed_districts})
            else:
                # Geographic location records are still useful if ITS is unreachable.
                try:
                    response = await client.get(TXDOT + "/query", params={
                        "where": "1=1", "geometry": "-98.15,32.40,-96.40,33.30",
                        "geometryType": "esriGeometryEnvelope", "spatialRel": "esriSpatialRelIntersects",
                        "inSR": "4326", "outSR": "4326", "outFields": "objectid,highway,name,latitude,longitude",
                        "returnGeometry": "true", "resultRecordCount": 300, "f": "geojson",
                    })
                    response.raise_for_status()
                    payload = _object(response.json())
                    if not isinstance(payload.get("features"), list):
                        raise ValueError("Provider returned no feature array")
                    for feature in payload["features"][:300]:
                        if not isinstance(feature, dict): continue
                        p = feature.get("properties")
                        geometry = feature.get("geometry")
                        if not isinstance(p, dict) or not isinstance(geometry, dict): continue
                        coords = geometry.get("coordinates")
                        if not isinstance(coords, list) or len(coords) < 2: continue
                        lon, lat = coords[:2]
                        if not _pilot_coordinates(lat, lon): continue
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
                payload = _object(response.json())
                if not isinstance(payload.get("elements"), list):
                    raise ValueError("Invalid OSM response")
                for entry in payload["elements"][:250]:
                    if not isinstance(entry, dict) or entry.get("type") != "node": continue
                    lat, lon = entry.get("lat"), entry.get("lon")
                    if not _pilot_coordinates(lat, lon): continue
                    if type(entry.get("id")) is not int or entry["id"] <= 0: continue
                    tags = entry.get("tags") or {}
                    if not isinstance(tags, dict): continue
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
                count = sum(x["type"] == "alpr" for x in points)
                partial = bool(payload.get("remark"))
                sources.append({"type": "alpr", "status": ("PARTIAL" if count else "UNAVAILABLE") if partial else "AVAILABLE", "count": count})
            except (httpx.HTTPError, ValueError, TypeError, KeyError):
                sources.append({"type": "alpr", "status": "UNAVAILABLE", "count": 0})
    sources.append({"type": "weather", "status": "CATALOG_ONLY", "count": 0, "viewer_url": "https://weathercams.faa.gov/"})
    return {"locations": points, "sources": sources, "retrieved_at": checked_at,
            "coverage": "North Texas pilot, bounded geographic extent. Coverage is incomplete.",
            "disclaimer": "Traffic pins are camera locations, not embeddable video URLs. OSM ALPR locations are unverified community reports and have no playable feed."}


@router.get("/snapshot/{district}/{icd_id}")
async def official_snapshot(
    district: str, icd_id: str,
    _user: User = Depends(current_user),
) -> Response:
    """Bounded official TxDOT still, never an arbitrary camera/IP fetch."""
    if district not in DISTRICTS or not ICD_ID.fullmatch(icd_id):
        raise HTTPException(status_code=404, detail="Unknown camera identifier")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(12, connect=4), follow_redirects=False) as client:
            # Verify the ID belongs to an online official district camera.
            catalog = await client.get(TXDOT_ITS + "/GetCctvStatusListByDistrict", params={"districtCode": district})
            catalog.raise_for_status()
            valid = any(
                isinstance(row, dict) and row.get("statusDescription") == "Device Online"
                and str(row.get("icd_Id") or "").strip() == icd_id
                for row in _district_rows(catalog.json())
            )
            if not valid:
                raise HTTPException(status_code=404, detail="Official online camera not found")
            result = await client.get(TXDOT_ITS + "/GetCctvSnapshotByIcdId",
                params={"icdId": icd_id, "districtCode": district})
            result.raise_for_status()
            payload = result.json()
            encoded = payload.get("snippet") if isinstance(payload, dict) else None
            if not isinstance(encoded, str) or len(encoded) > 6_000_000:
                raise ValueError("No valid camera image")
            frame = base64.b64decode(encoded, validate=True)
            if len(frame) > 4_500_000 or not frame.startswith(bytes.fromhex("ffd8")):
                raise ValueError("Invalid JPEG frame")
            with Image.open(BytesIO(frame)) as image:
                if image.format != "JPEG" or image.width * image.height > 20_000_000:
                    raise ValueError("Invalid JPEG frame")
                image.verify()
            return Response(content=frame, media_type="image/jpeg",
                headers={"Cache-Control": "private, max-age=45",
                         "X-Content-Type-Options": "nosniff"})
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError, UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(status_code=503, detail="TxDOT snapshot temporarily unavailable") from exc
