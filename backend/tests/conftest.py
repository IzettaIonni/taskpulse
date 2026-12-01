import os

# Must be set before the app (and its Settings) are imported.
os.environ.setdefault(
    "DATABASE_URL",
    os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://postgres@localhost:5433/taskpulse_test"),
)
os.environ.setdefault("REMINDERS_ENABLED", "false")

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def app():
    return create_app()


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)
