"""Relational persistence models for investigations and their graph evidence."""

from datetime import datetime, timezone
from enum import Enum

from sqlalchemy import DateTime, Enum as SqlEnum, ForeignKey, String, Text, UniqueConstraint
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
