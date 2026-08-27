"""Stable, UI-safe source failure classification.

Adapters raise their native exceptions so callers and tests retain useful
semantics.  This module supplies the normalized diagnostic stored in feed
health without leaking tracebacks or conflating upstream and database errors.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from enum import StrEnum

import httpx
from sqlalchemy.exc import OperationalError


class SourceErrorCategory(StrEnum):
    NETWORK = "NETWORK"
    TIMEOUT = "TIMEOUT"
    UPSTREAM_4XX = "UPSTREAM_4XX"
    UPSTREAM_5XX = "UPSTREAM_5XX"
    RATE_LIMIT = "RATE_LIMIT"
    AUTH_FAILURE = "AUTH_FAILURE"
    PAYLOAD_INVALID = "PAYLOAD_INVALID"
    PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE"
    LOCAL_PERSISTENCE_LOCK = "LOCAL_PERSISTENCE_LOCK"
    LOCAL_PERSISTENCE_ERROR = "LOCAL_PERSISTENCE_ERROR"
    PARTIAL_COVERAGE = "PARTIAL_COVERAGE"


@dataclass(frozen=True)
class SourceError:
    source_id: str
    category: SourceErrorCategory
    message: str
    retryable: bool
    timestamp: datetime

    def display(self) -> str:
        return f"{self.category.value} · {self.message}"[:500]


def classify_source_error(source_id: str, error: Exception) -> SourceError:
    category = SourceErrorCategory.PAYLOAD_INVALID
    retryable = False
    message = str(error).replace("\n", " ").strip() or error.__class__.__name__
    if isinstance(error, httpx.TimeoutException):
        category, retryable = SourceErrorCategory.TIMEOUT, True
    elif isinstance(error, httpx.TransportError):
        # RemoteProtocolError ("server disconnected without sending a
        # response") is a transport failure, not evidence of a bad payload.
        category, retryable = SourceErrorCategory.NETWORK, True
    elif isinstance(error, httpx.HTTPStatusError):
        status = error.response.status_code
        if status == 429:
            category, retryable = SourceErrorCategory.RATE_LIMIT, True
        elif status in {401, 403}:
            category = SourceErrorCategory.AUTH_FAILURE
        elif status >= 500:
            category, retryable = SourceErrorCategory.UPSTREAM_5XX, True
        else:
            category = SourceErrorCategory.UPSTREAM_4XX
        message = f"HTTP {status} from upstream provider"
    elif isinstance(error, OperationalError):
        locked = "locked" in str(error).lower()
        category = SourceErrorCategory.LOCAL_PERSISTENCE_LOCK if locked else SourceErrorCategory.LOCAL_PERSISTENCE_ERROR
        retryable = locked
        message = "SQLite write lock persisted after bounded retries" if locked else "Local persistence operation failed"
    elif "size limit" in message.lower() or "record limit" in message.lower():
        category = SourceErrorCategory.PAYLOAD_TOO_LARGE
    return SourceError(source_id, category, message[:300], retryable, datetime.now(timezone.utc))
