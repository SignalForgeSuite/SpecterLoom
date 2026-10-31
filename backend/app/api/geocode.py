"""Same-investigation geocode transform endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import current_user
from ..database import get_db
from ..models import Entity, Investigation
from ..schemas import GeocodeTransformRequest, GeocodeTransformResponse
from ..services.geocode_adapter import (
    GeocodeAdapter, GeocodeAdapterError, GeocodeAmbiguousError, GeocodeNotFoundError, GeocodeRateLimitError,
    GeocodeTimeoutError, GeocodeValidationError,
)

router = APIRouter(prefix="/investigations", tags=["transforms"], dependencies=[Depends(current_user)])


def get_geocode_adapter() -> GeocodeAdapter:
    return GeocodeAdapter()


@router.post("/{investigation_id}/transforms/geocode", response_model=GeocodeTransformResponse)
def run_geocode_transform(
    data: GeocodeTransformRequest,
    session: Annotated[Session, Depends(get_db)],
    adapter: Annotated[GeocodeAdapter, Depends(get_geocode_adapter)],
    investigation_id: Annotated[int, Path(ge=1)],
) -> GeocodeTransformResponse:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=404, detail="Investigation not found")
    entity = session.get(Entity, data.entity_id)
    if entity is None or entity.investigation_id != investigation_id:
        raise HTTPException(status_code=404, detail="Entity not found in investigation")
    try:
        result = adapter.run(session, investigation, entity)
    except GeocodeValidationError as exc:
        session.rollback(); raise HTTPException(status_code=422, detail=str(exc)) from exc
    except GeocodeNotFoundError as exc:
        session.rollback(); raise HTTPException(status_code=404, detail=str(exc)) from exc
    except GeocodeAmbiguousError as exc:
        session.rollback(); raise HTTPException(status_code=409, detail=str(exc)) from exc
    except GeocodeRateLimitError as exc:
        session.rollback(); raise HTTPException(status_code=429, detail=str(exc)) from exc
    except GeocodeTimeoutError as exc:
        session.rollback(); raise HTTPException(status_code=504, detail=str(exc)) from exc
    except GeocodeAdapterError as exc:
        session.rollback(); raise HTTPException(status_code=502, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        session.rollback(); raise HTTPException(status_code=500, detail="Geocode transform could not be persisted") from exc
    return GeocodeTransformResponse(
        investigation_id=investigation_id, transform=adapter.transform_name, target=entity.value, **result
    )
