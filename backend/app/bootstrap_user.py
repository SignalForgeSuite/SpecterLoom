"""Non-interactive local admin bootstrap: password is read from the environment."""
import os
from sqlalchemy import select

from .auth import hash_password
from .database import Base, SessionLocal, engine
from .models import User, UserRole


def main() -> None:
    username = os.environ.get("SPECTERLOOM_BOOTSTRAP_USERNAME", "admin").strip().lower()
    password = os.environ.get("SPECTERLOOM_BOOTSTRAP_PASSWORD", "")
    display_name = os.environ.get("SPECTERLOOM_BOOTSTRAP_DISPLAY_NAME", "Local Administrator").strip()
    if not username or not display_name or not password:
        raise SystemExit("Set SPECTERLOOM_BOOTSTRAP_PASSWORD (minimum 12 characters).")
    Base.metadata.create_all(engine)
    with SessionLocal() as session:
        if session.scalar(select(User).where(User.username == username)):
            raise SystemExit(f"User '{username}' already exists; no changes made.")
        session.add(User(username=username, display_name=display_name, password_hash=hash_password(password), role=UserRole.ADMIN))
        session.commit()
    print(f"Created local ADMIN user '{username}'.")


if __name__ == "__main__": main()
