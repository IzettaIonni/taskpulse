"""Demo server (contract v1.3, rule 13)."""
import pytest

from app import seed
from app.config import get_settings
from app.db import SessionLocal
from tests.conftest import auth, create_ws, register


@pytest.fixture
def demo_server(monkeypatch):
    monkeypatch.setattr(get_settings(), "demo_enabled", True)
    with SessionLocal() as db:
        seed.seed(db)
        db.commit()


def login(client, email):
    return client.post("/api/v1/auth/login", json={"email": email, "password": "demo1234"}).json()["token"]


def test_no_demo_info_without_the_flag(client):
    res = client.get("/api/v1/demo")
    assert res.status_code == 404 and res.json()["error"]["code"] == "NOT_FOUND"


def test_demo_info_lists_accounts_that_sign_in(client, demo_server):
    res = client.get("/api/v1/demo")
    assert res.status_code == 200
    info = res.json()
    assert info["resets"] == "daily" and len(info["accounts"]) == 4
    assert info["accounts"][0] == {"email": "pm@demo.test", "fullName": "Aruzhan Bekova", "role": "Student · PM"}
    for acc in info["accounts"]:
        assert client.post("/api/v1/auth/login", json={"email": acc["email"], "password": info["password"]}).status_code == 200


def test_demo_account_cannot_rename_but_can_change_reminders(client, demo_server):
    token = login(client, "dev@demo.test")
    res = client.patch("/api/v1/me", json={"fullName": "Someone else"}, headers=auth(token))
    assert res.status_code == 403 and res.json()["error"]["code"] == "DEMO_ACCOUNT"
    assert client.patch("/api/v1/me", json={"emailReminders": False}, headers=auth(token)).status_code == 200


def test_demo_account_cannot_join_a_real_team(client, demo_server):
    owner, _ = register(client)
    real = create_ws(client, owner)
    token = login(client, "qa@demo.test")
    res = client.post("/api/v1/workspaces/join", json={"inviteCode": real["inviteCode"], "projectRole": "QA"}, headers=auth(token))
    assert res.status_code == 403 and res.json()["error"]["code"] == "DEMO_ACCOUNT"
    # ...but a real user may look around the demo team, and a demo account may join a team another demo account made
    assert client.post("/api/v1/workspaces/join", json={"inviteCode": "TP-DEMO", "projectRole": "DEV"},
                       headers=auth(owner)).status_code == 200
    made = client.post("/api/v1/workspaces", json={"name": "Visitor team", "courseCode": "X", "projectRole": "PM"},
                       headers=auth(login(client, "pm@demo.test"))).json()
    assert client.post("/api/v1/workspaces/join", json={"inviteCode": made["inviteCode"], "projectRole": "QA"},
                       headers=auth(token)).status_code == 200


def test_password_reset_for_a_demo_account_does_nothing(client, demo_server):
    assert client.post("/api/v1/auth/password-reset", json={"email": "pm@demo.test"}).status_code == 204
    with SessionLocal() as db:
        from app import models
        assert db.query(models.PasswordReset).count() == 0
