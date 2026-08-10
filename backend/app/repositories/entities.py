from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Entity


def list_for_investigation(session: Session, investigation_id: int) -> list[Entity]:
    return list(session.scalars(select(Entity).where(Entity.investigation_id == investigation_id)))
