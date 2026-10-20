"""RDAP transform API endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import current_user
from ..database import get_db
from ..models import Entity, Investigation
from ..schemas import RDAPTransformRequest, RDAPTransformResponse
from ..services.rdap_adapter import (
    RDAPAdapter, RDAPAdapterError, RDAPNotFoundError, RDAPRateLimitError,
    RDAPTimeoutError, RDAPValidationError,
)

router = APIRouter(prefix="/investigations", tags=["transforms"], dependencies=[Depends(current_user)])


def get_rdap_adapter() -> RDAPAdapter:
    return RDAPAdapter()


@router.post("/{investigation_id}/transforms/rdap", response_model=RDAPTransformResponse)
def run_rdap_transform(data: RDAPTransformRequest, session: Annotated[Session, Depends(get_db)], adapter: Annotated[RDAPAdapter, Depends(get_rdap_adapter)], investigation_id: Annotated[int, Path(ge=1)]) -> RDAPTransformResponse:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    entity = session.get(Entity, data.entity_id)
    if entity is None or entity.investigation_id != investigation_id:
        raise HTTPException(status_code=404, detail="Entity not found in investigation")
    try:
        entities, relationships, evidence = adapter.run(session, investigation, entity)
    except RDAPValidationError as exc:
        session.rollback(); raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RDAPNotFoundError as exc:
        session.rollback(); raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RDAPRateLimitError as exc:
        session.rollback(); raise HTTPException(status_code=429, detail=str(exc)) from exc
    except RDAPTimeoutError as exc:
        session.rollback(); raise HTTPException(status_code=504, detail=str(exc)) from exc
    except RDAPAdapterError as exc:
        session.rollback(); raise HTTPException(status_code=502, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        session.rollback(); raise HTTPException(status_code=500, detail="RDAP transform could not be persisted") from exc
    return RDAPTransformResponse(investigation_id=investigation_id, transform=adapter.transform_name, target=entity.value, entities=entities, relationships=relationships, evidence=evidence)
