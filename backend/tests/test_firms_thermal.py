import asyncio
import csv
import io
from datetime import datetime, timezone

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

import app.adapters.firms_thermal as firms_module
from app.adapters.firms_thermal import (
    FIRMS_DAY_RANGE, FIRMS_DATASET, GLOBAL_CHUNKS, MAX_SUBDIVISION_DEPTH,
    GeographicChunk, FirmsThermalAdapter,
)
from app.database import Base, build_engine
from app.models import CacheState, EventObservation, FeedHealth, FeedHealthState
from app.services.firms_thermal import refresh_firms

HEADER = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,bright_ti5,frp,daynight\n"
ROW = "34.1234,-118.1234,341.2,0.4,0.5,2026-08-24,0715,N,VIIRS,n,295.4,12.8,D\n"
CSV = HEADER + ROW


def client(handler=None):
    handler = handler or (lambda request: httpx.Response(200, text=CSV, headers={"content-type": "text/csv"}))
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def csv_row(text):
    yield from csv.DictReader(io.StringIO(text))


def test_valid_record_normalizes_real_fields_and_truth_semantics():
    item = FirmsThermalAdapter(map_key="test").normalize(next(csv_row(CSV)))
    assert item.event_type == "THERMAL_DETECTION" and item.verification_state.value == "SOURCE_REPORTED"
    assert (item.latitude, item.longitude) == (34.1234, -118.1234)
    assert item.observed_at == datetime(2026, 8, 24, 7, 15, tzinfo=timezone.utc)
    assert item.properties["confidence"] == "n" and item.confidence is None
    assert item.properties["satellite"] == "N" and item.properties["instrument"] == "VIIRS"
    assert item.properties["dataset"] == FIRMS_DATASET
    assert item.source_id == "nasa-firms" and len(item.source_record_id) == 64 and len(item.evidence_hash) == 64


def test_bounded_global_24_hour_requests_avoid_world_query_and_merge_deduplicates():
    requested = []

    def handler(request):
        requested.append(str(request.url))
        return httpx.Response(200, text=CSV)

    async def run():
        transport = client(handler)
        adapter = FirmsThermalAdapter(client=transport, map_key="secret")
        rows = await adapter.fetch()
        normalized = adapter.deduplicate(adapter.normalize(row) for row in rows)
        await transport.aclose()
        assert len(normalized) == 1
        assert adapter.last_fetch_report.complete

    asyncio.run(run())
    assert len(requested) == len(GLOBAL_CHUNKS)
    assert all("/world/" not in url and url.endswith(f"/{FIRMS_DAY_RANGE}") for url in requested)
    assert all(f"/{FIRMS_DATASET}/" in url for url in requested)
    assert {url.split(f"/{FIRMS_DATASET}/", 1)[1].rsplit("/", 1)[0] for url in requested} == {chunk.area for chunk in GLOBAL_CHUNKS}


def test_oversized_partition_subdivides_with_limit_still_enforced(monkeypatch):
    monkeypatch.setattr(firms_module, "MAX_RESPONSE_BYTES", 256)
    calls = []

    def handler(request):
        area = str(request.url).split(f"/{FIRMS_DATASET}/", 1)[1].rsplit("/", 1)[0]
        calls.append(area)
        # Force only the first root to subdivide; its four children fit.
        return httpx.Response(200, text=(HEADER + ROW * 10) if area == GLOBAL_CHUNKS[0].area else CSV)

    async def run():
        transport = client(handler)
        adapter = FirmsThermalAdapter(client=transport, map_key="x")
        await adapter.fetch()
        await transport.aclose()
        assert adapter.last_fetch_report.complete
        assert adapter.last_fetch_report.subdivided_chunks == 4
        assert len(adapter.last_fetch_report.successful_chunks) == len(GLOBAL_CHUNKS) + 3
        assert not any(GLOBAL_CHUNKS[0].label in failure for failure in adapter.last_fetch_report.failed_chunks)

    asyncio.run(run())
    assert GLOBAL_CHUNKS[0].area in calls
    assert all(child.area in calls for child in GLOBAL_CHUNKS[0].subdivide())
    assert len(calls) == len(GLOBAL_CHUNKS) + 4


