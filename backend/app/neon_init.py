"""Neon initialization and one-time administrator creation."""
import os
import threading
from sqlalchemy import select, text
from .database import Base, engine

_lock = threading.Lock()
_ready = False

def ensure_neon_ready():
    global _ready
    if engine.dialect.name != "postgresql" or _ready:
        return
    with _lock:
        if _ready:
            return
        from . import models
        from .models import User, UserRole
        from .auth import hash_password
        with engine.begin() as connection:
            connection.execute(text("SELECT pg_advisory_xact_lock(74638192)"))
            Base.metadata.create_all(bind=connection)
            username = os.getenv("SPECTERLOOM_BOOTSTRAP_USERNAME", "NeonShadow").strip().lower()
            password = os.getenv("SPECTERLOOM_BOOTSTRAP_PASSWORD", "")
            if password and len(password) < 12:
                raise ValueError('Bootstrap password must contain at least 12 characters')
            if username and password:
                existing = connection.execute(select(User.id).where(User.username == username)).first()
                if existing is None:
                    connection.execute(User.__table__.insert().values(
                        username=username, display_name="NeonShadow",
                        password_hash=hash_password(password), role=UserRole.ADMIN,
                        is_active=True, preferences="{}"))
        _ready = True
