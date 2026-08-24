from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import models, schemas


def create(session: Session, data: schemas.InvestigationCreate) -> models.Investigation:
    investigation = create_pending(session, data)
    session.commit()
    session.refresh(investigation)
    return investigation


def create_pending(session: Session, data: schemas.InvestigationCreate) -> models.Investigation:
    """Create a case in the caller's transaction without selecting an existing case."""
    investigation = models.Investigation(name=data.name, target=data.target)
    session.add(investigation)
    session.flush()
    return investigation


def list_all(session: Session) -> list[models.Investigation]:
    return list(session.scalars(select(models.Investigation).order_by(models.Investigation.id)))


def get_detail(session: Session, investigation_id: int) -> models.Investigation | None:
    statement = (
        select(models.Investigation)
        .where(models.Investigation.id == investigation_id)
        .options(
            selectinload(models.Investigation.entities),
            selectinload(models.Investigation.relationships),
            selectinload(models.Investigation.evidence),
        )
    )
    return session.scalar(statement)


def update_metadata(
    session: Session, investigation: models.Investigation, data: schemas.InvestigationUpdate
) -> models.Investigation:
    changes = data.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(investigation, field, value)
    session.commit()
    session.refresh(investigation)
    return investigation
