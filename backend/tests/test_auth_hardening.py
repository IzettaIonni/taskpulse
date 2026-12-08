"""Task 12: login rate limit (Review Focus 3: key = client IP + email), session cleanup, SMTP on 465, error minors."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app import models, reminders
from app.config import Settings
from tests.conftest import auth, register


def login(client, email, password="wrong-password"):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def test_five_failures_then_429_with_retry_after(client):
    register(client, email="victim@x.kz")
    for _ in range(5):
        assert login(client, "victim@x.kz").status_code == 401
    res = login(client, "victim@x.kz")
    assert res.status_code == 429
    assert res.json()["error"]["code"] == "TOO_MANY_ATTEMPTS"
    assert 1 <= int(res.headers["Retry-After"]) <= 15 * 60
    # Even the right password is refused while blocked: the limiter runs before the password check.
    assert login(client, "victim@x.kz", "password123").status_code == 429


def test_success_resets_the_counter(client):
    register(client, email="me@x.kz")
    for _ in range(4):
        login(client, "me@x.kz")
    assert login(client, "me@x.kz", "password123").status_code == 200
    for _ in range(4):
        assert login(client, "me@x.kz").status_code == 401
    assert login(client, "me@x.kz", "password123").status_code == 200


def test_key_is_ip_plus_email(client):
    register(client, email="a@x.kz")
    register(client, email="b@x.kz")
    for _ in range(5):
        login(client, "a@x.kz")
    assert login(client, "a@x.kz").status_code == 429
    assert login(client, "b@x.kz", "password123").status_code == 200  # another email from the same IP


def test_same_email_from_another_ip_is_not_blocked(app, client):
    """A stranger hammering someone's email must not lock that person out everywhere."""
    from fastapi.testclient import TestClient
    register(client, email="target@x.kz")
    for _ in range(5):
        login(client, "target@x.kz")
    assert login(client, "target@x.kz").status_code == 429
    with TestClient(app, client=("10.9.9.9", 4000)) as other:
        assert login(other, "target@x.kz", "password123").status_code == 200


def test_email_is_normalised_in_the_key(client):
    for i in range(5):
        login(client, "Case@X.kz" if i % 2 else " case@x.kz ")
    assert login(client, "case@x.kz").status_code == 429


def test_window_expires(client, monkeypatch):
    from app import ratelimit
    now = [1_000_000.0]
    monkeypatch.setattr(ratelimit, "_clock", lambda: now[0])
    for _ in range(5):
        login(client, "old@x.kz")
    assert login(client, "old@x.kz").status_code == 429
    now[0] += 15 * 60 + 1
    assert login(client, "old@x.kz").status_code == 401


def test_expired_sessions_are_cleaned_up(client, db_engine):
    from sqlalchemy.orm import Session
    token, user = register(client)
    now = datetime.now(timezone.utc)
    with Session(db_engine) as db:
        db.add_all([
            models.Session(token_hash="old", user_id=user["id"], created_at=now - timedelta(days=40), expires_at=now - timedelta(days=2)),
            models.Session(token_hash="recent", user_id=user["id"], created_at=now - timedelta(days=30), expires_at=now - timedelta(hours=2)),
        ])
        db.commit()
        assert reminders.cleanup_sessions(db, now) == 1
        db.commit()
        left = set(db.execute(select(models.Session.token_hash)).scalars())
    assert "old" not in left and "recent" in left  # kept for a day after expiry
    assert client.get("/api/v1/me", headers=auth(token)).status_code == 200  # live sessions untouched


def test_smtp_465_uses_implicit_tls(monkeypatch):
    used = []

    class Fake:
        def __init__(self, host, port, timeout=None, **kw): used.append((type(self).__name__, port))
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def starttls(self): used.append("starttls")
        def login(self, *a): pass
        def send_message(self, m): used.append("sent")

    class SMTP(Fake): pass
    class SMTP_SSL(Fake): pass
    monkeypatch.setattr(reminders.smtplib, "SMTP", SMTP)
    monkeypatch.setattr(reminders.smtplib, "SMTP_SSL", SMTP_SSL)
    reminders.send_email(Settings(smtp_host="mail", smtp_port=465), "a@x.kz", "s", "b")
    assert used == [("SMTP_SSL", 465), "sent"]
    used.clear()
    reminders.send_email(Settings(smtp_host="mail", smtp_port=587), "a@x.kz", "s", "b")
    assert used == [("SMTP", 587), "starttls", "sent"]


def test_405_has_its_own_code(client):
    res = client.put("/api/v1/me")
    assert res.status_code == 405 and res.json()["error"]["code"] == "METHOD_NOT_ALLOWED"


def test_invalid_json_details_key_is_underscore(client):
    res = client.post("/api/v1/auth/login", content=b"{bad", headers={"Content-Type": "application/json"})
    assert res.status_code == 422 and list(res.json()["error"]["details"]) == ["_"]


def test_rate_limit_ip_cannot_be_spoofed_behind_the_proxies(app):
    """The Dockerfile's --forwarded-allow-ips must make uvicorn pick the address the edge proxy saw, not a value
    the client put first in X-Forwarded-For (which would let a guesser rotate fake IPs around the limiter)."""
    import re
    from pathlib import Path

    from fastapi.testclient import TestClient
    from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

    cmd = (Path(__file__).resolve().parents[1] / "Dockerfile").read_text()
    allowed = re.search(r"--forwarded-allow-ips='([^']+)'", cmd).group(1)
    assert allowed != "*"
    seen = []

    @app.get("/api/v1/_test/ip")
    def ip(request: __import__("fastapi").Request):
        seen.append(request.client.host)
        return {}

    wrapped = ProxyHeadersMiddleware(app, trusted_hosts=allowed)
    # client → edge Caddy (172.18.0.2) → inner Caddy (172.19.0.3, the peer uvicorn sees) → api
    with TestClient(wrapped, client=("172.19.0.3", 5000)) as c:
        c.get("/api/v1/_test/ip", headers={"X-Forwarded-For": "6.6.6.6, 203.0.113.7, 172.18.0.2"})
        c.get("/api/v1/_test/ip", headers={"X-Forwarded-For": "203.0.113.7, 172.18.0.2"})
    assert seen == ["203.0.113.7", "203.0.113.7"]
