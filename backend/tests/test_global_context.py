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


@pytest.mark.asyncio
async def test_context_preserves_available_metrics_when_one_indicator_fails(monkeypatch):
    async def fake_fetch(_client, _country_code, indicator):
        if indicator == "NY.GDP.MKTP.CD":
            raise RuntimeError("upstream indicator timeout")
        return ("United States", 2025, 42.0)

    monkeypatch.setattr(global_context, "_fetch_indicator", fake_fetch)
    result = await global_context.get_country_context("US")
    assert result["metrics"]["population"]["value"] == 42.0
    assert result["metrics"]["gdp_usd"]["value"] is None
    assert result["metrics"]["gdp_usd"]["freshness"] == "UNKNOWN"
    assert result["provenance"]["unavailable_indicators"] == 1


@pytest.mark.asyncio
async def test_context_fails_clearly_when_all_indicators_fail(monkeypatch):
    async def fake_fetch(_client, _country_code, _indicator):
        raise RuntimeError("upstream unavailable")

    monkeypatch.setattr(global_context, "_fetch_indicator", fake_fetch)
    with pytest.raises(global_context.WorldBankContextError, match="did not respond"):
        await global_context.get_country_context("US")
