"""Standards-based RDAP discovery and evidence persistence."""

from __future__ import annotations

import hashlib
import ipaddress
import json
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote, urlparse

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from .dns_adapter import DNSAdapter, normalize_domain

BOOTSTRAPS = {
    "DOMAIN": "https://data.iana.org/rdap/dns.json",
    "IPv4": "https://data.iana.org/rdap/ipv4.json",
    "IPv6": "https://data.iana.org/rdap/ipv6.json",
}


class RDAPAdapterError(Exception):
    """A safe, expected RDAP transform failure."""


class RDAPValidationError(RDAPAdapterError):
    pass


class RDAPBootstrapError(RDAPAdapterError):
    pass


class RDAPServiceNotFoundError(RDAPAdapterError):
    pass


class RDAPTimeoutError(RDAPAdapterError):
    pass


class RDAPNotFoundError(RDAPAdapterError):
    pass


class RDAPRateLimitError(RDAPAdapterError):
    pass


class RDAPResponseError(RDAPAdapterError):
    pass


class RDAPAdapter:
    transform_name = "RDAPAdapter"
    source_name = "RDAP"
    _bootstrap_cache: dict[str, dict[str, Any]] = {}

    def __init__(self, client: httpx.Client | None = None) -> None:
        self.client = client or httpx.Client(
            timeout=httpx.Timeout(10.0, connect=5.0, read=10.0, write=5.0, pool=5.0),
            headers={"User-Agent": "SpecterLoom/0.1 RDAP intelligence transform"},
            follow_redirects=False,
        )

    @staticmethod
    def validate(entity_type: models.EntityType, value: str) -> tuple[str, str]:
        if entity_type == models.EntityType.DOMAIN:
            try:
                return "DOMAIN", normalize_domain(value)
            except ValueError as exc:
                raise RDAPValidationError(str(exc)) from exc
        if entity_type == models.EntityType.IP:
            try:
                address = ipaddress.ip_address(value)
            except ValueError as exc:
                raise RDAPValidationError("Entity value is not a valid IP address") from exc
            return f"IPv{address.version}", str(address)
        raise RDAPValidationError("RDAP supports only DOMAIN and IP entities")

    def resolve_service(self, query_type: str, value: str) -> str:
        registry = self._bootstrap(query_type)
        matches: list[tuple[int, str]] = []
        for service in registry.get("services", []):
            if not isinstance(service, list) or len(service) != 2:
                continue
            keys, urls = service
            if not isinstance(keys, list) or not isinstance(urls, list):
                continue
            for key in keys:
                try:
                    matched = (
                        query_type == "DOMAIN" and value.rsplit(".", 1)[-1] == str(key).lower().lstrip(".")
                    ) or (
                        query_type != "DOMAIN"
                        and ipaddress.ip_address(value) in ipaddress.ip_network(str(key), strict=False)
                    )
                    specificity = len(str(key)) if query_type == "DOMAIN" else ipaddress.ip_network(str(key), strict=False).prefixlen
                except ValueError:
                    continue
                if matched:
                    for url in urls:
                        if self._safe_base(url):
                            matches.append((specificity, url.rstrip("/") + "/"))
        if not matches:
            raise RDAPServiceNotFoundError(f"No authoritative RDAP service found for {value}")
        return sorted(matches, key=lambda item: (-item[0], item[1]))[0][1]

    def _bootstrap(self, query_type: str) -> dict[str, Any]:
        if query_type in self._bootstrap_cache:
            return self._bootstrap_cache[query_type]
        try:
            response = self.client.get(BOOTSTRAPS[query_type])
            response.raise_for_status()
            data = response.json()
        except (httpx.HTTPError, ValueError, TypeError) as exc:
            raise RDAPBootstrapError(f"IANA {query_type} RDAP bootstrap is unavailable") from exc
        if not isinstance(data, dict) or not isinstance(data.get("services"), list):
            raise RDAPBootstrapError(f"IANA {query_type} RDAP bootstrap is malformed")
        self._bootstrap_cache[query_type] = data
        return data

    @staticmethod
    def _safe_base(value: object) -> bool:
        if not isinstance(value, str):
            return False
        parsed = urlparse(value)
        return parsed.scheme == "https" and bool(parsed.hostname) and not parsed.username and not parsed.password and not parsed.query and not parsed.fragment

    def run(self, session: Session, investigation: models.Investigation, target: models.Entity):
        query_type, value = self.validate(target.entity_type, target.value)
        base = self.resolve_service(query_type, value)
        object_path = "domain" if query_type == "DOMAIN" else "ip"
        url = f"{base}{object_path}/{quote(value, safe=':')}"
        try:
            response = self.client.get(url)
        except httpx.TimeoutException as exc:
            raise RDAPTimeoutError(f"RDAP request timed out for {value}") from exc
        except httpx.HTTPError as exc:
            raise RDAPResponseError("Authoritative RDAP request failed") from exc
        if response.status_code == 404:
            raise RDAPNotFoundError(f"No RDAP record found for {value}")
        if response.status_code == 429:
            raise RDAPRateLimitError("Authoritative RDAP service rate limited the request")
        if response.status_code != 200:
            raise RDAPResponseError(f"Authoritative RDAP service returned HTTP {response.status_code}")
        try:
            raw = response.json()
        except ValueError as exc:
            raise RDAPResponseError("Authoritative RDAP response was not valid JSON") from exc
        if not isinstance(raw, dict):
            raise RDAPResponseError("Authoritative RDAP response must be a JSON object")

        context = {
            "queried_value": value,
            "query_type": query_type,
            "authoritative_rdap_base": base,
            "http_retrieved_at": datetime.now(timezone.utc).isoformat(),
            "http_status": response.status_code,
            "rdap_object_class": raw.get("objectClassName"),
            "raw_response": raw,
        }
        evidence = self._evidence(session, investigation.id, context)
        entities = [target]
        relationships: list[models.Relationship] = []
        if query_type == "DOMAIN":
            self._domain(session, investigation.id, target, raw, entities, relationships)
        else:
            self._ip(session, investigation.id, target, raw, entities, relationships)
        for relationship in relationships:
            if evidence not in relationship.evidence:
                relationship.evidence.append(evidence)
        investigation.updated_at = models.utc_now()
        session.commit()
        return self._unique(entities), self._unique(relationships), [evidence]

    def _domain(self, session, investigation_id, target, raw, entities, relationships):
        for item in raw.get("entities", []):
            if not isinstance(item, dict):
                continue
            roles = item.get("roles", [])
            name = self._vcard_value(item, {"fn", "org"}) or item.get("handle")
            if not isinstance(name, str) or not name.strip():
                continue
            if "registrar" in roles:
                entity = self._entity(session, investigation_id, models.EntityType.REGISTRAR, name)
                entities.append(entity); relationships.append(self._relationship(session, investigation_id, target, entity, "REGISTERED_VIA"))
            organization = self._vcard_value(item, {"org"})
            if "registrant" in roles and organization:
                entity = self._entity(session, investigation_id, models.EntityType.ORGANIZATION, organization)
                entities.append(entity); relationships.append(self._relationship(session, investigation_id, target, entity, "ASSOCIATED_WITH_ORGANIZATION"))
        for item in raw.get("nameservers", []):
            if isinstance(item, dict) and isinstance(item.get("ldhName"), str):
                host = self._entity(session, investigation_id, models.EntityType.HOST, item["ldhName"])
                entities.append(host); relationships.append(self._relationship(session, investigation_id, target, host, "RDAP_NAMESERVER"))

    def _ip(self, session, investigation_id, target, raw, entities, relationships):
        start, end = raw.get("startAddress"), raw.get("endAddress")
        if isinstance(start, str) and isinstance(end, str):
            try:
                cidrs = list(ipaddress.summarize_address_range(ipaddress.ip_address(start), ipaddress.ip_address(end)))
                value = str(cidrs[0]) if len(cidrs) == 1 else f"{start}-{end}"
            except (ValueError, TypeError):
                value = f"{start}-{end}"
            network = self._entity(session, investigation_id, models.EntityType.NETWORK, value)
            entities.append(network); relationships.append(self._relationship(session, investigation_id, target, network, "BELONGS_TO_NETWORK"))
            for item in raw.get("entities", []):
                if not isinstance(item, dict) or not any(role in item.get("roles", []) for role in ("registrant", "administrative", "technical")):
                    continue
                name = self._vcard_value(item, {"org"})
                if name:
                    org = self._entity(session, investigation_id, models.EntityType.ORGANIZATION, name)
                    entities.append(org); relationships.append(self._relationship(session, investigation_id, network, org, "REGISTERED_TO"))
        for key in ("asn", "autnum"):
            if isinstance(raw.get(key), (str, int)):
                asn = self._entity(session, investigation_id, models.EntityType.ASN, f"AS{str(raw[key]).removeprefix('AS')}")
                entities.append(asn); relationships.append(self._relationship(session, investigation_id, target, asn, "ASSOCIATED_WITH_ASN"))

    @staticmethod
    def _vcard_value(item: dict[str, Any], properties: set[str]) -> str | None:
        card = item.get("vcardArray")
        if not isinstance(card, list) or len(card) != 2 or not isinstance(card[1], list):
            return None
        for field in card[1]:
            if isinstance(field, list) and len(field) >= 4 and field[0] in properties and isinstance(field[3], str):
                return field[3].strip() or None
        return None

    def _evidence(self, session, investigation_id, context):
        # Reuse evidence for an unchanged authoritative object while retaining its original retrieval time.
        for item in session.scalars(select(models.Evidence).where(models.Evidence.investigation_id == investigation_id, models.Evidence.source_name == self.source_name, models.Evidence.transform_name == self.transform_name)):
            try:
                old = json.loads(item.raw_data)
                if all(old.get(k) == context.get(k) for k in context if k != "http_retrieved_at"):
                    return item
            except (ValueError, TypeError):
                continue
        raw_data = json.dumps(context, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        digest = hashlib.sha256(raw_data.encode()).hexdigest()
        item = models.Evidence(investigation_id=investigation_id, evidence_class=models.EvidenceClass.FACT, source_name=self.source_name, transform_name=self.transform_name, raw_data=raw_data, sha256=digest)
        session.add(item); session.flush(); return item

    @staticmethod
    def _entity(session, investigation_id, entity_type, value):
        value = value.strip()
        normalized = value.lower().removesuffix(".") if entity_type in {models.EntityType.DOMAIN, models.EntityType.HOST, models.EntityType.ORGANIZATION, models.EntityType.REGISTRAR} else value.upper() if entity_type == models.EntityType.ASN else value
        return DNSAdapter._find_or_create_entity(session, investigation_id, entity_type, normalized)

    @staticmethod
    def _relationship(session, investigation_id, source, target, kind):
        return DNSAdapter._find_or_create_relationship(session, investigation_id, source, target, kind)

    @staticmethod
    def _unique(items):
        return list({item.id: item for item in items}.values())
