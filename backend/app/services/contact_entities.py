"""Safe normalization and provenance persistence for public contact observations."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone

import phonenumbers
from phonenumbers import PhoneNumberType
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Entity, EntityType, Evidence, EvidenceClass, Investigation, Relationship, utc_now
from .dns_adapter import normalize_domain

EMAIL_LOCAL = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$")
USERNAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
PHONE_CHARS = re.compile(r"^[+()\d.\-\s]+$")


class ContactValidationError(ValueError):
    pass


def canonical_json(data: dict) -> str:
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def normalize_email(value: str) -> tuple[str, dict]:
    observed = value.strip()
    if len(observed) > 254 or observed.count("@") != 1:
        raise ContactValidationError("Malformed email address")
    local, domain = observed.rsplit("@", 1)
    if not local or len(local) > 64 or not EMAIL_LOCAL.fullmatch(local) or local.startswith(".") or local.endswith(".") or ".." in local:
        raise ContactValidationError("Malformed email address")
    try:
        domain = normalize_domain(domain)
    except ValueError as exc:
        raise ContactValidationError("Malformed email address") from exc
    return f"{local}@{domain}", {"domain": domain}


def normalize_phone(value: str) -> tuple[str, dict]:
    observed = value.strip()
    if not PHONE_CHARS.fullmatch(observed) or not 4 <= len(re.sub(r"\D", "", observed)) <= 15:
        raise ContactValidationError("Malformed phone number")
    compact = re.sub(r"[^\d+]", "", observed)
    if "+" in compact[1:]:
        raise ContactValidationError("Malformed phone number")
    attributes: dict[str, str | bool | None] = {"e164": None, "region": None, "number_type": None}
    if compact.startswith("+"):
        try:
            parsed = phonenumbers.parse(compact, None)
        except phonenumbers.NumberParseException as exc:
            raise ContactValidationError("Malformed international phone number") from exc
        if not phonenumbers.is_valid_number(parsed):
            raise ContactValidationError("Invalid international phone number")
        e164 = phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
        number_type = PhoneNumberType.to_string(phonenumbers.number_type(parsed))
        attributes.update(e164=e164, region=phonenumbers.region_code_for_number(parsed), number_type=number_type)
        return e164, attributes
    # A national-format observation has no deterministic region. Keep it without inventing one.
    return observed, attributes


def normalize_contact(entity_type: EntityType, value: str) -> tuple[str, dict]:
    observed = value.strip()
    if entity_type == EntityType.EMAIL:
        return normalize_email(observed)
    if entity_type == EntityType.PHONE:
        return normalize_phone(observed)
    if entity_type == EntityType.USERNAME:
        normalized = observed[1:] if observed.startswith("@") else observed
        if not USERNAME.fullmatch(normalized):
            raise ContactValidationError("Malformed username")
        return normalized, {"handle": normalized}
    if entity_type == EntityType.PERSON:
        if len(observed) < 2 or not any(character.isalpha() for character in observed):
            raise ContactValidationError("Person name is invalid")
        return " ".join(observed.split()), {}
    raise ContactValidationError("Unsupported contact entity type")


def ingest_contact(session: Session, investigation: Investigation, data) -> tuple[Entity, Evidence, bool]:
    normalized, metadata = normalize_contact(data.entity_type, data.value)
    observed_at = data.observed_at or datetime.now(timezone.utc)
    raw = canonical_json({
        "normalized_value": metadata.get("e164") if data.entity_type == EntityType.PHONE else normalized,
        "observed_at": observed_at.isoformat(),
        "observed_value": data.value.strip(),
        "source_context": data.raw_observation,
        "source_name": data.source_name,
        "source_reference": data.source_reference,
    })
    digest = hashlib.sha256(raw.encode()).hexdigest()
    dedup_value = normalized
    # A name match is not identity proof; only the identical evidence observation is reusable.
    if data.entity_type == EntityType.PERSON:
        dedup_value = f"{normalized}\x1f{digest}"
    entity = session.scalar(select(Entity).where(
        Entity.investigation_id == investigation.id,
        Entity.entity_type == data.entity_type,
        Entity.normalized_value == dedup_value,
    ))
    reused = entity is not None
    if entity is None:
        entity = Entity(investigation_id=investigation.id, entity_type=data.entity_type, value=data.value.strip(), normalized_value=dedup_value, attributes=canonical_json(metadata))
        session.add(entity)
    evidence = session.scalar(select(Evidence).where(
        Evidence.investigation_id == investigation.id,
        Evidence.source_name == data.source_name,
        Evidence.transform_name == "PublicContactObservation",
        Evidence.sha256 == digest,
    ))
    if evidence is None:
        evidence = Evidence(investigation_id=investigation.id, evidence_class=data.evidence_class, source_name=data.source_name, transform_name="PublicContactObservation", raw_data=raw, sha256=digest)
        session.add(evidence)
    session.flush()
    if evidence not in entity.evidence:
        entity.evidence.append(evidence)
    investigation.updated_at = utc_now()
    session.commit()
    session.refresh(entity); session.refresh(evidence)
    return entity, evidence, reused


def extract_email_domain(session: Session, investigation: Investigation, email: Entity):
    if email.entity_type != EntityType.EMAIL:
        raise ContactValidationError("Email-domain transform requires an EMAIL entity")
    normalized_email, metadata = normalize_email(email.value)
    domain_value = metadata["domain"]
    domain = session.scalar(select(Entity).where(Entity.investigation_id == investigation.id, Entity.entity_type == EntityType.DOMAIN, Entity.normalized_value == domain_value))
    if domain is None:
        domain = Entity(investigation_id=investigation.id, entity_type=EntityType.DOMAIN, value=domain_value, normalized_value=domain_value)
        session.add(domain); session.flush()
    raw = canonical_json({"domain": domain_value, "email": normalized_email, "entity_id": email.id, "operation": "deterministic_email_domain_extraction"})
    digest = hashlib.sha256(raw.encode()).hexdigest()
    evidence = session.scalar(select(Evidence).where(Evidence.investigation_id == investigation.id, Evidence.source_name == "EMAIL", Evidence.transform_name == "EmailDomainExtraction", Evidence.sha256 == digest))
    if evidence is None:
        evidence = Evidence(investigation_id=investigation.id, evidence_class=EvidenceClass.FACT, source_name="EMAIL", transform_name="EmailDomainExtraction", raw_data=raw, sha256=digest)
        session.add(evidence); session.flush()
    relationship = session.scalar(select(Relationship).where(Relationship.investigation_id == investigation.id, Relationship.source_entity_id == email.id, Relationship.target_entity_id == domain.id, Relationship.relationship_type == "USES_DOMAIN"))
    if relationship is None:
        relationship = Relationship(investigation_id=investigation.id, source_entity_id=email.id, target_entity_id=domain.id, relationship_type="USES_DOMAIN")
        session.add(relationship); session.flush()
    for supporting_evidence in [*email.evidence, evidence]:
        if supporting_evidence not in relationship.evidence:
            relationship.evidence.append(supporting_evidence)
    investigation.updated_at = utc_now()
    session.commit()
    return domain, relationship, evidence
