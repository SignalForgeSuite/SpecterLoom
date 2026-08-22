"""Validated resilient-core contracts; no source-specific behavior belongs here."""
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .models import FeedHealthState, FreshnessState, VerificationState


class EventObservationInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    event_type: str = Field(min_length=1, max_length=128)
    entity_type: str | None = Field(default=None, max_length=128)
    label: str = Field(min_length=1, max_length=512)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    geometry: dict[str, Any] | None = None
    observed_at: datetime
    source_updated_at: datetime | None = None
    retrieved_at: datetime
    first_observed: datetime
    last_observed: datetime
    source_id: str = Field(min_length=1, max_length=255)
    source_record_id: str = Field(min_length=1, max_length=512)
    source_reference: str | None = Field(default=None, max_length=4096)
    confidence: float | None = Field(default=None, ge=0, le=1)
    verification_state: VerificationState = VerificationState.UNVERIFIED
    freshness_state: FreshnessState = FreshnessState.UNKNOWN
    severity: str | None = Field(default=None, max_length=64)
    status: str | None = Field(default=None, max_length=64)
    properties: dict[str, Any] = Field(default_factory=dict)
    raw_evidence_ref: str | None = Field(default=None, max_length=4096)
    evidence_hash: str | None = Field(default=None, pattern=r"^[a-fA-F0-9]{64,128}$")
    tags: list[str] = Field(default_factory=list, max_length=100)
    case_links: list[int] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def validate_timeline_and_coordinates(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be supplied together")
        if self.first_observed > self.last_observed:
            raise ValueError("first_observed must not follow last_observed")
        return self


class FeedHealthSnapshot(BaseModel):
    source_id: str
    status: FeedHealthState = FeedHealthState.UNKNOWN
    last_attempt_at: datetime | None = None
    last_success_at: datetime | None = None
    last_failure_at: datetime | None = None
    consecutive_failures: int = Field(default=0, ge=0)
    last_error: str | None = None
