"""DNS intelligence transform backed by dnspython and SQLAlchemy."""

from __future__ import annotations

import hashlib
import ipaddress
import json
import re
from dataclasses import dataclass

import dns.exception
import dns.resolver
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models


DOMAIN_LABEL = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$")
RECORD_TYPES = ("A", "AAAA", "MX", "NS", "TXT", "CNAME")


class DNSAdapterError(Exception):
    """Base class for safe transform failures."""


class DomainNotFoundError(DNSAdapterError):
    """The requested domain does not exist."""


class DNSResolutionTimeoutError(DNSAdapterError):
    """No DNS query completed before its timeout."""


class UnsupportedDNSResponseError(DNSAdapterError):
    """A response could not be safely converted into an entity."""


def normalize_domain(value: str) -> str:
    """Return a canonical ASCII domain or raise a validation error."""
    if not isinstance(value, str) or not value or value != value.strip():
        raise ValueError("A domain must not be blank or contain surrounding whitespace")
    if any(character.isspace() for character in value):
        raise ValueError("A domain must not contain whitespace")
    if "://" in value or any(character in value for character in "/\\:@?#;\"'"):
        raise ValueError("Only a domain name is accepted")

    candidate = value.lower().removesuffix(".")
    try:
        candidate = candidate.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise ValueError("Domain name is not valid IDNA") from exc

    if len(candidate) > 253 or "." not in candidate:
        raise ValueError("A fully qualified domain name is required")
    try:
        ipaddress.ip_address(candidate)
    except ValueError:
        pass
    else:
        raise ValueError("An IP address is not a domain name")
    if any(not DOMAIN_LABEL.fullmatch(label) for label in candidate.split(".")):
        raise ValueError("Domain contains an invalid label")
    return candidate


@dataclass(frozen=True)
class ParsedRecord:
    record_type: str
    value: str
    entity_type: models.EntityType
    relationship_type: str
    raw_fields: dict[str, object]


