"""Allowlisted manual entity ingestion into an existing investigation."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import current_user
from ..database import get_db
from ..models import Investigation
from ..schemas import ManualEntityCreate, ManualEntityResponse
from ..services.manual_entities import ingest_manual_entity

router = APIRouter(prefix="/investigations", tags=["entities"], dependencies=[Depends(current_user)])


@router.post("/{investigation_id}/entities", response_model=ManualEntityResponse, status_code=status.HTTP_201_CREATED)
def add_manual_entity(
    data: ManualEntityCreate,
    session: Annotated[Session, Depends(get_db)],
    investigation_id: Annotated[int, Path(ge=1)],
) -> ManualEntityResponse:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    try:
        entity, evidence, reused = ingest_manual_entity(session, investigation, data)
    except SQLAlchemyError as exc:
        session.rollback()
        raise HTTPException(status_code=500, detail="Manual entity could not be persisted") from exc
    return ManualEntityResponse(
        investigation_id=investigation_id, entity=entity, evidence=evidence, reused=reused
    )
