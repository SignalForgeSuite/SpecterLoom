"""Certificate Transparency transform API."""

from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, Path
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from .auth import current_user
from ..database import get_db
from ..models import Entity, Investigation
from ..schemas import CTTransformRequest, CTTransformResponse
from ..services.ct_adapter import CTAdapter, CTAdapterError, CTRateLimitError, CTSourceUnavailableError, CTTimeoutError, CTValidationError

router = APIRouter(prefix="/investigations", tags=["transforms"], dependencies=[Depends(current_user)])

def get_ct_adapter() -> CTAdapter:
    return CTAdapter()

@router.post("/{investigation_id}/transforms/ct", response_model=CTTransformResponse)
def run_ct_transform(data: CTTransformRequest, session: Annotated[Session, Depends(get_db)], adapter: Annotated[CTAdapter, Depends(get_ct_adapter)], investigation_id: Annotated[int, Path(ge=1)]):
    investigation = session.get(Investigation, investigation_id)
    if investigation is None:
        raise HTTPException(404, "Investigation not found")
    entity = session.get(Entity, data.entity_id)
    if entity is None or entity.investigation_id != investigation_id:
        raise HTTPException(404, "Entity not found in investigation")
    try:
        entities, relationships, evidence, metadata = adapter.run(session, investigation, entity)
    except CTValidationError as exc:
        session.rollback(); raise HTTPException(422, str(exc)) from exc
    except CTSourceUnavailableError as exc:
        session.rollback(); raise HTTPException(502, exc.detail()) from exc
    except CTRateLimitError as exc:
        session.rollback(); raise HTTPException(429, str(exc)) from exc
    except CTTimeoutError as exc:
        session.rollback(); raise HTTPException(504, str(exc)) from exc
    except CTAdapterError as exc:
        session.rollback(); raise HTTPException(502, str(exc)) from exc
    except (SQLAlchemyError, ValueError) as exc:
        session.rollback(); raise HTTPException(500, "CT transform could not be persisted") from exc
    return CTTransformResponse(investigation_id=investigation_id, transform=adapter.transform_name, target=entity.value, entities=entities, relationships=relationships, evidence=evidence, metadata=metadata)
