"""Relational persistence models for investigations and their graph evidence."""

from datetime import datetime, timezone
from enum import Enum

from sqlalchemy import Boolean, DateTime, Enum as SqlEnum, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class InvestigationStatus(str, Enum):
    OPEN = "OPEN"
    ARCHIVED = "ARCHIVED"


class EntityType(str, Enum):
    IMAGE = "IMAGE"
    PERSON = "PERSON"
    EMAIL = "EMAIL"
    PHONE = "PHONE"
    USERNAME = "USERNAME"
    DOMAIN = "DOMAIN"
    IP = "IP"
    DNS_RECORD = "DNS_RECORD"
    HOST = "HOST"
    SOURCE = "SOURCE"
    NETWORK = "NETWORK"
    ASN = "ASN"
    ORGANIZATION = "ORGANIZATION"
    REGISTRAR = "REGISTRAR"
    CERTIFICATE = "CERTIFICATE"
    BUSINESS = "BUSINESS"
    ADDRESS = "ADDRESS"
    LOCATION = "LOCATION"
    PLACE = "PLACE"


class EvidenceClass(str, Enum):
    FACT = "FACT"
    OBSERVATION = "OBSERVATION"
    INFERENCE = "INFERENCE"
    ASSUMPTION = "ASSUMPTION"
    UNKNOWN = "UNKNOWN"


class UserRole(str, Enum):
    OPERATOR = "OPERATOR"
    RESEARCHER = "RESEARCHER"
    MANAGER = "MANAGER"
    ADMIN = "ADMIN"


class SystemState(str, Enum):
    ONLINE = "ONLINE"
    DEGRADED = "DEGRADED"
    OFFLINE = "OFFLINE"


class FeedHealthState(str, Enum):
    HEALTHY = "HEALTHY"
    DEGRADED = "DEGRADED"
    OFFLINE = "OFFLINE"
    UNKNOWN = "UNKNOWN"


class FreshnessState(str, Enum):
    LIVE = "LIVE"
    RECENT = "RECENT"
    STALE = "STALE"
    UNKNOWN = "UNKNOWN"
    OFFLINE_CACHE = "OFFLINE_CACHE"


class CacheState(str, Enum):
    CURRENT = "CURRENT"
    AVAILABLE = "AVAILABLE"
    EMPTY = "EMPTY"