def test_subdivision_is_bounded_and_reports_partial(monkeypatch):
    monkeypatch.setattr(firms_module, "MAX_RESPONSE_BYTES", 256)
    calls = 0

    def handler(request):
        nonlocal calls
        calls += 1
        area = str(request.url).split(f"/{FIRMS_DATASET}/", 1)[1].rsplit("/", 1)[0]
        west, _, east, _ = (float(value) for value in area.split(","))
        if west >= -180 and east <= -120:
            return httpx.Response(200, content=b"x" * 257)
        return httpx.Response(200, text=HEADER)

    async def run():
        transport = client(handler)
        adapter = FirmsThermalAdapter(client=transport, map_key="x")
        await adapter.fetch()
        await transport.aclose()
        assert not adapter.last_fetch_report.complete
        assert adapter.last_fetch_report.failed_chunks

    asyncio.run(run())
    maximum_tree_requests = sum(4 ** depth for depth in range(MAX_SUBDIVISION_DEPTH + 1))
    assert calls <= (len(GLOBAL_CHUNKS) - 1) + maximum_tree_requests


def test_nested_subdivision_and_one_terminal_child_report_only_leaf(monkeypatch):
    monkeypatch.setattr(firms_module, "MAX_RESPONSE_BYTES", 256)
    root = GLOBAL_CHUNKS[0]
    nested = root.subdivide()[0]

    def handler(request):
        area = str(request.url).split(f"/{FIRMS_DATASET}/", 1)[1].rsplit("/", 1)[0]
        if area in {root.area, nested.area}:
            return httpx.Response(200, content=b"x" * 257)
        return httpx.Response(200, text=CSV)

    async def run():
        transport = client(handler)
        adapter = FirmsThermalAdapter(client=transport, map_key="x")
        await adapter.fetch()
        await transport.aclose()
        assert adapter.last_fetch_report.complete
        assert adapter.last_fetch_report.subdivided_chunks == 8
        assert not adapter.last_fetch_report.failed_chunks

    asyncio.run(run())


def test_minimum_span_stops_subdivision(monkeypatch):
    monkeypatch.setattr(firms_module, "MAX_RESPONSE_BYTES", 1)
    monkeypatch.setattr(firms_module, "MIN_LON_SPAN", 31)

    async def run():
        transport = client(lambda request: httpx.Response(200, content=b"xx"))
        adapter = FirmsThermalAdapter(client=transport, map_key="x")
        with pytest.raises(RuntimeError, match="current coverage unavailable"):
            await adapter.fetch()
        await transport.aclose()
        assert adapter.last_fetch_report.subdivided_chunks == 0

    asyncio.run(run())


def test_total_chunk_cap_stops_expansion(monkeypatch):
    monkeypatch.setattr(firms_module, "MAX_RESPONSE_BYTES", 1)
    monkeypatch.setattr(firms_module, "MAX_TOTAL_CHUNKS_PER_REFRESH", len(GLOBAL_CHUNKS) + 4)

    async def run():
        transport = client(lambda request: httpx.Response(200, content=b"xx"))
        adapter = FirmsThermalAdapter(client=transport, map_key="x")
        with pytest.raises(RuntimeError, match="current coverage unavailable"):
            await adapter.fetch()
        await transport.aclose()
        report = adapter.last_fetch_report
        assert report.subdivided_chunks == 4
        assert any("total chunk limit" in failure for failure in report.failed_chunks)

    asyncio.run(run())


def test_geographic_chunk_validation_and_deterministic_identity():
    chunk = GeographicChunk(-180, -90, -120, 90)
    assert chunk.label == "d0:-180,-90,-120,90"
    assert len(set(child.label for child in chunk.subdivide())) == 4
    with pytest.raises(ValueError, match="antimeridian"):
        GeographicChunk(170, -10, -170, 10)
    with pytest.raises(ValueError, match="latitude"):
        GeographicChunk(0, 90, 10, 90)


