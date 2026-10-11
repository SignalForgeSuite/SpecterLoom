"""Country-level global context endpoints."""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from ..api.auth import current_user
from ..models import User
from ..services.global_context import WorldBankContextError, get_country_context, get_country_trend

router = APIRouter(prefix="/context", tags=["global-context"], dependencies=[Depends(current_user)])


@router.get("/country/{country_code}")
async def country_context(
    country_code: str,
    _user: User = Depends(current_user),
) -> dict[str, Any]:
    try:
        return await get_country_context(country_code)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except WorldBankContextError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/country/{country_code}/trend/{metric_key}")
async def country_trend(
    country_code: str,
    metric_key: str,
    _user: User = Depends(current_user),
) -> dict[str, Any]:
    try:
        return await get_country_trend(country_code, metric_key)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except WorldBankContextError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