class VerificationState(str, Enum):
    UNVERIFIED = "UNVERIFIED"
    SOURCE_REPORTED = "SOURCE_REPORTED"
    CORROBORATED = "CORROBORATED"
    VERIFIED = "VERIFIED"
    DISPUTED = "DISPUTED"


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(255))
    password_hash: Mapped[str] = mapped_column(Text)
    role: Mapped[UserRole] = mapped_column(SqlEnum(UserRole, native_enum=False))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    preferences: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class EventObservation(Base):
    """Normalized, provenance-preserving input shared by future modules."""
    __tablename__ = "event_observations"
    __table_args__ = (UniqueConstraint("source_id", "source_record_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_type: Mapped[str] = mapped_column(String(128))
    entity_type: Mapped[str | None] = mapped_column(String(128), nullable=True)
    label: Mapped[str] = mapped_column(String(512))
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    geometry: Mapped[str | None] = mapped_column(Text, nullable=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    source_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    first_observed: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_observed: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    source_id: Mapped[str] = mapped_column(String(255))
    source_record_id: Mapped[str] = mapped_column(String(512))
    source_reference: Mapped[str | None] = mapped_column(Text, nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    verification_state: Mapped[VerificationState] = mapped_column(SqlEnum(VerificationState, native_enum=False), default=VerificationState.UNVERIFIED)
    freshness_state: Mapped[FreshnessState] = mapped_column(SqlEnum(FreshnessState, native_enum=False), default=FreshnessState.UNKNOWN)
    severity: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str | None] = mapped_column(String(64), nullable=True)
    properties: Mapped[str] = mapped_column(Text, default="{}")
    raw_evidence_ref: Mapped[str | None] = mapped_column(Text, nullable=True)
    evidence_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    tags: Mapped[str] = mapped_column(Text, default="[]")
    case_links: Mapped[str] = mapped_column(Text, default="[]")
    cached_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    last_successful_refresh: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source_health_at_cache: Mapped[FeedHealthState] = mapped_column(SqlEnum(FeedHealthState, native_enum=False), default=FeedHealthState.UNKNOWN)
    cache_state: Mapped[CacheState] = mapped_column(SqlEnum(CacheState, native_enum=False), default=CacheState.CURRENT)


class FeedHealth(Base):
    __tablename__ = "feed_health"
    source_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    status: Mapped[FeedHealthState] = mapped_column(SqlEnum(FeedHealthState, native_enum=False), default=FeedHealthState.UNKNOWN)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_failure_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    consecutive_failures: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


class Investigation(Base):
    __tablename__ = "investigations"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    target: Mapped[str] = mapped_column(String(2048))
    status: Mapped[InvestigationStatus] = mapped_column(
        SqlEnum(InvestigationStatus, native_enum=False), default=InvestigationStatus.OPEN
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    entities: Mapped[list["Entity"]] = relationship(cascade="all, delete-orphan")
    relationships: Mapped[list["Relationship"]] = relationship(cascade="all, delete-orphan")
    evidence: Mapped[list["Evidence"]] = relationship(cascade="all, delete-orphan")


class Entity(Base):
    __tablename__ = "entities"
    __table_args__ = (UniqueConstraint("investigation_id", "entity_type", "normalized_value"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id", ondelete="CASCADE"), index=True)
    entity_type: Mapped[EntityType] = mapped_column(SqlEnum(EntityType, native_enum=False))
    value: Mapped[str] = mapped_column(String(2048))
    normalized_value: Mapped[str] = mapped_column(String(2048))
    attributes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    evidence: Mapped[list["Evidence"]] = relationship(
        secondary="entity_evidence", back_populates="entities"
    )


class EntityEvidence(Base):
    __tablename__ = "entity_evidence"

    entity_id: Mapped[int] = mapped_column(
        ForeignKey("entities.id", ondelete="CASCADE"), primary_key=True
    )
    evidence_id: Mapped[int] = mapped_column(
        ForeignKey("evidence.id", ondelete="CASCADE"), primary_key=True
    )


class RelationshipEvidence(Base):
    __tablename__ = "relationship_evidence"

    relationship_id: Mapped[int] = mapped_column(
        ForeignKey("relationships.id", ondelete="CASCADE"), primary_key=True
    )
    evidence_id: Mapped[int] = mapped_column(
        ForeignKey("evidence.id", ondelete="CASCADE"), primary_key=True
    )


class Relationship(Base):
    __tablename__ = "relationships"
    __table_args__ = (
        UniqueConstraint(
            "investigation_id", "source_entity_id", "target_entity_id", "relationship_type"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id", ondelete="CASCADE"), index=True)
    source_entity_id: Mapped[int] = mapped_column(ForeignKey("entities.id", ondelete="CASCADE"))
    target_entity_id: Mapped[int] = mapped_column(ForeignKey("entities.id", ondelete="CASCADE"))
    relationship_type: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    evidence: Mapped[list["Evidence"]] = relationship(
        secondary="relationship_evidence", back_populates="relationships"
    )


class Evidence(Base):
    __tablename__ = "evidence"
    __table_args__ = (
        UniqueConstraint(
            "investigation_id", "source_name", "transform_name", "sha256"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("investigations.id", ondelete="CASCADE"), index=True)
    evidence_class: Mapped[EvidenceClass] = mapped_column(SqlEnum(EvidenceClass, native_enum=False))
    source_name: Mapped[str] = mapped_column(String(255))
    transform_name: Mapped[str] = mapped_column(String(255))
    raw_data: Mapped[str] = mapped_column(Text)
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    relationships: Mapped[list[Relationship]] = relationship(
        secondary="relationship_evidence", back_populates="evidence"
    )
    entities: Mapped[list[Entity]] = relationship(
        secondary="entity_evidence", back_populates="evidence"
    )


class BroadcastPreset(Base):
    """Administrator-managed station URL shared across authenticated operators."""
    __tablename__ = "broadcast_presets"
    channel_id: Mapped[str] = mapped_column(String(48), primary_key=True)
    video_id: Mapped[str] = mapped_column(String(11), nullable=False)
    updated_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
