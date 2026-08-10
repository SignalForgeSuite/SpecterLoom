from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Relationship


def list_for_investigation(session: Session, investigation_id: int) -> list[Relationship]:
    return list(session.scalars(select(Relationship).where(Relationship.investigation_id == investigation_id)))
