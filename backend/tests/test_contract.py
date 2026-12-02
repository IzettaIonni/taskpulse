"""The running API must match docs/openapi.yaml: same operations, and responses that conform to the schemas."""
import re
from pathlib import Path

import pytest
import schemathesis
import yaml
from fastapi.openapi.utils import get_openapi
from pydantic.alias_generators import to_camel
from hypothesis import HealthCheck, settings
from schemathesis.checks import (content_type_conformance, not_a_server_error, response_schema_conformance,
                                 status_code_conformance)

from tests.conftest import auth, create_ws, register

CONTRACT = Path(__file__).resolve().parents[2] / "docs" / "openapi.yaml"
PREFIX = "/api/v1"
SERVICE_ROUTES = {("GET", "/openapi.json"), ("GET", "/docs")}


def contract_operations() -> set[tuple[str, str]]:
    spec = yaml.safe_load(CONTRACT.read_text())
    return {(m.upper(), p) for p, item in spec["paths"].items() for m in item if m in ("get", "post", "patch", "delete")}


def app_operations(app) -> set[tuple[str, str]]:
    """Operations FastAPI actually serves (FastAPI 0.165 wraps included routers, so read them via get_openapi).
    Path parameter names are camelised ({workspace_id} -> {workspaceId}); URLs are identical either way."""
    paths = get_openapi(title="app", version="0", routes=app.routes)["paths"]
    camel = lambda path: re.sub(r"\{(\w+)\}", lambda m: "{" + to_camel(m.group(1)) + "}", path)
    return {(m.upper(), camel(p[len(PREFIX):])) for p, item in paths.items() if p.startswith(PREFIX)
            for m in item} - SERVICE_ROUTES


def test_every_contract_operation_has_a_route(app):
    assert contract_operations() - app_operations(app) == set()


def test_no_undocumented_routes(app):
    assert app_operations(app) - contract_operations() == set()


def test_contract_is_served_as_json(client):
    res = client.get(f"{PREFIX}/openapi.json")
    assert res.status_code == 200 and res.json()["info"]["version"] == yaml.safe_load(CONTRACT.read_text())["info"]["version"]
    assert client.get(f"{PREFIX}/docs").status_code == 200


@pytest.fixture
def api_schema(app):
    # /auth/logout would revoke the token the other operations use.
    return schemathesis.openapi.from_asgi(f"{PREFIX}/openapi.json", app).exclude(path="/auth/logout")


schema = schemathesis.pytest.from_fixture("api_schema")


@schema.parametrize()
@settings(max_examples=25, deadline=None, suppress_health_check=list(HealthCheck))
def test_schemathesis_conformance(case, client):
    token, _ = register(client)
    create_ws(client, token)
    case.call_and_validate(headers=auth(token), checks=[not_a_server_error, status_code_conformance,
                                                        content_type_conformance, response_schema_conformance])
