"""DNS transform API endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import current_user
from ..database import get_db
from ..models import Entity, EntityType, Investigation
from ..schemas import DNSTransformRequest, DNSTransformResponse
from ..services.dns_adapter import (
    DNSAdapter,
    DNSResolutionTimeoutError,
    DomainNotFoundError,
    UnsupportedDNSResponseError,
)

router = APIRouter(prefix="/investigations", tags=["transforms"], dependencies=[Depends(current_user)])


def get_dns_adapter() -> DNSAdapter:
    return DNSAdapter()


@router.post("/{investigation_id}/transforms/dns", response_model=DNSTransformResponse)
def run_dns_transform(
    data: DNSTransformRequest,
    session: Annotated[Session, Depends(get_db)],
    adapter: Annotated[DNSAdapter, Depends(get_dns_adapter)],
    investigation_id: Annotated[int, Path(ge=1)],
) -> DNSTransformResponse:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Investigation not found")
    target = None
    if data.entity_id is not None:
        target = session.get(Entity, data.entity_id)
        if target is None or target.investigation_id != investigation_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Entity not found in investigation")
        if target.entity_type not in {EntityType.DOMAIN, EntityType.HOST}:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="DNS supports DOMAIN and HOST entities only")
        if target.normalized_value != data.domain:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="DNS target does not match selected entity")
    try:
        entities, relationships, evidence = adapter.run(session, investigation, data.domain, target=target)
    except DomainNotFoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except DNSResolutionTimeoutError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except UnsupportedDNSResponseError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="DNS transform could not be persisted") from exc
    return DNSTransformResponse(investigation_id=investigation_id, transform=adapter.transform_name, target=data.domain, entities=entities, relationships=relationships, evidence=evidence)
