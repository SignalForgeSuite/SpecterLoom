"""Validated request and response representations for the API."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .models import EntityType, EvidenceClass, InvestigationStatus


class InvestigationCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=255)
    target: str = Field(min_length=1, max_length=2048)


class InvestigationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    description: str | None
    target: str
    status: InvestigationStatus
    created_at: datetime
    updated_at: datetime


class InvestigationUpdate(BaseModel):
    """Explicit allowlist of case-file metadata that operators may change."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=10000)
    status: InvestigationStatus | None = None

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, value: str | None) -> str | None:
        if value is not None and not value:
            raise ValueError("Case name must not be empty")
        return value


class EntityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    investigation_id: int
    entity_type: EntityType
    value: str
    normalized_value: str
    attributes: str | None
    created_at: datetime


class RelationshipRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    investigation_id: int
    source_entity_id: int
    target_entity_id: int
    relationship_type: str
    created_at: datetime


class EvidenceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    investigation_id: int
    evidence_class: EvidenceClass
    source_name: str
    transform_name: str
    raw_data: str
    sha256: str
    created_at: datetime


class InvestigationDetail(BaseModel):
    investigation: InvestigationRead
    entities: list[EntityRead]
    relationships: list[RelationshipRead]
    evidence: list[EvidenceRead]


class ObservationHandoffCreate(BaseModel):
    """Explicit operator request to preserve a monitor observation in a case."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    investigation_id: int | None = Field(default=None, ge=1)
    new_investigation: InvestigationCreate | None = None

    @field_validator("new_investigation")
    @classmethod
    def require_one_target(cls, value: InvestigationCreate | None, info):
        if value is not None and info.data.get("investigation_id") is not None:
            raise ValueError("Choose an existing investigation or create a new one, not both")
        return value


class ObservationHandoffRead(BaseModel):
    investigation: InvestigationRead
    entity: EntityRead
    source_entity: EntityRead
    relationship: RelationshipRead
    evidence: EvidenceRead
    reused: bool
    message: str


class ImageIngestResponse(BaseModel):
    investigation_id: int
    entity: EntityRead
    evidence: EvidenceRead
    relationships: list[RelationshipRead]
    facts: dict[str, object]
    reused: bool


class DNSTransformRequest(BaseModel):
    domain: str = Field(min_length=1, max_length=253)
    entity_id: int | None = Field(default=None, ge=1)

    @field_validator("domain")
    @classmethod
    def validate_domain(cls, value: str) -> str:
        from .services.dns_adapter import normalize_domain

        return normalize_domain(value)


class DNSTransformResponse(BaseModel):
    investigation_id: int
    transform: str
    target: str
    entities: list[EntityRead]
    relationships: list[RelationshipRead]
    evidence: list[EvidenceRead]


class RDAPTransformRequest(BaseModel):
    entity_id: int = Field(ge=1)


class RDAPTransformResponse(DNSTransformResponse):
    """RDAP uses the established transform result envelope."""


class CTTransformRequest(BaseModel):
    entity_id: int = Field(ge=1)


class CTTransformResponse(DNSTransformResponse):
    """Certificate Transparency uses the established transform result envelope."""

    metadata: dict[str, int | bool]


class GeocodeTransformRequest(BaseModel):
    entity_id: int = Field(ge=1)


class GeocodeCandidate(BaseModel):
    display_name: str
    osm_type: str | None = None
    osm_id: int | None = None


class GeocodeTransformResponse(DNSTransformResponse):
    status: str
    message: str | None = None
    candidates: list[GeocodeCandidate] = Field(default_factory=list)


class ContactEntityCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    entity_type: EntityType
    value: str = Field(min_length=1, max_length=2048)
    source_name: str = Field(min_length=1, max_length=255)
    source_reference: str = Field(min_length=1, max_length=4096)
    raw_observation: str | None = Field(default=None, max_length=10000)
    evidence_class: EvidenceClass = EvidenceClass.OBSERVATION
    observed_at: datetime | None = None

    @field_validator("entity_type")
    @classmethod
    def contact_type_only(cls, value: EntityType) -> EntityType:
        if value not in {EntityType.PERSON, EntityType.EMAIL, EntityType.PHONE, EntityType.USERNAME}:
            raise ValueError("Contact ingestion supports PERSON, EMAIL, PHONE, or USERNAME")
        return value

    @field_validator("evidence_class")
    @classmethod
    def direct_evidence_only(cls, value: EvidenceClass) -> EvidenceClass:
        if value not in {EvidenceClass.FACT, EvidenceClass.OBSERVATION}:
            raise ValueError("Contact evidence must be FACT or OBSERVATION")
        return value


class ContactEntityResponse(BaseModel):
    investigation_id: int
    entity: EntityRead
    evidence: EvidenceRead
    reused: bool


class ManualEntityCreate(BaseModel):
    """Operator observations limited to the location-aware entity allowlist."""

    model_config = ConfigDict(str_strip_whitespace=True)
    entity_type: EntityType
    value: str = Field(min_length=1, max_length=2048)
    source_name: str = Field(default="Manual Investigation Entry", min_length=1, max_length=255)
    source_reference: str | None = Field(default=None, max_length=4096)
    notes: str | None = Field(default=None, max_length=10000)

    @field_validator("entity_type")
    @classmethod
    def manual_type_only(cls, value: EntityType) -> EntityType:
        if value not in {EntityType.BUSINESS, EntityType.ADDRESS, EntityType.PLACE}:
            raise ValueError("Manual entity ingestion supports BUSINESS, ADDRESS, or PLACE")
        return value


class ManualEntityResponse(BaseModel):
    investigation_id: int
    entity: EntityRead
    evidence: EvidenceRead
    reused: bool


class EmailDomainTransformRequest(BaseModel):
    entity_id: int = Field(ge=1)


class HealthResponse(BaseModel):
    status: str
    app: str
    database: str
