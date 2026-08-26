"""Public aircraft telemetry adapters with explicit provider identity."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx
from pydantic import BaseModel, ConfigDict, Field, model_validator

OPEN_SKY_URL = "https://opensky-network.org/api/states/all"
ADSB_LOL_URL = "https://api.adsb.lol/v2/lat/{lat}/lon/{lon}/dist/{radius_nm}"


class AircraftFix(BaseModel):
    model_config = ConfigDict(extra="forbid")
    entity_type: str = "AIRCRAFT"
    source_id: str
    source_record_id: str
    external_id: str
    callsign: str | None = None
    icao24: str
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    altitude: float | None = None
    heading: float | None = Field(default=None, ge=0, lt=360)
    ground_speed: float | None = Field(default=None, ge=0)
    vertical_rate: float | None = None
    squawk: str | None = None
    on_ground: bool | None = None
    source_timestamp: datetime
    received_at: datetime
    freshness_state: str
    verification_state: str = "SOURCE_REPORTED"
    source_name: str
    source_url: str
    provider: str

    @model_validator(mode="after")
    def timestamps_are_aware(self):
        if self.source_timestamp.tzinfo is None or self.received_at.tzinfo is None:
            raise ValueError("aircraft timestamps must include timezone")
        return self


def _number(value: Any) -> float | None:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _timestamp(value: Any, fallback: datetime) -> datetime:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return datetime.fromtimestamp(float(value), timezone.utc)
    return fallback


def normalize_opensky(row: Any, received_at: datetime) -> AircraftFix:
    if not isinstance(row, list) or len(row) < 17: raise ValueError("OpenSky state vector is malformed")
    icao = str(row[0]).strip().lower() if row[0] is not None else ""
    if not icao: raise ValueError("OpenSky state vector has no ICAO24")
    longitude, latitude = _number(row[5]), _number(row[6])
    if longitude is None or latitude is None: raise ValueError("OpenSky state vector has no position")
    source_time = _timestamp(row[4] if row[4] is not None else row[3], received_at)
    age = max(0, (received_at - source_time).total_seconds())
    heading = _number(row[10])
    return AircraftFix(source_id="opensky", source_record_id=f"opensky:{icao}:{int(source_time.timestamp())}", external_id=icao,
        callsign=str(row[1]).strip() or None if row[1] is not None else None, icao24=icao, latitude=latitude, longitude=longitude,
        altitude=_number(row[7]) if row[7] is not None else _number(row[13]), heading=heading % 360 if heading is not None else None,
        ground_speed=_number(row[9]), vertical_rate=_number(row[11]), squawk=str(row[14]).strip() or None if row[14] is not None else None,
        on_ground=row[8] if isinstance(row[8], bool) else None, source_timestamp=source_time, received_at=received_at,
        freshness_state="LIVE" if age <= 30 else "RECENT" if age <= 120 else "STALE", source_name="OpenSky Network",
        source_url=OPEN_SKY_URL, provider="OPEN_SKY")


def normalize_adsb(record: Any, received_at: datetime) -> AircraftFix:
    if not isinstance(record, dict): raise ValueError("adsb.lol aircraft record is malformed")
    icao = str(record.get("hex") or "").strip().lower()
    if not icao: raise ValueError("adsb.lol record has no ICAO identifier")
    latitude, longitude = _number(record.get("lat")), _number(record.get("lon"))
    if latitude is None or longitude is None: raise ValueError("adsb.lol record has no position")
    age = _number(record.get("seen_pos")) or _number(record.get("seen")) or 0
    source_time = datetime.fromtimestamp(received_at.timestamp() - max(0, age), timezone.utc)
    heading = _number(record.get("track")); speed_knots = _number(record.get("gs")); altitude = _number(record.get("alt_geom")) or _number(record.get("alt_baro"))
    return AircraftFix(source_id="adsb-lol", source_record_id=f"adsb-lol:{icao}:{int(source_time.timestamp())}", external_id=icao,
        callsign=str(record.get("flight") or "").strip() or None, icao24=icao, latitude=latitude, longitude=longitude,
        altitude=altitude * .3048 if altitude is not None else None, heading=heading % 360 if heading is not None else None,
        ground_speed=speed_knots * .514444 if speed_knots is not None else None,
        vertical_rate=(_number(record.get("geom_rate")) or _number(record.get("baro_rate"))) * .00508 if (_number(record.get("geom_rate")) or _number(record.get("baro_rate"))) is not None else None,
        squawk=str(record.get("squawk")).strip() if record.get("squawk") is not None else None,
        on_ground=str(record.get("alt_baro", "")).lower() == "ground", source_timestamp=source_time, received_at=received_at,
        freshness_state="LIVE" if age <= 30 else "RECENT" if age <= 120 else "STALE", source_name="adsb.lol",
        source_url="https://adsb.lol/", provider="ADSB_LOL")


class OpenSkyAdapter:
    provider = "OPEN_SKY"
    async def fetch(self, bounds: tuple[float, float, float, float], client: httpx.AsyncClient) -> list[AircraftFix]:
        lamin, lomin, lamax, lomax = bounds; received = datetime.now(timezone.utc)
        response = await client.get(OPEN_SKY_URL, params={"lamin":lamin,"lomin":lomin,"lamax":lamax,"lomax":lomax})
        response.raise_for_status(); payload = response.json(); states = payload.get("states") if isinstance(payload, dict) else None
        if not isinstance(states, list): raise ValueError("OpenSky response has no states array")
        fixes=[]
        for row in states:
            try: fixes.append(normalize_opensky(row, received))
            except ValueError: continue
        return fixes


class AdsbLolAdapter:
    provider = "ADSB_LOL"
    async def fetch(self, bounds: tuple[float, float, float, float], client: httpx.AsyncClient) -> list[AircraftFix]:
        lamin,lomin,lamax,lomax=bounds; lat=(lamin+lamax)/2; lon=(lomin+lomax)/2
        radius=min(250, max(1, int(max(lamax-lamin, lomax-lomin) * 60)))
        response=await client.get(ADSB_LOL_URL.format(lat=lat,lon=lon,radius_nm=radius)); response.raise_for_status(); payload=response.json()
        rows=payload.get("ac") if isinstance(payload,dict) else None
        if not isinstance(rows,list): raise ValueError("adsb.lol response has no aircraft array")
        received=datetime.now(timezone.utc); fixes=[]
        for row in rows:
            try: fixes.append(normalize_adsb(row,received))
            except ValueError: continue
        return fixes
