"""Multipart local image ingestion for existing investigations."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Path, UploadFile, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ..config import settings
from .auth import current_user
from ..database import get_db
from ..models import Investigation
from ..schemas import ImageIngestResponse
from ..services.image_ingest import ImageIngestError, ingest_image

router = APIRouter(prefix="/investigations", tags=["images"], dependencies=[Depends(current_user)])


@router.post("/{investigation_id}/images", response_model=ImageIngestResponse, status_code=status.HTTP_201_CREATED)
def add_image(investigation_id: Annotated[int, Path(ge=1)], session: Annotated[Session, Depends(get_db)],
              file: Annotated[UploadFile, File(description="JPEG, PNG, or WEBP; maximum 25 MB")],
              source_name: Annotated[str | None, Form(max_length=255)] = None,
              source_reference: Annotated[str | None, Form(max_length=4096)] = None,
              notes: Annotated[str | None, Form(max_length=10000)] = None) -> ImageIngestResponse:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None: raise HTTPException(status_code=404, detail="Investigation not found")
    try:
        entity, evidence, relationships, facts, reused = ingest_image(session, investigation, file.file,
            file.filename, settings.image_storage_path, source_name, source_reference, notes)
    except ImageIngestError as exc:
        raise HTTPException(status_code=413 if "25 MB" in str(exc) else 422, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        session.rollback(); raise HTTPException(status_code=500, detail="Image observation could not be persisted") from exc
    return ImageIngestResponse(investigation_id=investigation_id, entity=entity, evidence=evidence,
        relationships=relationships, facts=facts, reused=reused)
