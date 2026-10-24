"""World Bank-backed country context normalization for SpecterLoom."""

from __future__ import annotations

import asyncio

from datetime import datetime, timezone
from typing import Any

import httpx

WORLD_BANK_BASE = "https://api.worldbank.org/v2"

INDICATORS: dict[str, tuple[str, str]] = {
    "population": ("SP.POP.TOTL", "people"),
    "gdp_usd": ("NY.GDP.MKTP.CD", "current USD"),
    "gdp_per_capita_usd": ("NY.GDP.PCAP.CD", "current USD"),
    "gdp_growth_percent": ("NY.GDP.MKTP.KD.ZG", "percent"),
    "urban_population_percent": ("SP.URB.TOTL.IN.ZS", "percent"),
    "internet_users_percent": ("IT.NET.USER.ZS", "percent"),
    "life_expectancy_years": ("SP.DYN.LE00.IN", "years"),
    "unemployment_percent": ("SL.UEM.TOTL.ZS", "percent"),
}


class WorldBankContextError(RuntimeError):
    pass


async def _fetch_indicator(client: httpx.AsyncClient, country_code: str, indicator: str) -> tuple[str, int, float] | None:
    response = await client.get(
        f"{WORLD_BANK_BASE}/country/{country_code}/indicator/{indicator}",
        params={"format": "json", "per_page": 100, "mrnev": 12},
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        return None
    for row in payload[1]:
        if isinstance(row, dict) and row.get("value") is not None:
            country = row.get("country") if isinstance(row.get("country"), dict) else {}
            country_name = str(country.get("value") or country_code.upper())
            try:
                year = int(row["date"])
                value = float(row["value"])
            except (KeyError, TypeError, ValueError):
                continue
            return country_name, year, value
    return None


def _freshness(year: int | None, current_year: int) -> str:
    if year is None:
        return "UNKNOWN"
    age = max(0, current_year - year)
    if age <= 2:
        return "RECENT_STATISTICAL"
    if age <= 5:
        return "AGING_STATISTICAL"
    return "STALE_STATISTICAL"


async def get_country_context(country_code: str) -> dict[str, Any]:
    code = country_code.strip().upper()
    if len(code) not in {2, 3} or not code.isalpha():
        raise ValueError("Country code must be a 2- or 3-letter ISO-style code.")

    retrieved_at = datetime.now(timezone.utc)
    metrics: dict[str, dict[str, Any]] = {}
    country_name = code

    # Independent indicators are fetched concurrently, not serially. One timeout
    # must never throw away already available, source-backed observations.
    timeout = httpx.Timeout(9.0, connect=4.0)
    try:
        async with httpx.AsyncClient(timeout=timeout, headers={"User-Agent": "SpecterLoom/0.2"}) as client:
            entries = list(INDICATORS.items())
            results = await asyncio.gather(
                *(_fetch_indicator(client, code, indicator) for _, (indicator, _) in entries),
                return_exceptions=True,
            )
    except httpx.HTTPError as exc:
        raise WorldBankContextError("World Bank is currently unavailable.") from exc

    failed_indicators = 0
    for (key, (indicator, unit)), result in zip(entries, results):
        if isinstance(result, BaseException):
            failed_indicators += 1
            result = None
        if result is None:
            metrics[key] = {
                "indicator": indicator,
                "value": None,
                "unit": unit,
                "observation_year": None,
                "freshness": "UNKNOWN",
            }
            continue
        row_country, year, value = result
        country_name = row_country or country_name
        metrics[key] = {
            "indicator": indicator,
            "value": value,
            "unit": unit,
            "observation_year": year,
            "freshness": _freshness(year, retrieved_at.year),
        }
    if failed_indicators == len(entries):
        raise WorldBankContextError("World Bank indicator requests did not respond. Please retry.")

    if not any(metric["value"] is not None for metric in metrics.values()):
        raise WorldBankContextError("No World Bank context metrics were available for that country code.")

    observation_years = [metric["observation_year"] for metric in metrics.values() if metric["observation_year"] is not None]
    latest_observation_year = max(observation_years) if observation_years else None

    return {
        "country_code": code,
        "country_name": country_name,
        "source": "World Bank Open Data",
        "source_url": f"https://api.worldbank.org/v2/country/{code}",
        "retrieved_at": retrieved_at.isoformat(),
        "latest_observation_year": latest_observation_year,
        "freshness": _freshness(latest_observation_year, retrieved_at.year),
        "truth_semantics": "STATISTICAL CONTEXT · NOT LIVE OBSERVATION",
        "provenance": {
            "provider": "World Bank",
            "api_version": "v2",
            "authentication": "none",
            "method": "latest non-null observation per indicator",
            "unavailable_indicators": failed_indicators,
        },
        "metrics": metrics,
    }


async def get_country_trend(country_code: str, metric_key: str) -> dict[str, Any]:
    """One World Bank indicator, chronological series. No synthetic interpolation."""
    code = country_code.strip().upper()
    if len(code) not in (2, 3) or not code.isalpha():
        raise ValueError("Country code must be a 2- or 3-letter ISO-style code.")
    if metric_key not in INDICATORS:
        raise ValueError("Unsupported World Bank indicator.")
    indicator, unit = INDICATORS[metric_key]
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=5.0),
            headers={"User-Agent": "SpecterLoom/0.2"},
        ) as client:
            response = await client.get(
                f"{WORLD_BANK_BASE}/country/{code}/indicator/{indicator}",
                params={"format": "json", "date": "2010:2026", "per_page": 100},
            )
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        raise WorldBankContextError("World Bank trend request unavailable; retry later.") from exc
    rows = payload[1] if isinstance(payload, list) and len(payload) > 1 and isinstance(payload[1], list) else []
    points: list[dict[str, Any]] = []
    country_name = code
    for row in rows:
        if not isinstance(row, dict) or row.get("value") is None:
            continue
        try:
            year = int(row["date"])
            value = float(row["value"])
        except (KeyError, ValueError, TypeError):
            continue
        country = row.get("country")
        if isinstance(country, dict):
            country_name = str(country.get("value") or country_name)
        points.append({"year": year, "value": value})
    points.sort(key=lambda point: point["year"])
    return {
        "country_code": code,
        "country_name": country_name,
        "metric_key": metric_key,
        "indicator": indicator,
        "unit": unit,
        "points": points,
        "source": "World Bank Open Data",
        "source_url": f"{WORLD_BANK_BASE}/country/{code}/indicator/{indicator}?format=json",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "truth_semantics": "HISTORICAL STATISTICAL SERIES · NOT LIVE OBSERVATION",
    }
