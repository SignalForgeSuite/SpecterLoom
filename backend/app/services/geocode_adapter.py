"""Operator-driven OpenStreetMap Nominatim geocoding with durable provenance."""

from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from .dns_adapter import DNSAdapter

NOMINATIM_ENDPOINT = "https://nominatim.openstreetmap.org/search"
SUPPORTED_TYPES = {models.EntityType.BUSINESS, models.EntityType.ADDRESS, models.EntityType.PLACE}
_SPACE = re.compile(r"\s+")
_PUNCTUATION = re.compile(r"[^\w]+", re.UNICODE)


class GeocodeAdapterError(Exception):
    """Expected geocoding failure safe to expose through the API."""


class GeocodeValidationError(GeocodeAdapterError): pass
class GeocodeTimeoutError(GeocodeAdapterError): pass
class GeocodeRateLimitError(GeocodeAdapterError): pass
class GeocodeUnavailableError(GeocodeAdapterError): pass
class GeocodeResponseError(GeocodeAdapterError): pass
class GeocodeNotFoundError(GeocodeAdapterError): pass


def normalize_text(value: str) -> str:
    return _SPACE.sub(" ", value.strip())


def match_key(value: str) -> str:
    return _SPACE.sub(" ", _PUNCTUATION.sub(" ", value.casefold())).strip()


def normalize_coordinates(latitude: object, longitude: object) -> tuple[str, float, float]:
    try:
        lat, lon = Decimal(str(latitude)), Decimal(str(longitude))
    except (InvalidOperation, ValueError) as exc:
        raise GeocodeResponseError("Nominatim returned invalid coordinates") from exc
    if not lat.is_finite() or not lon.is_finite() or not Decimal("-90") <= lat <= Decimal("90") or not Decimal("-180") <= lon <= Decimal("180"):
        raise GeocodeResponseError("Nominatim returned coordinates outside valid bounds")
    quantum = Decimal("0.000001")
    lat_text = format(lat.quantize(quantum, rounding=ROUND_HALF_UP), "f")
    lon_text = format(lon.quantize(quantum, rounding=ROUND_HALF_UP), "f")
    return f"{lat_text},{lon_text}", float(lat_text), float(lon_text)


