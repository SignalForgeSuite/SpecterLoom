"""Contract all future external source adapters must implement."""
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Iterable

from ..domain import EventObservationInput, FeedHealthSnapshot
from ..models import FreshnessState


@dataclass(frozen=True)
class SourceMetadata:
    id: str
    name: str
    source_type: str
    version: str
    license: str
    attribution: str
    geography: str
    requires_credentials: bool
    supports_history: bool
    supports_live: bool
    supports_offline_cache: bool
    poll_interval: timedelta
    rate_limit: str | None = None


class SourceAdapter(ABC):
    metadata: SourceMetadata

    @abstractmethod
    async def health_check(self) -> FeedHealthSnapshot: ...
    @abstractmethod
    async def fetch(self, **query: Any) -> Iterable[Any]: ...
    @abstractmethod
    def normalize(self, record: Any) -> EventObservationInput: ...
    @abstractmethod
    def validate(self, observation: EventObservationInput) -> EventObservationInput: ...
    @abstractmethod
    def deduplicate(self, observations: Iterable[EventObservationInput]) -> list[EventObservationInput]: ...

    def get_attribution(self) -> str: return self.metadata.attribution
    @abstractmethod
    def get_freshness(self, observation: EventObservationInput) -> FreshnessState: ...
    def get_license_info(self) -> str: return self.metadata.license
