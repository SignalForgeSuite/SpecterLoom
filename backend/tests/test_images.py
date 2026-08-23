"""Deterministic image intelligence ingestion coverage."""

import hashlib
import io
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.api import images as image_api
from test_api import make_client


@pytest.fixture
def image_client(database_path: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(image_api, "settings", SimpleNamespace(image_storage_path=tmp_path / "images"))
    with make_client(database_path) as client:
        investigation_id = client.post("/investigations", json={"name": "Image review", "target": "local evidence"}).json()["id"]
        yield client, investigation_id, tmp_path / "images"


def fixture_image(format_name: str, *, exif: Image.Exif | None = None) -> bytes:
    output = io.BytesIO()
    save_options = {"exif": exif} if exif is not None else {}
    Image.new("RGB", (19, 11), (120, 30, 210)).save(output, format=format_name, **save_options)
    return output.getvalue()


@pytest.mark.parametrize(("format_name", "filename", "mime"), [("JPEG", "sample.jpg", "image/jpeg"), ("PNG", "sample.png", "image/png")])
def test_image_ingest_extracts_hash_dimensions_phash_and_persists(image_client, format_name: str, filename: str, mime: str) -> None:
    client, investigation_id, storage = image_client
    content = fixture_image(format_name)
    response = client.post(f"/investigations/{investigation_id}/images", files={"file": (filename, content, "application/octet-stream")})
    assert response.status_code == 201
    payload = response.json(); digest = hashlib.sha256(content).hexdigest()
    assert payload["entity"]["entity_type"] == "IMAGE"
    assert payload["entity"]["value"] == f"sha256:{digest}"
    assert payload["facts"] | {"mime_type": mime, "width": 19, "height": 11, "sha256": digest} == payload["facts"]
    assert len(payload["facts"]["perceptual_hash"]) == 16
    assert (storage / payload["facts"]["stored_asset_reference"]).read_bytes() == content
    raw = payload["evidence"]["raw_data"]
    assert payload["evidence"]["sha256"] == hashlib.sha256(raw.encode()).hexdigest()
    reopened = client.get(f"/investigations/{investigation_id}").json()
    assert len([item for item in reopened["entities"] if item["entity_type"] == "IMAGE"]) == 1


def test_identical_image_is_deduplicated_without_duplicate_evidence_or_asset(image_client) -> None:
    client, investigation_id, storage = image_client
    content = fixture_image("PNG"); endpoint = f"/investigations/{investigation_id}/images"
    first = client.post(endpoint, files={"file": ("../unsafe.png", content, "image/png")})
    second = client.post(endpoint, files={"file": ("../unsafe.png", content, "image/png")})
    assert first.status_code == second.status_code == 201
    assert first.json()["entity"]["id"] == second.json()["entity"]["id"]
    assert second.json()["reused"] is True
    detail = client.get(f"/investigations/{investigation_id}").json()
    assert len(detail["entities"]) == len(detail["evidence"]) == 1
    assert len(list(storage.rglob("*.png"))) == 1
    assert json.loads(first.json()["evidence"]["raw_data"])["original_filename"] == "unsafe.png"


def test_invalid_and_oversized_images_are_rejected_without_graph_changes(image_client, monkeypatch: pytest.MonkeyPatch) -> None:
    client, investigation_id, _ = image_client
    invalid = client.post(f"/investigations/{investigation_id}/images", files={"file": ("fake.jpg", b"not an image", "image/jpeg")})
    monkeypatch.setattr("app.services.image_ingest.MAX_IMAGE_BYTES", 8)
    oversized = client.post(f"/investigations/{investigation_id}/images", files={"file": ("large.png", b"123456789", "image/png")})
    assert invalid.status_code == 422
    assert oversized.status_code == 413
    assert client.get(f"/investigations/{investigation_id}").json()["entities"] == []


def test_exif_capture_fields_and_source_relationship_are_explicit(image_client) -> None:
    client, investigation_id, _ = image_client
    exif = Image.Exif(); exif[36867] = "2024:01:02 03:04:05"; exif[271] = "Test Camera Co"; exif[272] = "Fixture One"
    response = client.post(f"/investigations/{investigation_id}/images",
        files={"file": ("capture.jpg", fixture_image("JPEG", exif=exif), "image/jpeg")},
        data={"source_name": "Lab collection", "source_reference": "local://evidence-bag/1"})
    assert response.status_code == 201
    facts = response.json()["facts"]
    assert facts["capture_timestamp"] == "2024:01:02 03:04:05"
    assert facts["exif"]["Make"] == "Test Camera Co"
    detail = client.get(f"/investigations/{investigation_id}").json()
    assert {item["entity_type"] for item in detail["entities"]} == {"IMAGE", "SOURCE"}
    assert [item["relationship_type"] for item in detail["relationships"]] == ["OBSERVED_AT"]
