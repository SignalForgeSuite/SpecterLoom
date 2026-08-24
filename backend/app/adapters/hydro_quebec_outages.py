"""Hydro-Québec's documented public current-interruptions JSON adapter."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable
from urllib.parse import urlparse

import httpx

from .base import SourceAdapter, SourceMetadata
from ..domain import EventObservationInput, FeedHealthSnapshot
from ..models import FeedHealthState, FreshnessState, VerificationState

HYDRO_QUEBEC_BASE_URL = "https://pannes.hydroquebec.com/pannes/donnees/v3_0"
HYDRO_QUEBEC_VERSION_URL = f"{HYDRO_QUEBEC_BASE_URL}/bisversion.json"
HYDRO_QUEBEC_OUTAGES_URL = HYDRO_QUEBEC_VERSION_URL
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
MAX_RECORDS = 10000


def _text(value: Any, maximum: int = 512) -> str | None:
    if not isinstance(value, (str, int)): return None
    result = str(value).strip()
    return result[:maximum] or None


def _integer(value: Any, name: str) -> int | None:
    if value in (None, "", "N/D", "ND", "-"): return None
    if isinstance(value, bool): raise ValueError(f"{name} must be a customer count")
    try: result = int(str(value).replace(" ", "").replace(",", ""))
    except (TypeError, ValueError) as exc: raise ValueError(f"{name} must be a customer count") from exc
    if result < 0 or result > 20_000_000: raise ValueError(f"{name} is outside the accepted range")
    return result


def _time(value: Any) -> datetime | None:
    if value in (None, ""): return None
    if isinstance(value, (int, float)):
        seconds = value / 1000 if value > 10_000_000_000 else value
        return datetime.fromtimestamp(seconds, timezone.utc)
    if not isinstance(value, str): return None
    candidate = value.strip().replace("Z", "+00:00")
    try: parsed = datetime.fromisoformat(candidate)
    except ValueError: return None
    return parsed.replace(tzinfo=parsed.tzinfo or timezone.utc).astimezone(timezone.utc)


def _first(record: dict[str, Any], *names: str) -> Any:
    folded = {str(key).casefold(): value for key, value in record.items()}
    return next((folded[name.casefold()] for name in names if name.casefold() in folded), None)


def _records(value: Any) -> Iterable[dict[str, Any]]:
    """Yield only leaf objects that carry an outage/customer count; containers are ignored."""
    if isinstance(value, list):
        for item in value: yield from _records(item)
    elif isinstance(value, dict):
        affected = _first(value, "clients_hors_service", "clientsInterrompus", "nbClientsInterrompus", "customers_affected", "nb_clients")
        if affected is not None: yield value
        else:
            for child in value.values(): yield from _records(child)


class HydroQuebecOutageAdapter(SourceAdapter):
    metadata = SourceMetadata(
        id="hydro-quebec-outages", name="Hydro-Québec — interruptions de service",
        source_type="POWER_OUTAGE", version="Open data v3.0 JSON",
        license="Hydro-Québec open-data terms apply; consult the source terms before redistribution or commercial reuse.",
        attribution="Source: Hydro-Québec, Interruptions de service (open data)",
        geography="QUÉBEC · HYDRO-QUÉBEC SERVICE TERRITORY", requires_credentials=False,
        supports_history=False, supports_live=True, supports_offline_cache=True,
        poll_interval=timedelta(minutes=15), rate_limit="No numeric limit published; SpecterLoom polls no faster than every 15 minutes.")

    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self._client = client
        self._current_dataset_url: str | None = None

    @staticmethod
    def _version(payload: Any) -> str:
        if isinstance(payload, (str, int)) and not isinstance(payload, bool): version = str(payload).strip()
        elif isinstance(payload, dict):
            value = _first(payload, "version", "bisversion")
            version = str(value).strip() if isinstance(value, (str, int)) and not isinstance(value, bool) else ""
        else: version = ""
        if not version or len(version) > 80 or not all(character.isalnum() or character in "_-" for character in version):
            raise ValueError("Hydro-Québec returned an invalid outage dataset version")
        return version

    @staticmethod
    async def _get_json(client: httpx.AsyncClient, url: str) -> Any:
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.hostname != "pannes.hydroquebec.com": raise RuntimeError("Outage endpoint safety policy rejected the URL")
        async with client.stream("GET", url, headers={"Accept":"application/json"}) as response:
            if response.is_redirect: raise RuntimeError("Hydro-Québec returned an unexpected redirect")
            response.raise_for_status(); body = bytearray()
            async for chunk in response.aiter_bytes():
                body.extend(chunk)
                if len(body) > MAX_RESPONSE_BYTES: raise ValueError("Hydro-Québec response exceeded the size limit")
        try: return json.loads(body)
        except json.JSONDecodeError as exc: raise ValueError("Hydro-Québec returned invalid JSON") from exc

    async def fetch(self, **query: Any) -> Iterable[Any]:
        if query: raise ValueError("Hydro-Québec current-interruptions scope cannot be changed")
        owns = self._client is None
        client = self._client or httpx.AsyncClient(timeout=httpx.Timeout(30, connect=5), follow_redirects=False, headers={"User-Agent":"SpecterLoom/0.4 infrastructure-impact monitor"})
        try:
            version = self._version(await self._get_json(client, HYDRO_QUEBEC_VERSION_URL))
            dataset_url = f"{HYDRO_QUEBEC_BASE_URL}/bismarkers{version}.json"
            payload = await self._get_json(client, dataset_url)
            if not isinstance(payload, (dict, list)): raise ValueError("Hydro-Québec outage dataset must be an object or array")
            self._current_dataset_url = dataset_url
            return list(_records(payload))[:MAX_RECORDS]
        finally:
            if owns: await client.aclose()

    async def health_check(self) -> FeedHealthSnapshot:
        now = datetime.now(timezone.utc)
        try: await self.fetch(); return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.HEALTHY, last_attempt_at=now, last_success_at=now)
        except Exception as exc: return FeedHealthSnapshot(source_id=self.metadata.id, status=FeedHealthState.DEGRADED, last_attempt_at=now, last_failure_at=now, consecutive_failures=1, last_error=str(exc)[:500])

    def normalize(self, record: Any) -> EventObservationInput:
        if not isinstance(record, dict): raise ValueError("Hydro-Québec outage record must be an object")
        affected = _integer(_first(record, "clients_hors_service", "clientsInterrompus", "nbClientsInterrompus", "customers_affected", "nb_clients"), "customers affected")
        served = _integer(_first(record, "clients_total", "clientsDesservis", "customers_served"), "customers served")
        if affected is None: raise ValueError("Hydro-Québec record has no affected-customer count")
        if served is not None and affected > served: raise ValueError("customers affected cannot exceed customers served")
        area = _text(_first(record, "municipalite", "municipality", "nom", "name", "secteur", "region")) or "Affected area not supplied"
        provider = "Hydro-Québec"
        started = _time(_first(record, "date_debut", "dateDebut", "started_at"))
        updated = _time(_first(record, "date_maj", "dateMiseAJour", "updated_at", "date"))
        restoration = _time(_first(record, "date_retour", "dateRetablissement", "estimated_restoration_at"))
        observed = updated or started or datetime.now(timezone.utc); retrieved = datetime.now(timezone.utc)
        explicit_id = _text(_first(record, "id", "id_panne", "idInterruption", "numero"), 255)
        canonical = explicit_id or "|".join([provider, area, started.isoformat() if started else "UNKNOWN_START"])
        record_id = explicit_id or hashlib.sha256(canonical.encode()).hexdigest()
        latitude = _first(record, "latitude", "lat"); longitude = _first(record, "longitude", "lon", "lng")
        geometry = None; lat = lon = None
        if latitude not in (None, "") or longitude not in (None, ""):
            if latitude in (None, "") or longitude in (None, ""): raise ValueError("Outage coordinates must be supplied together")
            lat, lon = float(latitude), float(longitude)
            if not -90 <= lat <= 90 or not -180 <= lon <= 180: raise ValueError("Outage coordinates are invalid")
            geometry = {"type":"Point", "coordinates":[lon, lat]}
        percent = round(affected / served * 100, 4) if served else None
        retained = {"provider":provider, "affected_area":area, "customers_affected":affected, "customers_served":served, "percent_affected":percent, "started_at":started.isoformat() if started else None, "updated_at":updated.isoformat() if updated else None, "estimated_restoration_at":restoration.isoformat() if restoration else None, "coverage_scope":self.metadata.geography, "source_status":"CURRENT INTERRUPTION", "cause":None, "customer_unit":"customers", "adapter":"HydroQuebecOutageAdapter", "normalizer":"EventObservation"}
        evidence = json.dumps(record, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        source_url = getattr(self, "_current_dataset_url", None) or HYDRO_QUEBEC_VERSION_URL
        result = EventObservationInput(event_type="POWER_OUTAGE", entity_type="LOCATION" if geometry else None, label=f"Power service interruption · {area}", latitude=lat, longitude=lon, geometry=geometry, observed_at=observed, source_updated_at=updated, retrieved_at=retrieved, first_observed=retrieved, last_observed=retrieved, source_id=self.metadata.id, source_record_id=record_id, source_reference=source_url, verification_state=VerificationState.SOURCE_REPORTED, freshness_state=FreshnessState.UNKNOWN, status="ACTIVE", properties=retained, raw_evidence_ref=source_url, evidence_hash=hashlib.sha256(evidence.encode()).hexdigest(), tags=["POWER OUTAGE", "HYDRO-QUÉBEC", "SOURCE REPORTED"])
        result.freshness_state = self.get_freshness(result)
        return self.validate(result)

    def validate(self, observation: EventObservationInput) -> EventObservationInput:
        if observation.source_id != self.metadata.id or observation.event_type != "POWER_OUTAGE": raise ValueError("Observation does not belong to Hydro-Québec outages")
        return EventObservationInput.model_validate(observation)

    def deduplicate(self, observations: Iterable[EventObservationInput]) -> list[EventObservationInput]: return list({item.source_record_id:item for item in observations}.values())

    def get_freshness(self, observation: EventObservationInput) -> FreshnessState:
        age = datetime.now(timezone.utc) - observation.observed_at
        return FreshnessState.LIVE if age <= timedelta(minutes=30) else FreshnessState.RECENT if age <= timedelta(hours=6) else FreshnessState.STALE
