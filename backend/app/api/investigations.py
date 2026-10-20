from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy.orm import Session

from .auth import current_user
from ..database import get_db
from ..repositories import investigations
from ..schemas import InvestigationCreate, InvestigationDetail, InvestigationRead, InvestigationUpdate

router = APIRouter(prefix="/investigations", tags=["investigations"], dependencies=[Depends(current_user)])
DatabaseSession = Annotated[Session, Depends(get_db)]


@router.post("", response_model=InvestigationRead, status_code=status.HTTP_201_CREATED)
def create_investigation(data: InvestigationCreate, session: DatabaseSession) -> InvestigationRead:
    return InvestigationRead.model_validate(investigations.create(session, data))


@router.get("", response_model=list[InvestigationRead])
def list_investigations(session: DatabaseSession) -> list[InvestigationRead]:
    return [InvestigationRead.model_validate(item) for item in investigations.list_all(session)]


@router.get("/{investigation_id}", response_model=InvestigationDetail)
def get_investigation(
    session: DatabaseSession,
    investigation_id: Annotated[int, Path(ge=1)],
) -> InvestigationDetail:
    investigation = investigations.get_detail(session, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Investigation not found")
    return InvestigationDetail(
        investigation=investigation,
        entities=investigation.entities,
        relationships=investigation.relationships,
        evidence=investigation.evidence,
    )


@router.patch("/{investigation_id}", response_model=InvestigationRead)
def update_investigation(
    data: InvestigationUpdate,
    session: DatabaseSession,
    investigation_id: Annotated[int, Path(ge=1)],
) -> InvestigationRead:
    investigation = investigations.get_detail(session, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Investigation not found")
    if not data.model_fields_set:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="No metadata changes supplied")
    return InvestigationRead.model_validate(investigations.update_metadata(session, investigation, data))
