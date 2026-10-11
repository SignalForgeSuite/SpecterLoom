"""SQLAlchemy engine and session lifecycle management."""

from collections.abc import Generator
from contextlib import contextmanager
import threading
import os
import time

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.exc import OperationalError

from .config import settings


class Base(DeclarativeBase):
    pass


def build_engine(database_path=None) -> Engine:
    hosted_url = os.getenv("STORAGE_URL") or os.getenv("DATABASE_URL")
    if database_path is None and hosted_url:
        if hosted_url.startswith("postgres://"):
            hosted_url = "postgresql://" + hosted_url[len("postgres://"):]
        if not hosted_url.startswith(("postgresql://", "postgresql+psycopg://")):
            raise ValueError("Hosted database must use a PostgreSQL URL")
        hosted_url = hosted_url.replace("postgresql://", "postgresql+psycopg://", 1)
        return create_engine(hosted_url, pool_pre_ping=True, pool_recycle=300)
    path = database_path or settings.database_path
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{path}",
        connect_args={"check_same_thread": False, "timeout": 5.0},
    )

    @event.listens_for(engine, "connect")
    def configure_sqlite(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

    return engine


engine = build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

# Fetch and normalization stay parallel. SQLite persistence enters this one
# process-wide gate only for its short read/upsert/commit transaction.
_write_lock = threading.RLock()


@contextmanager
def serialized_write():
    """Serialize SQLite write transactions without serializing source fetches."""
    with _write_lock:
        yield


def execute_serialized_write(session: Session, operation, *, attempts: int = 3, base_delay: float = 0.05):
    """Run and commit a replayable unit of work with bounded lock recovery.

    ``operation`` is deliberately rerun after rollback: retrying only ``commit``
    would silently lose SQLAlchemy's pending unit of work.
    """
    for attempt in range(attempts):
        with serialized_write():
            try:
                result = operation(session)
                session.commit()
                return result
            except OperationalError as exc:
                session.rollback()
                if "locked" not in str(exc).lower() or attempt == attempts - 1:
                    raise
        time.sleep(base_delay * (2**attempt))


def get_db() -> Generator[Session, None, None]:
    if engine.dialect.name == 'postgresql':
        from .neon_init import ensure_neon_ready
        ensure_neon_ready()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
