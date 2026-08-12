"""Operator-driven OpenStreetMap Nominatim geocoding with durable provenance."""

from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from dataclasses import dataclass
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
_UNIT = re.compile(r"(?:\s*,?\s*)(?:#|suite\s+|ste\.?\s+|unit\s+)([\w-]+)\b", re.IGNORECASE)
_STATE_ZIP = re.compile(r"^(?P<state>[A-Za-z]{2}|[A-Za-z][A-Za-z .'-]+?)(?:\s*,?\s+)(?P<postalcode>\d{5}(?:-\d{4})?)$")
_STREET_EQUIVALENTS = {"hwy": "highway", "st": "street", "rd": "road", "ave": "avenue", "blvd": "boulevard", "dr": "drive", "ln": "lane", "ct": "court", "pkwy": "parkway"}


class GeocodeAdapterError(Exception):
    """Expected geocoding failure safe to expose through the API."""


class GeocodeValidationError(GeocodeAdapterError): pass
class GeocodeTimeoutError(GeocodeAdapterError): pass
class GeocodeRateLimitError(GeocodeAdapterError): pass
class GeocodeUnavailableError(GeocodeAdapterError): pass
class GeocodeResponseError(GeocodeAdapterError): pass
class GeocodeNotFoundError(GeocodeAdapterError): pass
class GeocodeAmbiguousError(GeocodeAdapterError): pass


@dataclass(frozen=True)
class AddressQuery:
    original: str
    normalized: str
    without_unit: str
    components: dict[str, str]
    unit_removed: bool


@dataclass(frozen=True)
class SearchAttempt:
    method: str
    params: dict[str, str]
    normalized_query: str
    structured_components: dict[str, str]


def normalize_text(value: str) -> str:
    return _SPACE.sub(" ", value.strip())


def normalize_address(value: str) -> str:
    """Normalize separators and whitespace without changing address meaning."""
    return re.sub(r"\s*,\s*", ", ", normalize_text(value)).strip(" ,")


def parse_us_address(value: str) -> AddressQuery:
    normalized = normalize_address(value)
    without_unit = normalize_address(_UNIT.sub("", normalized))
    parts = [part.strip() for part in without_unit.split(",") if part.strip()]
    components: dict[str, str] = {}
    if parts and match_key(parts[-1]) in {"us", "usa", "united states", "united states of america"}:
        parts.pop()
    if len(parts) >= 3:
        tail = _STATE_ZIP.fullmatch(parts[-1])
        if tail:
            state, postalcode = tail.group("state"), tail.group("postalcode")
        elif len(parts) >= 4 and re.fullmatch(r"\d{5}(?:-\d{4})?", parts[-1]):
            state, postalcode = parts[-2], parts[-1]
        else:
            state = postalcode = ""
        if state and postalcode:
            components = {"street": parts[0], "city": parts[1], "state": state, "postalcode": postalcode}
    return AddressQuery(value, normalized, without_unit, components, without_unit != normalized)


def match_key(value: str) -> str:
    return _SPACE.sub(" ", _PUNCTUATION.sub(" ", value.casefold())).strip()


