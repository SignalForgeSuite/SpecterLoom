import pytest

from app.services import global_context


def test_statistical_freshness_never_claims_live():
    assert global_context._freshness(2026, 2026) == "RECENT_STATISTICAL"
    assert global_context._freshness(2023, 2026) == "AGING_STATISTICAL"
    assert global_context._freshness(2019, 2026) == "STALE_STATISTICAL"
    assert global_context._freshness(None, 2026) == "UNKNOWN"


@pytest.mark.asyncio
async def test_country_context_normalizes_provenance_and_metrics(monkeypatch):
    async def fake_fetch(_client, country_code, indicator):
        assert country_code == "US"
        values = {
            "SP.POP.TOTL": ("United States", 2025, 341_000_000),
            "NY.GDP.MKTP.CD": ("United States", 2025, 29_000_000_000_000),
        }
        return values.get(indicator, ("United States", 2024, 42.0))

    monkeypatch.setattr(global_context, "_fetch_indicator", fake_fetch)
    result = await global_context.get_country_context("us")

    assert result["country_code"] == "US"
    assert result["country_name"] == "United States"
    assert result["source"] == "World Bank Open Data"
    assert result["truth_semantics"] == "STATISTICAL CONTEXT · NOT LIVE OBSERVATION"
    assert result["provenance"]["provider"] == "World Bank"
    assert result["metrics"]["population"]["value"] == 341_000_000
    assert result["metrics"]["population"]["observation_year"] == 2025
