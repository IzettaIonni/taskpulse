import pytest

from app import seed
from app.db import SessionLocal
from tests.conftest import auth


def run_seed():
    with SessionLocal() as db:
        seed.seed(db, reset=True)
        db.commit()


def test_seed_creates_the_mock_demo_data(client):
    run_seed()
    res = client.post("/api/v1/auth/login", json={"email": "pm@demo.test", "password": "demo1234"})
    assert res.status_code == 200
    token = res.json()["token"]
    ws = client.get("/api/v1/workspaces/ws_demo", headers=auth(token)).json()
    assert ws["inviteCode"] == "TP-DEMO" and ws["memberCount"] == 4 and ws["myMembership"]["memberRole"] == "owner"
    tasks = client.get("/api/v1/workspaces/ws_demo/tasks", headers=auth(token)).json()
    assert [t["id"] for t in tasks] == [f"t_demo_{i}" for i in range(1, 8)]
    members = {m["userId"]: m["memberRole"] for m in client.get("/api/v1/workspaces/ws_demo/members", headers=auth(token)).json()}
    assert members["u_demo_inst"] == "observer"


def test_seed_reset_is_repeatable(client):
    run_seed()
    run_seed()
    res = client.post("/api/v1/auth/login", json={"email": "dev@demo.test", "password": "demo1234"})
    assert res.status_code == 200


def test_seed_refuses_in_production(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(SystemExit) as exc:
        seed.main([])
    assert exc.value.code == 1
