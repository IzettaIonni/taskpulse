"""Every error leaves the API in the contract shape: {"error": {"code", "message", "details"?}}."""
from pydantic import BaseModel


def test_unknown_route_returns_contract_404(client):
    res = client.get("/api/v1/nope")
    assert res.status_code == 404
    body = res.json()
    assert body["error"]["code"] == "NOT_FOUND"
    assert "detail" not in body


def test_invalid_json_returns_validation_error(app, client):
    class Echo(BaseModel):
        name: str

    @app.post("/api/v1/_test/echo")
    def echo(payload: Echo):
        return payload

    res = client.post("/api/v1/_test/echo", content=b"{bad", headers={"Content-Type": "application/json"})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "detail" not in res.json()


def test_field_validation_details_keyed_by_top_level_field(app, client):
    class Inner(BaseModel):
        x: int

    class Outer(BaseModel):
        inner: Inner

    @app.post("/api/v1/_test/nested")
    def nested(payload: Outer):
        return payload

    res = client.post("/api/v1/_test/nested", json={"inner": {"x": "nope"}})
    assert res.status_code == 422
    assert set(res.json()["error"]["details"]) == {"inner"}


def test_unhandled_exception_is_internal_error(app, client):
    @app.get("/api/v1/_test/boom")
    def boom():
        raise RuntimeError("secret internals")

    res = client.get("/api/v1/_test/boom")
    assert res.status_code == 500
    assert res.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "Traceback" not in res.text and "secret internals" not in res.text


def test_non_utf8_body_is_contract_422(app, client):
    class Echo(BaseModel):
        name: str

    @app.post("/api/v1/_test/echo2")
    def echo(payload: Echo):
        return payload

    res = client.post("/api/v1/_test/echo2", content=b"\xff\xfe\x00", headers={"Content-Type": "application/json"})
    assert res.status_code == 422 and res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_nul_characters_never_reach_the_database(client):
    from tests.conftest import auth, create_ws, register
    token, _ = register(client)
    ws = create_ws(client, token)
    res = client.post("/api/v1/workspaces", headers=auth(token), json={"name": "Te\u0000am", "courseCode": "X", "projectRole": "PM"})
    assert res.status_code == 422 and "name" in res.json()["error"]["details"]
    assert client.get("/api/v1/workspaces/ws%00x", headers=auth(token)).status_code == 404
    assert client.patch(f"/api/v1/workspaces/{ws['id']}/tasks/t%00x", headers=auth(token), json={"title": "x"}).status_code == 404
    res = client.get(f"/api/v1/workspaces/{ws['id']}/peer-reviews/summary", headers=auth(token), params={"sprint": "S\u00001"})
    assert res.status_code == 200
