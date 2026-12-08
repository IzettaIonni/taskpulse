"""Password reset by email (contract v1.2). Review Focus 4: single use, only a hash stored, no email enumeration."""
import hashlib
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update

from app import models
from app.routers import auth as auth_router
from tests.conftest import auth, register


@pytest.fixture
def outbox(monkeypatch):
    sent = []
    monkeypatch.setattr(auth_router, "send_email", lambda settings, to, subject, body: sent.append((to, subject, body)))
    return sent


def request_reset(client, email):
    return client.post("/api/v1/auth/password-reset", json={"email": email})


def token_from(outbox):
    body = outbox[-1][2]
    return body.split("#/reset/")[1].split()[0]


def confirm(client, token, new_password="new-password-1"):
    return client.post("/api/v1/auth/password-reset/confirm", json={"token": token, "newPassword": new_password})


def test_happy_path_changes_password_and_revokes_sessions(client, outbox):
    old_token, _ = register(client, email="me@x.kz")
    assert request_reset(client, "ME@x.kz ").status_code == 204
    assert len(outbox) == 1 and outbox[0][0] == "me@x.kz"
    token = token_from(outbox)
    assert len(token) >= 40  # 32 random bytes, urlsafe
    assert confirm(client, token).status_code == 204
    assert client.get("/api/v1/me", headers=auth(old_token)).status_code == 401  # every session revoked
    assert client.post("/api/v1/auth/login", json={"email": "me@x.kz", "password": "password123"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "me@x.kz", "password": "new-password-1"}).status_code == 200


def test_unknown_email_looks_the_same(client, outbox):
    known = request_reset(client, register(client, email="known@x.kz") and "known@x.kz")
    unknown = request_reset(client, "nobody@x.kz")
    assert known.status_code == unknown.status_code == 204
    assert known.content == unknown.content == b""
    assert [to for to, _, _ in outbox] == ["known@x.kz"]


def test_token_is_single_use(client, outbox):
    register(client, email="me@x.kz")
    request_reset(client, "me@x.kz")
    token = token_from(outbox)
    assert confirm(client, token).status_code == 204
    res = confirm(client, token, "another-password")
    assert res.status_code == 422 and res.json()["error"]["code"] == "INVALID_RESET_TOKEN"


def test_only_a_hash_is_stored(client, outbox, db_engine):
    from sqlalchemy.orm import Session
    register(client, email="me@x.kz")
    request_reset(client, "me@x.kz")
    token = token_from(outbox)
    with Session(db_engine) as db:
        stored = db.execute(select(models.PasswordReset.token_hash)).scalars().all()
    assert stored == [hashlib.sha256(token.encode()).hexdigest()]


def test_expired_token_is_rejected(client, outbox, db_engine):
    from sqlalchemy.orm import Session
    register(client, email="me@x.kz")
    request_reset(client, "me@x.kz")
    with Session(db_engine) as db:
        db.execute(update(models.PasswordReset).values(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
        db.commit()
    res = confirm(client, token_from(outbox))
    assert res.status_code == 422 and res.json()["error"]["code"] == "INVALID_RESET_TOKEN"


def test_garbage_token_and_short_password(client, outbox):
    assert confirm(client, "not-a-token").json()["error"]["code"] == "INVALID_RESET_TOKEN"
    register(client, email="me@x.kz")
    request_reset(client, "me@x.kz")
    res = confirm(client, token_from(outbox), "short")
    assert res.status_code == 422 and res.json()["error"]["code"] == "VALIDATION_ERROR"
    assert confirm(client, token_from(outbox)).status_code == 204  # a rejected password does not burn the token


def test_using_one_token_voids_the_others(client, outbox):
    register(client, email="me@x.kz")
    request_reset(client, "me@x.kz")
    first = token_from(outbox)
    request_reset(client, "me@x.kz")
    second = token_from(outbox)
    assert confirm(client, second).status_code == 204
    assert confirm(client, first).json()["error"]["code"] == "INVALID_RESET_TOKEN"


def test_requests_are_throttled_silently(client, outbox):
    register(client, email="me@x.kz")
    for _ in range(6):
        assert request_reset(client, "me@x.kz").status_code == 204
    assert len(outbox) == 3  # no mailbox flooding, and the caller can't tell


def test_link_points_to_the_app(client, outbox):
    register(client, email="me@x.kz")
    request_reset(client, "me@x.kz")
    assert "http://testserver/#/reset/" in outbox[-1][2]


def test_file_sink_is_test_only(tmp_path, outbox):
    from app.config import Settings
    sink = tmp_path / "missing-dir" / "links.txt"  # the directory is created on first use
    auth_router._deliver_reset_link(Settings(app_env="production", reset_token_sink="file", reset_token_file=str(sink)),
                                    "me@x.kz", "https://x/#/reset/abc")
    assert not sink.exists()
    auth_router._deliver_reset_link(Settings(app_env="e2e", reset_token_sink="file", reset_token_file=str(sink)),
                                    "me@x.kz", "https://x/#/reset/abc")
    assert sink.read_text() == "me@x.kz https://x/#/reset/abc\n"