class GeocodeAdapter:
    transform_name = "GeocodeAdapter"
    source_name = "OpenStreetMap Nominatim"
    _request_lock = threading.Lock()
    _last_request = 0.0

    def __init__(self, client: httpx.Client | None = None, *, min_interval: float = 1.0) -> None:
        self.client = client or httpx.Client(
            timeout=httpx.Timeout(12.0, connect=5.0),
            headers={"User-Agent": "SpecterLoom/0.1 (operator-driven geospatial OSINT; contact: local-operator)"},
            follow_redirects=False,
        )
        self.min_interval = max(min_interval, 0.0)

    @staticmethod
    def validate(entity_type: models.EntityType, value: str) -> str:
        if entity_type not in SUPPORTED_TYPES:
            raise GeocodeValidationError("GEOCODE supports only BUSINESS, ADDRESS, and PLACE entities")
        query = normalize_text(value)
        if not query:
            raise GeocodeValidationError("Geocode query cannot be empty")
        return query

    def run(self, session: Session, investigation: models.Investigation, target: models.Entity) -> dict[str, Any]:
        known_value = self.validate(target.entity_type, target.value)
        query = self._query(session, investigation.id, target, known_value)
        results, status_code, retrieved_at = self._request(query)
        ranked = self._rank(known_value, results)
        candidates = [self._candidate(item) for item in ranked[:5]]
        selected = self._select(known_value, ranked)
        if selected is None:
            return {"status": "AMBIGUOUS", "message": "Multiple or weakly matched public candidates require operator review", "candidates": candidates, "entities": [target], "relationships": [], "evidence": []}

        location_value, latitude, longitude = normalize_coordinates(selected.get("lat"), selected.get("lon"))
        address = selected.get("address") if isinstance(selected.get("address"), dict) else {}
        context = {
            "original_query": {"queried_value": target.value, "entity_type": target.entity_type.value, "query_string": query},
            "retrieved_result": selected,
            "source_endpoint": NOMINATIM_ENDPOINT,
            "retrieval_timestamp": retrieved_at,
            "http_status": status_code,
            "osm_type": selected.get("osm_type"),
            "osm_id": selected.get("osm_id"),
        }
        evidence = self._evidence(session, investigation.id, context)
        location = self._entity(session, investigation.id, models.EntityType.LOCATION, location_value, {
            "latitude": latitude, "longitude": longitude, "label": selected.get("display_name") or location_value,
            "osm_type": selected.get("osm_type"), "osm_id": selected.get("osm_id"), "category": selected.get("class") or selected.get("category"),
            "type": selected.get("type"), "bounding_box": selected.get("boundingbox"),
        })
        discovered = [target, location]
        relationships: list[models.Relationship] = []
        address_value = self._address_value(address)
        address_entity = None
        if address_value:
            address_entity = self._entity(session, investigation.id, models.EntityType.ADDRESS, address_value, {"components": address})
            discovered.append(address_entity)

        if target.entity_type == models.EntityType.BUSINESS:
            relationships.append(self._relationship(session, investigation.id, target, location, "HAS_LOCATION"))
            if address_entity:
                relationships.append(self._relationship(session, investigation.id, target, address_entity, "LOCATED_AT"))
                relationships.append(self._relationship(session, investigation.id, address_entity, location, "GEOCODES_TO"))
        elif target.entity_type == models.EntityType.ADDRESS:
            relationships.append(self._relationship(session, investigation.id, target, location, "GEOCODES_TO"))
        else:
            relationships.append(self._relationship(session, investigation.id, target, location, "GEOCODES_TO"))
            if address_entity:
                relationships.append(self._relationship(session, investigation.id, target, address_entity, "HAS_ADDRESS"))
                relationships.append(self._relationship(session, investigation.id, address_entity, location, "GEOCODES_TO"))
        for relationship in relationships:
            if evidence not in relationship.evidence:
                relationship.evidence.append(evidence)
        session.commit()
        return {"status": "RESOLVED", "message": None, "candidates": candidates, "entities": self._unique(discovered), "relationships": self._unique(relationships), "evidence": [evidence]}

    @staticmethod
    def _query(session: Session, investigation_id: int, target: models.Entity, known_value: str) -> str:
        if target.entity_type != models.EntityType.BUSINESS:
            return known_value
        relationship = session.scalar(select(models.Relationship).where(
            models.Relationship.investigation_id == investigation_id,
            models.Relationship.source_entity_id == target.id,
            models.Relationship.relationship_type == "LOCATED_AT",
        ).order_by(models.Relationship.id))
        if relationship is None:
            return known_value
        # Re-running this transform must not feed its own prior discovery back
        # into the query and produce a second provenance record.
        if relationship.evidence and all(item.transform_name == "GeocodeAdapter" for item in relationship.evidence):
            return known_value
        address = session.get(models.Entity, relationship.target_entity_id)
        if address is None or address.entity_type != models.EntityType.ADDRESS:
            return known_value
        return f"{known_value}, {normalize_text(address.value)}"

    def _request(self, query: str) -> tuple[list[dict[str, Any]], int, str]:
        params = {"q": query, "format": "jsonv2", "addressdetails": "1", "namedetails": "1", "limit": "5"}
        with self._request_lock:
            delay = self.min_interval - (time.monotonic() - self.__class__._last_request)
            if delay > 0: time.sleep(delay)
            try:
                response = self.client.get(NOMINATIM_ENDPOINT, params=params)
                self.__class__._last_request = time.monotonic()
            except httpx.TimeoutException as exc:
                raise GeocodeTimeoutError("Nominatim request timed out") from exc
            except httpx.HTTPError as exc:
                raise GeocodeUnavailableError("Nominatim is unavailable") from exc
        if response.status_code == 429: raise GeocodeRateLimitError("Nominatim rate limited the request")
        if response.status_code != 200: raise GeocodeUnavailableError(f"Nominatim returned HTTP {response.status_code}")
        try: payload = response.json()
        except ValueError as exc: raise GeocodeResponseError("Nominatim returned malformed JSON") from exc
        if not isinstance(payload, list) or any(not isinstance(item, dict) for item in payload):
            raise GeocodeResponseError("Nominatim response must be a result array")
        if not payload: raise GeocodeNotFoundError(f"No public geocode result found for {query}")
        return payload, response.status_code, datetime.now(timezone.utc).isoformat()

    @staticmethod
    def _names(result: dict[str, Any]) -> list[str]:
        values = [result.get("name"), result.get("display_name")]
        namedetails = result.get("namedetails")
        if isinstance(namedetails, dict): values.extend(namedetails.values())
        return [item for item in values if isinstance(item, str) and item.strip()]

    def _score(self, query: str, result: dict[str, Any]) -> int:
        key = match_key(query)
        names = [match_key(item) for item in self._names(result)]
        if key in names: return 3
        display = match_key(str(result.get("display_name", "")))
        if key == display: return 3
        if key and any(key in name or name in key for name in names): return 2
        query_tokens, display_tokens = set(key.split()), set(display.split())
        return 1 if query_tokens and query_tokens <= display_tokens else 0

    def _rank(self, query: str, results: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return sorted(results, key=lambda item: (-self._score(query, item), -float(item.get("importance", 0) or 0), str(item.get("osm_type", "")), int(item.get("osm_id", 0) or 0)))

    def _select(self, query: str, ranked: list[dict[str, Any]]) -> dict[str, Any] | None:
        if not ranked or self._score(query, ranked[0]) < 2: return None
        if len(ranked) > 1 and self._score(query, ranked[1]) == self._score(query, ranked[0]): return None
        return ranked[0]

    @staticmethod
    def _candidate(item: dict[str, Any]) -> dict[str, Any]:
        return {"display_name": str(item.get("display_name", "Unnamed result")), "osm_type": item.get("osm_type") if isinstance(item.get("osm_type"), str) else None, "osm_id": item.get("osm_id") if isinstance(item.get("osm_id"), int) else None}

    @staticmethod
    def _address_value(address: dict[str, Any]) -> str | None:
        street_parts = [str(address[key]).strip() for key in ("house_number", "road") if isinstance(address.get(key), (str, int)) and str(address[key]).strip()]
        street = " ".join(street_parts) or None
        ordered = [street, address.get("city") or address.get("town") or address.get("village"), address.get("state"), address.get("postcode"), address.get("country")]
        values = [normalize_text(str(value)) for value in ordered if isinstance(value, (str, int)) and str(value).strip()]
        return ", ".join(values) if values else None

    def _evidence(self, session: Session, investigation_id: int, context: dict[str, Any]) -> models.Evidence:
        comparable = {key: value for key, value in context.items() if key != "retrieval_timestamp"}
        existing = session.scalars(select(models.Evidence).where(models.Evidence.investigation_id == investigation_id, models.Evidence.source_name == self.source_name, models.Evidence.transform_name == self.transform_name)).all()
        for item in existing:
            try:
                old = json.loads(item.raw_data)
                if {key: value for key, value in old.items() if key != "retrieval_timestamp"} == comparable: return item
            except (ValueError, TypeError): continue
        raw_data = json.dumps(context, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        item = models.Evidence(investigation_id=investigation_id, evidence_class=models.EvidenceClass.FACT, source_name=self.source_name, transform_name=self.transform_name, raw_data=raw_data, sha256=hashlib.sha256(raw_data.encode()).hexdigest())
        session.add(item); session.flush(); return item

    @staticmethod
    def _entity(session: Session, investigation_id: int, kind: models.EntityType, value: str, attributes: dict[str, Any]) -> models.Entity:
        normalized = normalize_coordinates(*value.split(","))[0] if kind == models.EntityType.LOCATION else normalize_text(value).casefold()
        item = session.scalar(select(models.Entity).where(models.Entity.investigation_id == investigation_id, models.Entity.entity_type == kind, models.Entity.normalized_value == normalized))
        serialized = json.dumps(attributes, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        if item:
            if not item.attributes: item.attributes = serialized
            return item
        item = models.Entity(investigation_id=investigation_id, entity_type=kind, value=value, normalized_value=normalized, attributes=serialized)
        session.add(item); session.flush(); return item

    @staticmethod
    def _relationship(session: Session, investigation_id: int, source: models.Entity, target: models.Entity, kind: str) -> models.Relationship:
        return DNSAdapter._find_or_create_relationship(session, investigation_id, source, target, kind)

    @staticmethod
    def _unique(items: list[Any]) -> list[Any]:
        return list({item.id: item for item in items}.values())
