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
