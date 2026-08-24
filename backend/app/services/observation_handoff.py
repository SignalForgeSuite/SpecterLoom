"""Transactional EventObservation preservation using the shared case graph."""

import hashlib
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Entity, EntityEvidence, EntityType, EventObservation, Evidence, EvidenceClass, Investigation, Relationship, RelationshipEvidence, utc_now
from ..repositories import investigations
from ..schemas import InvestigationCreate

TRANSFORM_NAME = "MonitorObservationPreservation"


def _canonical_payload(observation: EventObservation, preserved_at: str) -> dict[str, object]:
    def decoded(value: str | None, fallback: object) -> object:
        try:
            return json.loads(value) if value else fallback
        except (TypeError, json.JSONDecodeError):
            return fallback

    return {
        "schema_version": 1,
        "observation_id": observation.id,
        "external_event_id": observation.source_record_id,
        "source_id": observation.source_id,
        "source_name": {"usgs-earthquake": "USGS Earthquake Hazards Program", "nws-alerts": "National Weather Service", "hydro-quebec-outages": "Hydro-Québec"}.get(observation.source_id, observation.source_id),
        "source_reference": observation.source_reference,
        "raw_evidence_ref": observation.raw_evidence_ref,
        "adapter_origin": {"usgs-earthquake": "USGSEarthquakeAdapter", "nws-alerts": "NWSAlertsAdapter", "hydro-quebec-outages": "HydroQuebecOutageAdapter"}.get(observation.source_id, observation.source_id),
        "normalizer_origin": "EventObservation",
        "event_type": observation.event_type,
        "label": observation.label,
        "coordinates": {"latitude": observation.latitude, "longitude": observation.longitude},
        "observed_at": observation.observed_at.isoformat(),
        "retrieved_at": observation.retrieved_at.isoformat(),
        "source_updated_at": observation.source_updated_at.isoformat() if observation.source_updated_at else None,
        "preserved_at": preserved_at,
        "verification_state": observation.verification_state.value,
        "freshness_at_preservation": observation.freshness_state.value,
        "cache_state_at_preservation": observation.cache_state.value,
        "properties": decoded(observation.properties, {}),
        "evidence_hash": observation.evidence_hash,
    }


def preserve_observation(session: Session, observation: EventObservation, *, investigation: Investigation | None = None, new_investigation: InvestigationCreate | None = None):
    if not observation.source_id or not observation.source_record_id:
        raise ValueError("Observation source provenance is incomplete")
    if investigation is None:
        if new_investigation is None:
            raise ValueError("A target investigation is required")
        investigation = investigations.create_pending(session, new_investigation)

    evidence_digest = hashlib.sha256(f"monitor:{observation.source_id}:{observation.source_record_id}".encode()).hexdigest()
    evidence = session.scalar(select(Evidence).where(
        Evidence.investigation_id == investigation.id,
        Evidence.source_name == observation.source_id,
        Evidence.transform_name == TRANSFORM_NAME,
        Evidence.sha256 == evidence_digest,
    ))
    reused = evidence is not None
    preserved_at = (evidence.created_at if evidence else utc_now()).isoformat()
    payload = _canonical_payload(observation, preserved_at)
    if evidence is None:
        evidence = Evidence(investigation_id=investigation.id, evidence_class=EvidenceClass.OBSERVATION,
                            source_name=observation.source_id, transform_name=TRANSFORM_NAME,
                            raw_data=json.dumps(payload, sort_keys=True, separators=(",", ":")), sha256=evidence_digest)
        session.add(evidence); session.flush()

    event_key = f"monitor:{observation.source_id}:{observation.source_record_id}"
    event_entity = session.scalar(select(Entity).where(Entity.investigation_id == investigation.id, Entity.entity_type == EntityType.LOCATION, Entity.normalized_value == event_key))
    if event_entity is None:
        event_entity = Entity(investigation_id=investigation.id, entity_type=EntityType.LOCATION, value=observation.label,
                              normalized_value=event_key, attributes=json.dumps(payload, sort_keys=True))
        session.add(event_entity); session.flush()
    source_entity = session.scalar(select(Entity).where(Entity.investigation_id == investigation.id, Entity.entity_type == EntityType.SOURCE, Entity.normalized_value == observation.source_id))
    if source_entity is None:
        source_entity = Entity(investigation_id=investigation.id, entity_type=EntityType.SOURCE,
                               value=str(payload["source_name"]), normalized_value=observation.source_id,
                               attributes=json.dumps({"source_id": observation.source_id, "source_reference": observation.source_reference}, sort_keys=True))
        session.add(source_entity); session.flush()
    relationship = session.scalar(select(Relationship).where(
        Relationship.investigation_id == investigation.id, Relationship.source_entity_id == source_entity.id,
        Relationship.target_entity_id == event_entity.id, Relationship.relationship_type == "REPORTED_EVENT",
    ))
    if relationship is None:
        relationship = Relationship(investigation_id=investigation.id, source_entity_id=source_entity.id,
                                    target_entity_id=event_entity.id, relationship_type="REPORTED_EVENT")
        session.add(relationship); session.flush()
    for entity in (event_entity, source_entity):
        if session.get(EntityEvidence, (entity.id, evidence.id)) is None:
            session.add(EntityEvidence(entity_id=entity.id, evidence_id=evidence.id))
    if session.get(RelationshipEvidence, (relationship.id, evidence.id)) is None:
        session.add(RelationshipEvidence(relationship_id=relationship.id, evidence_id=evidence.id))
    links = json.loads(observation.case_links or "[]")
    if investigation.id not in links:
        links.append(investigation.id); observation.case_links = json.dumps(sorted(links))
    session.commit()
    for item in (investigation, event_entity, source_entity, relationship, evidence): session.refresh(item)
    return investigation, event_entity, source_entity, relationship, evidence, reused
