"""Evidence-controlled public contact ingestion and deterministic pivots."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import current_user
from ..database import get_db
from ..models import Entity, Investigation
from ..repositories.entities import list_for_investigation as list_entities
from ..repositories.evidence import list_for_investigation as list_evidence
from ..repositories.relationships import list_for_investigation as list_relationships
from ..schemas import ContactEntityCreate, ContactEntityResponse, DNSTransformResponse, EmailDomainTransformRequest
from ..services.contact_entities import ContactValidationError, extract_email_domain, ingest_contact

router = APIRouter(prefix="/investigations", tags=["contacts", "transforms"], dependencies=[Depends(current_user)])


@router.post("/{investigation_id}/entities/contact", response_model=ContactEntityResponse, status_code=status.HTTP_201_CREATED)
def add_contact(data: ContactEntityCreate, session: Annotated[Session, Depends(get_db)], investigation_id: Annotated[int, Path(ge=1)]) -> ContactEntityResponse:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    try:
        entity, evidence, reused = ingest_contact(session, investigation, data)
    except ContactValidationError as exc:
        session.rollback(); raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        session.rollback(); raise HTTPException(status_code=500, detail="Contact observation could not be persisted") from exc
    return ContactEntityResponse(investigation_id=investigation_id, entity=entity, evidence=evidence, reused=reused)


@router.post("/{investigation_id}/transforms/email-domain", response_model=DNSTransformResponse)
def email_domain(data: EmailDomainTransformRequest, session: Annotated[Session, Depends(get_db)], investigation_id: Annotated[int, Path(ge=1)]) -> DNSTransformResponse:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    entity = session.get(Entity, data.entity_id)
    if entity is None or entity.investigation_id != investigation_id:
        raise HTTPException(status_code=404, detail="Entity not found in investigation")
    try:
        domain, _, _ = extract_email_domain(session, investigation, entity)
    except ContactValidationError as exc:
        session.rollback(); raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        session.rollback(); raise HTTPException(status_code=500, detail="Email-domain transform could not be persisted") from exc
    return DNSTransformResponse(investigation_id=investigation_id, transform="EmailDomainExtraction", target=domain.value, entities=list_entities(session, investigation_id), relationships=list_relationships(session, investigation_id), evidence=list_evidence(session, investigation_id))
