"""Public-provider failure and provenance acceptance with deterministic HTTP fixtures."""
import base64
from io import BytesIO

import httpx
import pytest
from PIL import Image

from app.api import camera_atlas
from test_api import make_client


def provider(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(camera_atlas.httpx, "AsyncClient", lambda **kwargs: original(
        **kwargs, transport=httpx.MockTransport(handler)))


def camera():
    return {"icd_Id": "QA1", "statusDescription": "Device Online", "latitude": 32.82,
            "longitude": -97.2, "name": "Fixture camera"}


def test_partial_district_retains_good_records_and_provenance(database_path, monkeypatch):
    def handler(request):
        if request.url.params["districtCode"] == "DAL":
            raise httpx.ReadTimeout("fixture timeout", request=request)
        return httpx.Response(200, json={"roadwayCctvStatuses": {
            "bad": 3, "road": [None, camera(), camera(), {**camera(), "latitude": True}]}})
    provider(monkeypatch, handler)
    with make_client(database_path) as client:
        response = client.get("/api/camera-atlas/locations?alpr=false")
    assert response.status_code == 200
    data = response.json()
    assert len(data["locations"]) == 1
    assert data["sources"][0]["status"] == "PARTIAL"
    assert data["sources"][0]["failed_districts"] == ["DAL"]
    assert data["locations"][0]["source_url"] == "https://its.txdot.gov/"
    assert data["locations"][0]["retrieved_at"] == data["retrieved_at"]


def test_malformed_gis_records_do_not_discard_valid_metadata(database_path, monkeypatch):
    def handler(request):
        if "DistrictIts" in request.url.path:
            return httpx.Response(200, json=[])
        return httpx.Response(200, json={"features": [None, {"geometry": 2},
            {"properties": {}, "geometry": {"coordinates": ["bad", 32.8]}},
            {"properties": {"objectid": 7}, "geometry": {"coordinates": [-97.2, 32.82]}}]})
    provider(monkeypatch, handler)
    with make_client(database_path) as client:
        response = client.get("/camera-atlas/locations?alpr=false")
    assert response.status_code == 200
    assert [p["id"] for p in response.json()["locations"]] == ["txdot:7"]
    assert response.json()["locations"][0]["access"] == "OFFICIAL_VIEWER"


@pytest.mark.parametrize("payload,status,count", [
    ([], "UNAVAILABLE", 0),
    ({"elements": [], "remark": "runtime error: timeout"}, "UNAVAILABLE", 0),
    ({"elements": []}, "AVAILABLE", 0),
    ({"elements": [None, {"type": "node", "lat": 32.8, "lon": -97.2},
                   {"type": "node", "id": 1, "lat": 0, "lon": 0},
                   {"type": "node", "id": 2, "lat": 32.8, "lon": -97.2, "tags": {}}],
      "remark": "timeout"}, "PARTIAL", 1),
])
def test_alpr_malformed_empty_and_partial_are_distinct(database_path, monkeypatch, payload, status, count):
    provider(monkeypatch, lambda request: httpx.Response(200, json=payload))
    with make_client(database_path) as client:
        response = client.get("/camera-atlas/locations?traffic=false")
    assert response.status_code == 200
    assert response.json()["sources"][0] == {"type": "alpr", "status": status, "count": count}
    for point in response.json()["locations"]:
        assert point["manufacturer"] is None
        assert point["access"] == "LOCATION_ONLY"
        assert point["confidence"] == "COMMUNITY_REPORTED"


@pytest.mark.parametrize("valid_image", [True, False])
def test_snapshot_validates_image_bytes(database_path, monkeypatch, valid_image):
    buffer = BytesIO()
    Image.new("RGB", (2, 2)).save(buffer, format="JPEG")
    frame = buffer.getvalue() if valid_image else b"\xff\xd8not-a-jpeg"
    def handler(request):
        if "StatusList" in request.url.path:
            return httpx.Response(200, json={"roadwayCctvStatuses": {"road": [camera()]}})
        return httpx.Response(200, json={"snippet": base64.b64encode(frame).decode()})
    provider(monkeypatch, handler)
    with make_client(database_path) as client:
        response = client.get("/camera-atlas/snapshot/FTW/QA1")
    assert response.status_code == (200 if valid_image else 503)
    if valid_image:
        assert response.content == frame
        assert response.headers["content-type"] == "image/jpeg"


def test_unknown_snapshot_never_fetches_image(database_path, monkeypatch):
    calls = []
    def handler(request):
        calls.append(request.url.path)
        return httpx.Response(200, json={"roadwayCctvStatuses": {}})
    provider(monkeypatch, handler)
    with make_client(database_path) as client:
        assert client.get("/camera-atlas/snapshot/FTW/unknown").status_code == 404
        assert client.get("/camera-atlas/snapshot/PRIVATE/unknown").status_code == 404
    assert len(calls) == 1
    assert "StatusList" in calls[0]


def test_camera_routes_require_auth_before_provider_access(database_path, monkeypatch):
    def unexpected(request):
        pytest.fail("anonymous request reached provider")
    provider(monkeypatch, unexpected)
    with make_client(database_path, authenticated=False) as client:
        assert client.get("/api/camera-atlas/locations").status_code == 401
        assert client.get("/api/camera-atlas/snapshot/FTW/QA1").status_code == 401
