from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from tests.conftest import auth, register


def test_register_returns_201_session_and_user(client):
    res = client.post("/api/v1/auth/register", json={
        "fullName": "Aida K", "email": "aida@uni.kz", "password": "password123", "accountRole": "student"})
    assert res.status_code == 201
    body = res.json()
    assert isinstance(body["token"], str) and len(body["token"]) >= 32
    user = body["user"]
    assert user["fullName"] == "Aida K" and user["accountRole"] == "student"
    assert user["emailReminders"] is True
    assert set(user) == {"id", "fullName", "email", "accountRole", "createdAt", "emailReminders"}


def test_register_normalizes_email(client):
    _, user = register(client, email="  PM@Demo.Test ")
    assert user["email"] == "pm@demo.test"
    res = client.post("/api/v1/auth/login", json={"email": "pm@demo.test", "password": "password123"})
    assert res.status_code == 200


def test_register_duplicate_email_409_email_taken(client):
    register(client, email="dup@uni.kz")
    res = client.post("/api/v1/auth/register", json={
        "fullName": "Other", "email": "DUP@uni.kz", "password": "password123", "accountRole": "student"})
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "EMAIL_TAKEN"


def test_register_short_password_422_details_password(client):
    res = client.post("/api/v1/auth/register", json={
        "fullName": "Aida", "email": "a@uni.kz", "password": "short", "accountRole": "student"})
    assert res.status_code == 422
    err = res.json()["error"]
    assert err["code"] == "VALIDATION_ERROR"
    assert err["details"]["password"] == "Password must be at least 8 characters."


def test_register_invalid_role_and_email(client):
    res = client.post("/api/v1/auth/register", json={
        "fullName": "Aida", "email": "not-an-email", "password": "password123", "accountRole": "admin"})
    details = res.json()["error"]["details"]
    assert res.status_code == 422 and {"email", "accountRole"} <= set(details)


def test_login_wrong_password_401_invalid_credentials(client):
    register(client, email="x@uni.kz")
    res = client.post("/api/v1/auth/login", json={"email": "x@uni.kz", "password": "wrongpass"})
    assert res.status_code == 401
    assert res.json()["error"] == {"code": "INVALID_CREDENTIALS", "message": "Incorrect email or password."}


def test_login_unknown_email_same_error(client):
    res = client.post("/api/v1/auth/login", json={"email": "nobody@uni.kz", "password": "whatever1"})
    assert res.status_code == 401
    assert res.json()["error"] == {"code": "INVALID_CREDENTIALS", "message": "Incorrect email or password."}


def test_me_requires_token(client):
    for headers in ({}, {"Authorization": "Bearer nonsense"}, {"Authorization": "Token abc"}, {"Authorization": "Bearer "}):
        res = client.get("/api/v1/me", headers=headers)
        assert res.status_code == 401, headers
        assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_me_returns_profile(client):
    token, user = register(client)
    res = client.get("/api/v1/me", headers=auth(token))
    assert res.status_code == 200 and res.json() == user


def test_logout_invalidates_token(client):
    token, _ = register(client)
    assert client.post("/api/v1/auth/logout", headers=auth(token)).status_code == 204
    assert client.get("/api/v1/me", headers=auth(token)).status_code == 401


def test_patch_me_partial(client):
    token, user = register(client, name="Original Name")
    res = client.patch("/api/v1/me", headers=auth(token), json={"emailReminders": False})
    assert res.status_code == 200
    assert res.json()["emailReminders"] is False and res.json()["fullName"] == "Original Name"

    res = client.patch("/api/v1/me", headers=auth(token), json={"fullName": "A"})
    assert res.status_code == 422 and "fullName" in res.json()["error"]["details"]

    res = client.patch("/api/v1/me", headers=auth(token), json={})
    assert res.status_code == 422

    res = client.patch("/api/v1/me", headers=auth(token), json={"emailReminders": "yes"})
    assert res.status_code == 422 and "emailReminders" in res.json()["error"]["details"]


def test_expired_session_is_401(client, db_engine):
    token, _ = register(client)
    with db_engine.begin() as conn:
        conn.execute(text("UPDATE sessions SET expires_at = :t"), {"t": datetime.now(timezone.utc) - timedelta(minutes=1)})
    assert client.get("/api/v1/me", headers=auth(token)).status_code == 401


def test_token_is_not_stored_in_plain_text(client, db_engine):
    token, _ = register(client)
    with db_engine.connect() as conn:
        stored = conn.execute(text("SELECT token_hash FROM sessions")).scalars().all()
    assert token not in stored


def test_long_multibyte_password_does_not_crash(client):
    password = "пароль" * 20  # 120 characters, 240 bytes in UTF-8 (bcrypt itself caps input at 72 bytes)
    _, user = register(client, email="long@uni.kz", password=password)
    assert client.post("/api/v1/auth/login", json={"email": "long@uni.kz", "password": password}).status_code == 200
    # Passwords differing only after byte 72 must not be treated as equal.
    other = "пароль" * 19 + "ПАРОЛЬ"
    assert client.post("/api/v1/auth/login", json={"email": "long@uni.kz", "password": other}).status_code == 401


def test_concurrent_duplicate_registration_is_409_not_500(app, monkeypatch):
    import threading
    import time

    from fastapi.testclient import TestClient

    from app.routers import auth as auth_router

    real_hash = auth_router.hash_password
    monkeypatch.setattr(auth_router, "hash_password", lambda pw: (time.sleep(0.3), real_hash(pw))[1])
    codes, barrier = [], threading.Barrier(2)

    def worker():
        c = TestClient(app, raise_server_exceptions=False)
        barrier.wait()
        codes.append(c.post("/api/v1/auth/register", json={
            "fullName": "Twin", "email": "twin@uni.kz", "password": "password123", "accountRole": "student"}).status_code)

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads: t.start()
    for t in threads: t.join()
    assert sorted(codes) == [201, 409]
