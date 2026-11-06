"""Read-only intelligence orchestration over existing Monitor observations.

A grouped event is a navigation convenience, never a claim of causality.
No new tables, scheduled tasks, external sources, or AI model calls.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from math import asin, cos, radians, sin, sqrt
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..api.auth import current_user
from ..database import get_db
from ..models import EventObservation, User

router = APIRouter(prefix="/vigilance", tags=["vigilance"], dependencies=[Depends(current_user)])
EARTH_KM = 6371.0088


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dlat, dlon = radians(lat2 - lat1), radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 2 * EARTH_KM * asin(min(1.0, sqrt(a)))


def group_observations(records: list[EventObservation], lat: float, lon: float, radius_km: float) -> list[dict[str, Any]]:
    """Group same-type, nearby, same-date observations without asserting shared cause."""
    groups: dict[tuple[str, str, int, int], dict[str, Any]] = {}
    for record in records:
        if record.latitude is None or record.longitude is None:
            continue  # Unlocated reports cannot be assigned to a geographic watch zone.
        distance = distance_km(lat, lon, record.latitude, record.longitude)
        if distance > radius_km:
            continue
        observed = record.observed_at
        if observed.tzinfo is None:
            observed = observed.replace(tzinfo=timezone.utc)
        # ~11 km latitude buckets for a bounded, clearly tentative map grouping.
        key = (record.event_type, observed.date().isoformat(), round(record.latitude * 10), round(record.longitude * 10))
        group = groups.setdefault(key, {
            "event_type": record.event_type, "date": observed.date().isoformat(),
            "grouping_method": "SAME_TYPE_DATE_APPROX_10KM_CELL",
            "grouping_disclaimer": "Nearby reports may be unrelated; no causal link or independent verification inferred.",
            "observation_ids": [], "sources": [], "observations": [],
            "nearest_km": round(distance, 1),
        })
        group["nearest_km"] = min(group["nearest_km"], round(distance, 1))
        group["observation_ids"].append(record.id)
        if record.source_id not in group["sources"]:
            group["sources"].append(record.source_id)
        group["observations"].append({
            "id": record.id, "label": record.label, "source_id": record.source_id,
            "source_reference": record.source_reference, "observed_at": observed.isoformat(),
            "retrieved_at": record.retrieved_at.isoformat(),
            "verification_state": record.verification_state.value,
            "freshness_state": record.freshness_state.value,
            "severity": record.severity, "distance_km": round(distance, 1),
        })
    results = list(groups.values())
    for group in results:
        group["observations"].sort(key=lambda item: item["observed_at"], reverse=True)
        group["signal_brief"] = {
            "known": [f"{item['label']} (reported by {item['source_id']})" for item in group["observations"][:5]],
            "unknown": [
                "Reports have not been independently verified by this orchestration service.",
                "Proximity and timing do not establish common cause.",
            ],
            "suggested_checks": [
                "Open the original source and check its latest update.",
                "Review freshness and verification labels before taking action.",
            ],
            "source_observation_ids": group["observation_ids"],
            "method": "DETERMINISTIC_SOURCE_LINKED_V1",
        }
    return sorted(results, key=lambda group: (group["date"], -group["nearest_km"]), reverse=True)


@router.get("/signals")
def watch_zone_signals(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    radius_km: float = Query(40, ge=1, le=200),
    days: int = Query(30, ge=1, le=90),
    session: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    # Read existing source-normalized events; no fetch, writes or new integrations.
    records = session.scalars(
        select(EventObservation)
        .where(EventObservation.observed_at >= now - timedelta(days=days))
        .order_by(EventObservation.observed_at.desc())
        .limit(1000)
    ).all()
    groups = group_observations(records, lat, lon, radius_km)
    return {
        "zone": {"lat": lat, "lon": lon, "radius_km": radius_km, "saved": False},
        "retrieved_at": now.isoformat(), "scanned": len(records),
        "events": groups[:100], "truncated": len(groups) > 100 or len(records) == 1000,
        "disclaimer": "Read-only, session-defined Watch Zone. Cached observations only. No background monitoring, alert delivery or automated source refresh.",
    }
