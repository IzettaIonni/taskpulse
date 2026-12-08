import os
from pathlib import Path

# Must be set before the app (and its Settings) are imported.
os.environ.setdefault(
    "DATABASE_URL",
    os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://postgres@localhost:5433/taskpulse_test"),
)
os.environ.setdefault("REMINDERS_ENABLED", "false")
os.environ.setdefault("SCHEDULER_ENABLED", "false")
os.environ.setdefault("BCRYPT_ROUNDS", "4")  # fast hashing in tests only

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, make_url, text

BACKEND_DIR = Path(__file__).resolve().parent.parent


def alembic_config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    return cfg


def _recreate_database(url: str) -> None:
    target = make_url(url)
    admin = create_engine(target.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS "{target.database}" WITH (FORCE)'))
        conn.execute(text(f'CREATE DATABASE "{target.database}"'))
    admin.dispose()


@pytest.fixture(scope="session", autouse=True)
def database():
    """Fresh test database per test session, schema built by the real migrations."""
    _recreate_database(os.environ["DATABASE_URL"])
    command.upgrade(alembic_config(), "head")
    from app.db import engine
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def clean_tables(database):
    from app.models import Base
    names = ", ".join(t.name for t in Base.metadata.sorted_tables)
    with database.begin() as conn:
        conn.execute(text(f"TRUNCATE {names} CASCADE"))
    try:
        from app import ratelimit
        ratelimit.login_limiter.clear()
        ratelimit.reset_limiter.clear()
    except ImportError:
        pass
    yield


@pytest.fixture
def db_engine(database):
    return database


@pytest.fixture
def app():
    from app.main import create_app
    return create_app()


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


# ---------- helpers shared by API tests ----------
_counter = {"n": 0}


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def register(client, email: str | None = None, role: str = "student", name: str | None = None, password: str = "password123"):
    """Registers a user through the API and returns (token, user)."""
    _counter["n"] += 1
    email = email or f"user{_counter['n']}@uni.kz"
    res = client.post("/api/v1/auth/register", json={
        "fullName": name or f"User {_counter['n']}", "email": email, "password": password, "accountRole": role,
    })
    assert res.status_code == 201, res.text
    body = res.json()
    return body["token"], body["user"]


def create_ws(client, token: str, name: str = "Team", project_role: str = "PM") -> dict:
    res = client.post("/api/v1/workspaces", headers=auth(token),
                      json={"name": name, "courseCode": "PjM 101", "projectRole": project_role})
    assert res.status_code == 201, res.text
    return res.json()


def join(client, token: str, code: str, project_role: str | None = "DEV"):
    body = {"inviteCode": code}
    if project_role:
        body["projectRole"] = project_role
    return client.post("/api/v1/workspaces/join", headers=auth(token), json=body)


def team(client, size: int = 3):
    """Owner + (size-1) members. Returns (ws, [(token, user), ...]) with the owner first."""
    owner = register(client)
    ws = create_ws(client, owner[0])
    people = [owner]
    for _ in range(size - 1):
        p = register(client)
        assert join(client, p[0], ws["inviteCode"]).status_code == 200
        people.append(p)
    return ws, people
