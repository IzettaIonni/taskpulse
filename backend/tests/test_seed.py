import pytest

from app import seed
from app.config import get_settings
from app.db import SessionLocal
from tests.conftest import auth, create_ws, register


def run_seed(**kw):
    with SessionLocal() as db:
        seed.seed(db, reset=True, **kw)
        db.commit()


def login(client, email):
    res = client.post("/api/v1/auth/login", json={"email": email, "password": "demo1234"})
    assert res.status_code == 200, res.text
    return res.json()["token"]


def test_seed_creates_the_mock_demo_data(client):
    run_seed()
    token = login(client, "pm@demo.test")
    ws = client.get("/api/v1/workspaces/ws_demo", headers=auth(token)).json()
    assert ws["inviteCode"] == "TP-DEMO" and ws["memberCount"] == 4 and ws["myMembership"]["memberRole"] == "owner"
    assert ws["sprints"] == ["Sprint 1", "Sprint 2"] and ws["currentSprint"] == "Sprint 2"
    tasks = client.get("/api/v1/workspaces/ws_demo/tasks", headers=auth(token)).json()
    assert [t["id"] for t in tasks] == [f"t_demo_{i}" for i in range(1, 8)]
    members = {m["userId"]: m["memberRole"] for m in client.get("/api/v1/workspaces/ws_demo/members", headers=auth(token)).json()}
    assert members["u_demo_inst"] == "observer"


def test_seed_has_a_closed_sprint_with_reviews_and_a_second_team(client):
    run_seed()
    token = login(client, "instructor@demo.test")
    assert {w["id"] for w in client.get("/api/v1/workspaces", headers=auth(token)).json()} == {"ws_demo", "ws_demo2"}
    base = "/api/v1/workspaces/ws_demo/peer-reviews/summary"
    past = client.get(base, headers=auth(token), params={"sprint": "Sprint 1"}).json()
    assert sum(m["reviewCount"] for m in past["members"]) == 12 and len(past["comments"]) == 12
    now = client.get(base, headers=auth(token)).json()
    assert now["sprint"] == "Sprint 2" and sum(m["reviewCount"] for m in now["members"]) == 4


def test_seed_reset_is_repeatable(client):
    run_seed()
    run_seed()
    login(client, "dev@demo.test")


def test_demo_refresh_keeps_other_data(client):
    run_seed()
    other_token, _ = register(client)
    other_ws = create_ws(client, other_token, name="Real team")
    pm = login(client, "pm@demo.test")
    client.post("/api/v1/workspaces", json={"name": "Made by a visitor", "courseCode": "X", "projectRole": "PM"}, headers=auth(pm))
    client.patch("/api/v1/workspaces/ws_demo/tasks/t_demo_7", json={"status": "done"}, headers=auth(pm))
    with SessionLocal() as db:
        seed.remove_demo_data(db)
        seed.seed(db)
        db.commit()
    pm = login(client, "pm@demo.test")
    assert {w["id"] for w in client.get("/api/v1/workspaces", headers=auth(pm)).json()} == {"ws_demo"}
    task = next(t for t in client.get("/api/v1/workspaces/ws_demo/tasks", headers=auth(pm)).json() if t["id"] == "t_demo_7")
    assert task["status"] == "todo"
    assert client.get(f"/api/v1/workspaces/{other_ws['id']}", headers=auth(other_token)).status_code == 200


def test_seed_refuses_in_production(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(SystemExit) as exc:
        seed.main([])
    assert exc.value.code == 1


def test_demo_refresh_in_production_needs_demo_enabled(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("DEMO_ENABLED", raising=False)
    with pytest.raises(SystemExit) as exc:
        seed.main(["--demo-refresh"])
    assert exc.value.code == 1
    monkeypatch.setenv("DEMO_ENABLED", "true")
    seed.main(["--demo-refresh"])
    seed.main(["--demo-refresh"])  # repeatable
