"""Bounded crt.sh Certificate Transparency transform with persisted provenance.

Fallback source: none. crt.sh remains the sole JSON source so provenance and
record semantics stay explicit rather than silently mixing incompatible feeds.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from .dns_adapter import normalize_domain

CT_URL = "https://crt.sh/"
LOGGER = logging.getLogger(__name__)


class CTAdapterError(Exception):
    """A public CT service response could not be safely processed."""


class CTTimeoutError(CTAdapterError):
    pass


class CTRateLimitError(CTAdapterError):
    pass


class CTValidationError(CTAdapterError):
    pass


class CTSourceUnavailableError(CTAdapterError):
    """The primary CT source did not recover within the bounded retry policy."""

    code = "CT_SOURCE_UNAVAILABLE"

    def __init__(self, *, attempts: int, last_http_status: int | None, timed_out: bool) -> None:
        self.attempts = attempts
        self.last_http_status = last_http_status
        self.timed_out = timed_out
        super().__init__(f"{self.code}: crt.sh unavailable after {attempts} attempts")

    def detail(self) -> dict[str, str | int | bool | None]:
        return {
            "code": self.code,
            "message": "Certificate Transparency source is temporarily unavailable",
            "source_name": "crt.sh",
            "attempts_made": self.attempts,
            "last_http_status": self.last_http_status,
            "timeout": self.timed_out,
        }


class CTAdapter:
    transform_name = "CTAdapter"
    source_name = "crt.sh"
    max_records = 500
    max_attempts = 3
    retryable_statuses = frozenset({429, 502, 503, 504})
    backoff_seconds = (1.0, 2.0)

    def __init__(self, client: httpx.Client | None = None, *, sleep=time.sleep) -> None:
        self._sleep = sleep
        self.client = client or httpx.Client(
            # Application retries are deliberate and observable; transport retries
            # are disabled so the three-attempt ceiling is exact.
            transport=httpx.HTTPTransport(retries=0),
            timeout=httpx.Timeout(10.0, connect=4.0, read=8.0, write=4.0, pool=4.0),
            headers={"User-Agent": "SpecterLoom/0.1 CT evidence collector"},
        )

    def fetch(self, domain: str) -> tuple[list[dict[str, Any]], int, bool, int]:
        domain = normalize_domain(domain)
        response: httpx.Response | None = None
        last_status: int | None = None
        timed_out = False
        for attempt in range(1, self.max_attempts + 1):
            LOGGER.info("CT source request source=crt.sh attempt=%d/%d", attempt, self.max_attempts)
            try:
                response = self.client.get(CT_URL, params={"q": f"%.{domain}", "output": "json"})
            except httpx.TimeoutException:
                timed_out = True
                LOGGER.warning("CT source timeout source=crt.sh attempt=%d/%d", attempt, self.max_attempts)
                if attempt == self.max_attempts:
                    break
                self._sleep(self.backoff_seconds[attempt - 1])
                continue
            except httpx.HTTPError as exc:
                LOGGER.warning("CT source request error source=crt.sh attempt=%d", attempt)
                raise CTAdapterError("Certificate Transparency service unavailable") from exc

            last_status = response.status_code
            LOGGER.info("CT source response source=crt.sh attempt=%d status=%d", attempt, last_status)
            if last_status == 200:
                if attempt > 1:
                    LOGGER.info("CT source retry succeeded source=crt.sh attempt=%d", attempt)
                break
            if last_status not in self.retryable_statuses:
                raise CTAdapterError(f"Certificate Transparency service returned HTTP {last_status}")
            if attempt == self.max_attempts:
                break
            self._sleep(self._retry_delay(response, attempt))
        else:  # pragma: no cover - the fixed range always exits by break/return
            raise AssertionError("unreachable retry state")

        if response is None or response.status_code != 200:
            LOGGER.error(
                "CT source unavailable source=crt.sh attempts=%d status=%s timeout=%s",
                self.max_attempts,
                last_status,
                timed_out,
            )
            raise CTSourceUnavailableError(
                attempts=self.max_attempts,
                last_http_status=last_status,
                timed_out=timed_out,
            )
        try:
            payload = response.json()
        except (ValueError, json.JSONDecodeError) as exc:
            raise CTAdapterError("Certificate Transparency service returned malformed JSON") from exc
        if not isinstance(payload, list) or any(not isinstance(item, dict) for item in payload):
            raise CTAdapterError("Certificate Transparency response is not a record list")
        total = len(payload)
        return payload[: self.max_records], response.status_code, total > self.max_records, total

    def _retry_delay(self, response: httpx.Response, attempt: int) -> float:
        default = self.backoff_seconds[attempt - 1]
        if response.status_code != 429:
            return default
        retry_after = response.headers.get("Retry-After")
        if not retry_after:
            return default
        try:
            delay = float(retry_after)
        except ValueError:
            try:
                retry_at = parsedate_to_datetime(retry_after)
                if retry_at.tzinfo is None:
                    retry_at = retry_at.replace(tzinfo=timezone.utc)
                delay = (retry_at - datetime.now(timezone.utc)).total_seconds()
            except (TypeError, ValueError, OverflowError):
                return default
        # Never let an upstream header turn an operator-driven transform into a
        # long-running request.
        return min(max(delay, 0.0), 3.0)

    @staticmethod
    def names(record: dict[str, Any], domain: str) -> set[str]:
        found: set[str] = set()
        for field in ("common_name", "name_value"):
            value = record.get(field)
            if not isinstance(value, str):
                continue
            for raw_name in value.splitlines():
                candidate = raw_name.strip().lower().removesuffix(".")
                if candidate.startswith("*."):
                    candidate = candidate[2:]
                try:
                    candidate = normalize_domain(candidate)
                except ValueError:
                    continue
                if candidate == domain or candidate.endswith(f".{domain}"):
                    found.add(candidate)
        return found

    @staticmethod
    def certificate_value(record: dict[str, Any]) -> str:
        identifier = record.get("id")
        if identifier is None or isinstance(identifier, (dict, list, bool)) or not str(identifier).strip():
            canonical = json.dumps(record, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
            identifier = "sha256:" + hashlib.sha256(canonical.encode()).hexdigest()
        return f"crt.sh:{identifier}"

    def run(self, session: Session, investigation: models.Investigation, entity: models.Entity):
        if entity.entity_type != models.EntityType.DOMAIN:
            raise CTValidationError("CT supports DOMAIN entities only")
        domain = normalize_domain(entity.normalized_value)
        records, status, truncated, total = self.fetch(domain)
        entities: list[models.Entity] = [entity]
        relationships: list[models.Relationship] = []
        evidence_items: list[models.Evidence] = []
        retrieved_at = datetime.now(timezone.utc).isoformat()
        for record in records:
            observed = self.names(record, domain)
            if not observed:
                continue
            certificate = self._entity(session, investigation.id, models.EntityType.CERTIFICATE, self.certificate_value(record))
            entities.append(certificate)
            supported = [self._relationship(session, investigation.id, entity, certificate, "HAS_CERTIFICATE")]
            for hostname in sorted(observed):
                host = self._entity(session, investigation.id, models.EntityType.HOST, hostname)
                entities.append(host)
                supported.append(self._relationship(session, investigation.id, certificate, host, "COVERS_HOST"))
                if hostname != domain:
                    supported.append(self._relationship(session, investigation.id, entity, host, "HAS_SUBDOMAIN"))
            evidence = self._evidence(session, investigation.id, domain, record, status, retrieved_at)
            for relationship in supported:
                if evidence not in relationship.evidence:
                    relationship.evidence.append(evidence)
            relationships.extend(supported)
            evidence_items.append(evidence)
        investigation.updated_at = models.utc_now()
        session.commit()
        unique = lambda values: list({value.id: value for value in values}.values())
        return unique(entities), unique(relationships), unique(evidence_items), {"truncated": truncated, "returned_records": len(records), "total_records": total, "record_cap": self.max_records}

    @staticmethod
    def _entity(session, investigation_id, entity_type, value):
        normalized = value.lower().removesuffix(".")
        item = session.scalar(select(models.Entity).where(models.Entity.investigation_id == investigation_id, models.Entity.entity_type == entity_type, models.Entity.normalized_value == normalized))
        if item is None:
            item = models.Entity(investigation_id=investigation_id, entity_type=entity_type, value=normalized, normalized_value=normalized)
            session.add(item); session.flush()
        return item

    @staticmethod
    def _relationship(session, investigation_id, source, target, kind):
        item = session.scalar(select(models.Relationship).where(models.Relationship.investigation_id == investigation_id, models.Relationship.source_entity_id == source.id, models.Relationship.target_entity_id == target.id, models.Relationship.relationship_type == kind))
        if item is None:
            item = models.Relationship(investigation_id=investigation_id, source_entity_id=source.id, target_entity_id=target.id, relationship_type=kind)
            session.add(item); session.flush()
        return item

    def _evidence(self, session, investigation_id, domain, record, status, retrieved_at):
        record_id = self.certificate_value(record)
        existing = list(session.scalars(select(models.Evidence).where(models.Evidence.investigation_id == investigation_id, models.Evidence.source_name == self.source_name, models.Evidence.transform_name == self.transform_name)))
        for item in existing:
            try:
                data = json.loads(item.raw_data)
                if data.get("queried_domain") == domain and data.get("returned_record_identifier") == record_id and data.get("raw_source_record") == record:
                    return item
            except (ValueError, TypeError):
                continue
        raw_data = json.dumps({"ct_source": CT_URL, "http_status": status, "queried_domain": domain, "raw_source_record": record, "retrieval_timestamp": retrieved_at, "returned_record_identifier": record_id}, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        digest = hashlib.sha256(raw_data.encode()).hexdigest()
        item = models.Evidence(investigation_id=investigation_id, evidence_class=models.EvidenceClass.FACT, source_name=self.source_name, transform_name=self.transform_name, raw_data=raw_data, sha256=digest)
        session.add(item); session.flush()
        return item