def street_match_key(value: str) -> str:
    return " ".join(_STREET_EQUIVALENTS.get(token, token) for token in match_key(value).split())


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
        query, address_context = self._query(session, investigation.id, target, known_value)
        address_query = parse_us_address(query if target.entity_type == models.EntityType.ADDRESS else address_context or "")
        attempts = self._attempts(target.entity_type, query, address_query)
        results: list[dict[str, Any]] = []
        used_attempt: SearchAttempt | None = None
        status_code = 200
        retrieved_at = ""
        for attempt in attempts:
            results, status_code, retrieved_at = self._request(attempt.params)
            if results:
                used_attempt = attempt
                break
        if used_attempt is None:
            raise GeocodeNotFoundError(
                f"GEOCODE_NO_MATCH: No public Nominatim match found for {target.value} after {len(attempts)} safe search attempt(s)"
            )
        ranked = self._rank(known_value, results, address_query, target.entity_type)
        candidates = [self._candidate(item) for item in ranked[:5]]
        selected = self._select(known_value, ranked, address_query, target.entity_type)
        if selected is None:
            raise GeocodeAmbiguousError(
                "GEOCODE_AMBIGUOUS: Public results were conflicting or insufficiently related; "
                "no location was persisted"
            )

        location_value, latitude, longitude = normalize_coordinates(selected.get("lat"), selected.get("lon"))
        address = selected.get("address") if isinstance(selected.get("address"), dict) else {}
        context = {
            "original_query": {"queried_value": target.value, "entity_type": target.entity_type.value},
            "normalized_query": used_attempt.normalized_query,
            "structured_components_used": used_attempt.structured_components,
            "fallback_method_used": used_attempt.method,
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
        if evidence not in location.evidence:
            location.evidence.append(evidence)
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
        investigation.updated_at = models.utc_now()
        session.commit()
        return {"status": "RESOLVED", "message": None, "candidates": candidates, "entities": self._unique(discovered), "relationships": self._unique(relationships), "evidence": [evidence]}

    @staticmethod
    def _query(session: Session, investigation_id: int, target: models.Entity, known_value: str) -> tuple[str, str | None]:
        if target.entity_type != models.EntityType.BUSINESS:
            return known_value, None
        relationship = session.scalar(select(models.Relationship).where(
            models.Relationship.investigation_id == investigation_id,
            models.Relationship.source_entity_id == target.id,
            models.Relationship.relationship_type == "LOCATED_AT",
        ).order_by(models.Relationship.id))
        if relationship is None:
            return known_value, None
        # Re-running this transform must not feed its own prior discovery back
        # into the query and produce a second provenance record.
        if relationship.evidence and all(item.transform_name == "GeocodeAdapter" for item in relationship.evidence):
            return known_value, None
        address = session.get(models.Entity, relationship.target_entity_id)
        if address is None or address.entity_type != models.EntityType.ADDRESS:
            return known_value, None
        context = normalize_address(address.value)
        return known_value, context

    @staticmethod
    def _attempts(kind: models.EntityType, query: str, address: AddressQuery) -> list[SearchAttempt]:
        common = {"format": "jsonv2", "addressdetails": "1", "namedetails": "1", "limit": "5", "countrycodes": "us"}
        if kind != models.EntityType.ADDRESS:
            normalized = normalize_address(query)
            attempts = [SearchAttempt("business_or_place_free_form", {**common, "q": normalized, "extratags": "1"}, normalized, {})]
            if kind == models.EntityType.BUSINESS and address.normalized:
                contextual = f"{normalized}, {address.normalized}"
                attempts.append(SearchAttempt("business_with_known_address", {**common, "q": contextual, "extratags": "1"}, contextual, {}))
            return attempts
        attempts: list[SearchAttempt] = []
        if address.components:
            # Structured and free-form search are deliberately separate, per Nominatim's API contract.
            params = {**common, **address.components}
            attempts.append(SearchAttempt("structured", params, address.normalized, address.components))
        attempts.append(SearchAttempt("normalized_free_form", {**common, "q": address.normalized}, address.normalized, {}))
        if address.unit_removed:
            stripped = parse_us_address(address.without_unit)
            if stripped.components:
                params = {**common, **stripped.components}
                attempts.append(SearchAttempt("unit_stripped_structured", params, stripped.without_unit, stripped.components))
            attempts.append(SearchAttempt("unit_stripped_free_form", {**common, "q": stripped.without_unit}, stripped.without_unit, {}))
        return attempts

    def _request(self, params: dict[str, str]) -> tuple[list[dict[str, Any]], int, str]:
        with self._request_lock:
            delay = self.min_interval - (time.monotonic() - self.__class__._last_request)
            if delay > 0: time.sleep(delay)
            try:
                response = self.client.get(NOMINATIM_ENDPOINT, params=params)
                self.__class__._last_request = time.monotonic()
            except httpx.TimeoutException as exc:
                raise GeocodeTimeoutError("GEOCODE_SOURCE_UNAVAILABLE: Nominatim request timed out") from exc
            except httpx.HTTPError as exc:
                raise GeocodeUnavailableError("GEOCODE_SOURCE_UNAVAILABLE: Nominatim is unavailable") from exc
        if response.status_code == 429: raise GeocodeRateLimitError("GEOCODE_SOURCE_UNAVAILABLE: Nominatim rate limited the request")
        if response.status_code != 200: raise GeocodeUnavailableError(f"GEOCODE_SOURCE_UNAVAILABLE: Nominatim returned HTTP {response.status_code}")
        try: payload = response.json()
        except ValueError as exc: raise GeocodeResponseError("Nominatim returned malformed JSON") from exc
        if not isinstance(payload, list) or any(not isinstance(item, dict) for item in payload):
            raise GeocodeResponseError("Nominatim response must be a result array")
        return payload, response.status_code, datetime.now(timezone.utc).isoformat()

    @staticmethod
    def _names(result: dict[str, Any]) -> list[str]:
        values = [result.get("name"), result.get("display_name")]
        namedetails = result.get("namedetails")
        if isinstance(namedetails, dict): values.extend(namedetails.values())
        return [item for item in values if isinstance(item, str) and item.strip()]

    @staticmethod
    def _component(result: dict[str, Any], *keys: str) -> str:
        address = result.get("address") if isinstance(result.get("address"), dict) else {}
        for key in keys:
            value = address.get(key)
            if isinstance(value, (str, int)) and str(value).strip():
                return match_key(str(value))
        return ""

    def _address_score(self, query: AddressQuery, result: dict[str, Any]) -> int:
        if not query.components:
            return self._score(query.without_unit or query.normalized, result)
        expected = query.components
        actual = {
            "street": self._component(result, "road", "pedestrian", "residential"),
            "city": self._component(result, "city", "town", "village", "municipality"),
            "state": self._component(result, "ISO3166-2-lvl4", "state"),
            "postalcode": self._component(result, "postcode"),
        }
        house = self._component(result, "house_number")
        street_key = street_match_key(expected["street"])
        street_house = street_key.split()[0] if street_key.split() and street_key.split()[0].isdigit() else ""
        street_name = " ".join(street_key.split()[1:]) if street_house else street_key
        if street_house and house != street_house:
            return 0
        actual_street = street_match_key(actual["street"])
        if not actual_street or not (street_name == actual_street or street_name in actual_street or actual_street in street_name):
            return 0
        score = 4
        for field in ("city", "postalcode"):
            wanted = match_key(expected[field])
            if actual[field] and actual[field] != wanted:
                return 0
            if actual[field] == wanted:
                score += 2
        wanted_state = match_key(expected["state"])
        state_tokens = set(actual["state"].split())
        if actual["state"] and wanted_state not in state_tokens and not actual["state"].endswith(" " + wanted_state):
            # A full state name cannot safely be equated to an abbreviation without an explicit ISO code.
            if len(wanted_state) != 2:
                return 0
        elif actual["state"]:
            score += 1
        return score

    def _score(self, query: str, result: dict[str, Any]) -> int:
        key = match_key(query)
        names = [match_key(item) for item in self._names(result)]
        if key in names: return 3
        display = match_key(str(result.get("display_name", "")))
        if key == display: return 3
        if key and any(key in name or name in key for name in names): return 2
        query_tokens, display_tokens = set(key.split()), set(display.split())
        return 1 if query_tokens and query_tokens <= display_tokens else 0

    def _candidate_score(self, query: str, result: dict[str, Any], address: AddressQuery, kind: models.EntityType) -> int:
        address_score = self._address_score(address, result) if address.normalized else 0
        if kind == models.EntityType.ADDRESS:
            return address_score
        name_score = self._score(query.split(",", 1)[0], result)
        if kind == models.EntityType.BUSINESS and address.normalized:
            return name_score + address_score if name_score >= 2 and address_score >= 4 else 0
        return name_score

    def _rank(self, query: str, results: list[dict[str, Any]], address: AddressQuery, kind: models.EntityType) -> list[dict[str, Any]]:
        return sorted(results, key=lambda item: (-self._candidate_score(query, item, address, kind), -float(item.get("importance", 0) or 0), str(item.get("osm_type", "")), int(item.get("osm_id", 0) or 0)))

    def _select(self, query: str, ranked: list[dict[str, Any]], address: AddressQuery, kind: models.EntityType) -> dict[str, Any] | None:
        if not ranked: return None
        top = self._candidate_score(query, ranked[0], address, kind)
        minimum = 4 if kind == models.EntityType.ADDRESS else 2
        if top < minimum: return None
        if len(ranked) > 1 and self._candidate_score(query, ranked[1], address, kind) == top: return None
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