def test_partial_refresh_persists_success_and_truthfully_degrades(database_path):
    failures = 0

    def handler(request):
        nonlocal failures
        area = str(request.url).split(f"/{FIRMS_DATASET}/", 1)[1].rsplit("/", 1)[0]
        if area == GLOBAL_CHUNKS[0].area:
            failures += 1
            return httpx.Response(503, text="down")
        return httpx.Response(200, text=CSV)

    async def run():
        engine = build_engine(database_path); Base.metadata.create_all(engine)
        Session = sessionmaker(bind=engine, expire_on_commit=False)
        transport = client(handler)
        with Session() as session:
            created, _, health = await refresh_firms(session, FirmsThermalAdapter(client=transport, map_key="x"))
            assert created == 1 and health.status == FeedHealthState.DEGRADED
            assert "PARTIAL COVERAGE" in health.last_error and failures == 1
            assert session.scalar(select(EventObservation)).cache_state == CacheState.CURRENT
        await transport.aclose()

    asyncio.run(run())


def test_failed_region_cache_stays_available_and_other_health_is_unchanged(database_path):
    def row_at(latitude, longitude):
        return HEADER + ROW.replace("34.1234,-118.1234", f"{latitude},{longitude}")

    first_run = True

    def handler(request):
        area = str(request.url).split(f"/{FIRMS_DATASET}/", 1)[1].rsplit("/", 1)[0]
        west, south, east, north = (float(value) for value in area.split(","))
        if not first_run and area == GLOBAL_CHUNKS[0].area:
            return httpx.Response(503, text="temporarily unavailable")
        return httpx.Response(200, text=row_at((south + north) / 2, (west + east) / 2))

    async def run():
        nonlocal first_run
        engine = build_engine(database_path); Base.metadata.create_all(engine)
        Session = sessionmaker(bind=engine, expire_on_commit=False)
        transport = client(handler)
        with Session() as session:
            session.add(FeedHealth(source_id="usgs-earthquake", status=FeedHealthState.HEALTHY))
            await refresh_firms(session, FirmsThermalAdapter(client=transport, map_key="x"))
            first_run = False
            _, _, health = await refresh_firms(session, FirmsThermalAdapter(client=transport, map_key="x"))
            cached = session.scalar(select(EventObservation).where(EventObservation.longitude == -150))
            assert health.status == FeedHealthState.DEGRADED
            assert cached.cache_state == CacheState.AVAILABLE
            assert session.get(FeedHealth, "usgs-earthquake").status == FeedHealthState.HEALTHY
        await transport.aclose()

    asyncio.run(run())


def test_all_success_is_healthy_and_all_failure_preserves_cache(database_path):
    async def run():
        engine = build_engine(database_path); Base.metadata.create_all(engine)
        Session = sessionmaker(bind=engine, expire_on_commit=False)
        good = client()
        with Session() as session:
            created, updated, health = await refresh_firms(session, FirmsThermalAdapter(client=good, map_key="x"))
            assert created == 1 and updated == 0 and health.status == FeedHealthState.HEALTHY
        await good.aclose()
        bad = client(lambda request: httpx.Response(503, text="down"))
        with Session() as session:
            with pytest.raises(RuntimeError, match="current coverage unavailable"):
                await refresh_firms(session, FirmsThermalAdapter(client=bad, map_key="x"))
            assert session.scalar(select(EventObservation)).cache_state == CacheState.AVAILABLE
            assert session.get(FeedHealth, "nasa-firms").status == FeedHealthState.OFFLINE
        await bad.aclose()

    asyncio.run(run())


def test_malformed_coordinates_and_credentials_are_truthful():
    row = next(csv_row(CSV)); row["latitude"] = "91"
    with pytest.raises(ValueError, match="out of range"):
        FirmsThermalAdapter(map_key="x").normalize(row)
    with pytest.raises(RuntimeError, match="credentials required"):
        asyncio.run(FirmsThermalAdapter(map_key="").fetch())
