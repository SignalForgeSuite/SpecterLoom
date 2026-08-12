"""Allowlisted, evidence-backed ingestion for operator location observations."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Entity, Evidence, EvidenceClass, Investigation, utc_now
from ..schemas import ManualEntityCreate
from .contact_entities import canonical_json
from .geocode_adapter import normalize_text


def ingest_manual_entity(
    session: Session, investigation: Investigation, data: ManualEntityCreate
) -> tuple[Entity, Evidence, bool]:
    observed_value = data.value.strip()
    normalized_value = normalize_text(observed_value).casefold()
    ingested_at = datetime.now(timezone.utc).isoformat()
    raw_data = canonical_json({
        "entity_type": data.entity_type.value,
        "ingestion_timestamp": ingested_at,
        "normalized_value": normalized_value,
        "notes": data.notes,
        "observed_value": observed_value,
        "source_name": data.source_name,
        "source_reference": data.source_reference,
    })
    digest = hashlib.sha256(raw_data.encode()).hexdigest()
    entity = session.scalar(select(Entity).where(
        Entity.investigation_id == investigation.id,
        Entity.entity_type == data.entity_type,
        Entity.normalized_value == normalized_value,
    ))
    reused = entity is not None
    if entity is None:
        entity = Entity(
            investigation_id=investigation.id,
            entity_type=data.entity_type,
            value=observed_value,
            normalized_value=normalized_value,
        )
        session.add(entity)
    evidence = Evidence(
        investigation_id=investigation.id,
        evidence_class=EvidenceClass.OBSERVATION,
        source_name=data.source_name,
        transform_name="ManualEntityIngest",
        raw_data=raw_data,
        sha256=digest,
    )
    session.add(evidence)
    session.flush()
    entity.evidence.append(evidence)
    investigation.updated_at = utc_now()
    session.commit()
    session.refresh(entity)
    session.refresh(evidence)
    return entity, evidence, reused
