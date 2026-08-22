"""Local authentication endpoints using revocable opaque bearer sessions."""
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import issue_token, session_expiry, token_hash, verify_password
from ..database import get_db
from ..models import AuthSession, User, UserRole, utc_now

router = APIRouter(prefix="/auth", tags=["authentication"])


class LoginRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=1024)


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    display_name: str
    role: UserRole
    is_active: bool
    last_login_at: datetime | None


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserRead


def current_user(authorization: Annotated[str | None, Header()] = None,
                 session: Session = Depends(get_db)) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required")
    opaque = authorization[7:].strip()
    record = session.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash(opaque)))
    now = utc_now()
    if record is None or record.revoked_at is not None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid session")
    expires = record.expires_at
    if expires.tzinfo is None: expires = expires.replace(tzinfo=timezone.utc)
    user = session.get(User, record.user_id)
    if expires <= now or user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired or inactive")
    return user


@router.post("/login", response_model=LoginResponse)
def login(data: LoginRequest, session: Session = Depends(get_db)) -> LoginResponse:
    user = session.scalar(select(User).where(User.username == data.username.lower()))
    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid username or password")
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "User account is inactive")
    token, digest = issue_token()
    expires = session_expiry()
    user.last_login_at = utc_now()
    session.add(AuthSession(user_id=user.id, token_hash=digest, expires_at=expires))
    session.commit()
    return LoginResponse(access_token=token, expires_at=expires, user=UserRead.model_validate(user))


@router.get("/me", response_model=UserRead)
def me(user: User = Depends(current_user)) -> UserRead:
    return UserRead.model_validate(user)


@router.post("/logout", status_code=204)
def logout(authorization: Annotated[str | None, Header()] = None, session: Session = Depends(get_db)) -> None:
    if authorization and authorization.startswith("Bearer "):
        record = session.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash(authorization[7:].strip())))
        if record is not None:
            record.revoked_at = utc_now(); session.commit()
