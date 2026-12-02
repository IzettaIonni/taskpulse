"""Passwords (bcrypt) and opaque bearer sessions (only sha256(token) is stored)."""
import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session as DbSession

from app import errors, models
from app.config import get_settings
from app.db import get_db


def _prehash(password: str) -> bytes:
    """bcrypt only reads the first 72 bytes (and bcrypt>=5 refuses longer input). The contract allows 128 characters,
    i.e. up to ~512 UTF-8 bytes, so hash first: base64(sha256) is 44 bytes and keeps every character significant."""
    return base64.b64encode(hashlib.sha256(password.encode()).digest())


def hash_password(password: str) -> str:
    return bcrypt.hashpw(_prehash(password), bcrypt.gensalt(rounds=get_settings().bcrypt_rounds)).decode()


def verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(_prehash(password), hashed.encode())


# Compared against when the email is unknown, so response time doesn't reveal which emails exist.
DUMMY_HASH = hash_password("timing-equaliser-not-a-real-password")


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_session(db: DbSession, user: models.User) -> str:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    db.add(models.Session(token_hash=hash_token(token), user_id=user.id, created_at=now,
                          expires_at=now + timedelta(days=get_settings().session_ttl_days)))
    return token


def bearer_token(authorization: str | None = Header(default=None)) -> str:
    if not authorization:
        raise errors.unauthorized()
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise errors.unauthorized()
    return token.strip()


def current_user(token: str = Depends(bearer_token), db: DbSession = Depends(get_db)) -> models.User:
    row = db.execute(
        select(models.User)
        .join(models.Session, models.Session.user_id == models.User.id)
        .where(models.Session.token_hash == hash_token(token), models.Session.expires_at > datetime.now(timezone.utc))
    ).scalar_one_or_none()
    if row is None:
        raise errors.unauthorized()
    return row
