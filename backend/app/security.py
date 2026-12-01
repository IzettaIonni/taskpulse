"""Passwords (bcrypt) and opaque bearer sessions (only sha256(token) is stored)."""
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


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=get_settings().bcrypt_rounds)).decode()


def verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode(), hashed.encode())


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
