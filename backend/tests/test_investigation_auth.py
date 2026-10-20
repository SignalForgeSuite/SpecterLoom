"""Authentication acceptance at the real HTTP boundary, including hosted aliases."""
import re

import pytest

from app.main import create_app
from test_api import make_client


CASE_ROUTES = [
    (method, re.sub(r"\{[^}]+\}", "1", route.path))
    for route in create_app(initialize_database=False).routes
    if "/investigations" in route.path
    for method in route.methods
]


@pytest.mark.parametrize("method,path", CASE_ROUTES)
@pytest.mark.parametrize("authorization", [None, "Bearer invalid-session"])
def test_case_routes_reject_anonymous_and_invalid_sessions(database_path, method, path, authorization):
    with make_client(database_path, authenticated=False) as client:
        headers = {"Authorization": authorization} if authorization else {}
        response = client.request(method, path, headers=headers, json={})
    assert response.status_code == 401, (method, path, response.text)


@pytest.mark.parametrize("prefix", ["", "/api"])
def test_authenticated_case_survives_new_session_and_logout_blocks_access(database_path, prefix):
    with make_client(database_path) as client:
        response = client.post(prefix + "/investigations", json={"name": "QA persistence", "target": "example.org"})
        assert response.status_code == 201
        case_id = response.json()["id"]
        assert client.post(prefix + "/auth/logout").status_code == 204
        assert client.get(prefix + f"/investigations/{case_id}").status_code == 401
    with make_client(database_path) as reopened:
        detail = reopened.get(prefix + f"/investigations/{case_id}")
        assert detail.status_code == 200
        assert detail.json()["investigation"]["name"] == "QA persistence"
        assert len(reopened.get(prefix + "/investigations").json()) == 1