class DNSAdapter:
    transform_name = "DNSAdapter"
    source_name = "DNS"

    def __init__(self, resolver: dns.resolver.Resolver | None = None) -> None:
        self.resolver = resolver or dns.resolver.Resolver(configure=True)
        self.resolver.timeout = 2.0
        self.resolver.lifetime = 5.0

    def run(
        self,
        session: Session,
        investigation: models.Investigation,
        domain: str,
        target: models.Entity | None = None,
    ) -> tuple[list[models.Entity], list[models.Relationship], list[models.Evidence]]:
        target = target or self._find_or_create_entity(
            session, investigation.id, models.EntityType.DOMAIN, domain
        )
        records = self._resolve(domain)

        entities = [target]
        relationships: list[models.Relationship] = []
        evidence_items: list[models.Evidence] = []
        for record in records:
            discovered = self._find_or_create_entity(
                session, investigation.id, record.entity_type, record.value
            )
            entities.append(discovered)
            relationship = self._find_or_create_relationship(
                session,
                investigation.id,
                target,
                discovered,
                record.relationship_type,
            )
            raw_data = json.dumps(
                {"domain": domain, "record_type": record.record_type, **record.raw_fields},
                sort_keys=True,
                separators=(",", ":"),
                ensure_ascii=True,
            )
            digest = hashlib.sha256(raw_data.encode("utf-8")).hexdigest()
            evidence = self._find_or_create_evidence(
                session, investigation.id, raw_data, digest
            )
            if evidence not in relationship.evidence:
                relationship.evidence.append(evidence)
            relationships.append(relationship)
            evidence_items.append(evidence)

        investigation.updated_at = models.utc_now()
        session.commit()
        return (
            self._unique(entities),
            self._unique(relationships),
            self._unique(evidence_items),
        )

    def _resolve(self, domain: str) -> list[ParsedRecord]:
        records: list[ParsedRecord] = []
        timeout_count = 0
        completed_queries = 0
        for record_type in RECORD_TYPES:
            try:
                answer = self.resolver.resolve(
                    domain, record_type, search=False, raise_on_no_answer=False
                )
                completed_queries += 1
                if answer.rrset is None:
                    continue
                records.extend(self._parse(record_type, item) for item in answer)
            except dns.resolver.NXDOMAIN as exc:
                raise DomainNotFoundError(f"Domain does not exist: {domain}") from exc
            except (dns.resolver.NoAnswer, dns.resolver.NoNameservers):
                completed_queries += 1
                continue
            except (dns.exception.Timeout, dns.resolver.LifetimeTimeout):
                timeout_count += 1
                continue
            except (ValueError, AttributeError, TypeError) as exc:
                raise UnsupportedDNSResponseError(
                    f"Unsupported {record_type} response for {domain}"
                ) from exc
        if timeout_count and completed_queries == 0:
            raise DNSResolutionTimeoutError(f"DNS resolution timed out for {domain}")
        return records

    @staticmethod
    def _parse(record_type: str, item: object) -> ParsedRecord:
        if record_type in {"A", "AAAA"}:
            value = str(ipaddress.ip_address(str(item)))
            return ParsedRecord(
                record_type,
                value,
                models.EntityType.IP,
                "RESOLVES_TO",
                {"value": value},
            )
        if record_type == "MX":
            preference = int(getattr(item, "preference"))
            value = str(getattr(item, "exchange")).lower().removesuffix(".")
            return ParsedRecord(
                record_type,
                value,
                models.EntityType.HOST,
                "USES_MAILSERVER",
                {"preference": preference, "value": value},
            )
        if record_type in {"NS", "CNAME"}:
            value = str(getattr(item, "target")).lower().removesuffix(".")
            relationship = "USES_NAMESERVER" if record_type == "NS" else "ALIASES_TO"
            return ParsedRecord(
                record_type,
                value,
                models.EntityType.HOST,
                relationship,
                {"value": value},
            )
        if record_type == "TXT":
            strings = getattr(item, "strings")
            value = "".join(part.decode("utf-8", errors="replace") for part in strings)
            return ParsedRecord(
                record_type,
                value,
                models.EntityType.DNS_RECORD,
                "HAS_DNS_RECORD",
                {"value": value},
            )
        raise UnsupportedDNSResponseError(f"Unsupported DNS record type: {record_type}")

    @staticmethod
    def _find_or_create_entity(
        session: Session,
        investigation_id: int,
        entity_type: models.EntityType,
        value: str,
    ) -> models.Entity:
        normalized = (
            value.lower().removesuffix(".")
            if entity_type in {models.EntityType.DOMAIN, models.EntityType.HOST}
            else value
        )
        entity = session.scalar(
            select(models.Entity).where(
                models.Entity.investigation_id == investigation_id,
                models.Entity.entity_type == entity_type,
                models.Entity.normalized_value == normalized,
            )
        )
        if entity is None:
            entity = models.Entity(
                investigation_id=investigation_id,
                entity_type=entity_type,
                value=normalized,
                normalized_value=normalized,
            )
            session.add(entity)
            session.flush()
        return entity

    @staticmethod
    def _find_or_create_relationship(
        session: Session,
        investigation_id: int,
        source: models.Entity,
        target: models.Entity,
        relationship_type: str,
    ) -> models.Relationship:
        relationship = session.scalar(
            select(models.Relationship).where(
                models.Relationship.investigation_id == investigation_id,
                models.Relationship.source_entity_id == source.id,
                models.Relationship.target_entity_id == target.id,
                models.Relationship.relationship_type == relationship_type,
            )
        )
        if relationship is None:
            relationship = models.Relationship(
                investigation_id=investigation_id,
                source_entity_id=source.id,
                target_entity_id=target.id,
                relationship_type=relationship_type,
            )
            session.add(relationship)
            session.flush()
        return relationship

    def _find_or_create_evidence(
        self,
        session: Session,
        investigation_id: int,
        raw_data: str,
        digest: str,
    ) -> models.Evidence:
        evidence = session.scalar(
            select(models.Evidence).where(
                models.Evidence.investigation_id == investigation_id,
                models.Evidence.source_name == self.source_name,
                models.Evidence.transform_name == self.transform_name,
                models.Evidence.sha256 == digest,
            )
        )
        if evidence is None:
            evidence = models.Evidence(
                investigation_id=investigation_id,
                evidence_class=models.EvidenceClass.FACT,
                source_name=self.source_name,
                transform_name=self.transform_name,
                raw_data=raw_data,
                sha256=digest,
            )
            session.add(evidence)
            session.flush()
        return evidence

    @staticmethod
    def _unique(items: list) -> list:
        return list({item.id: item for item in items}.values())
