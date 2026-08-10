from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Evidence


def list_for_investigation(session: Session, investigation_id: int) -> list[Evidence]:
    return list(session.scalars(select(Evidence).where(Evidence.investigation_id == investigation_id)))
