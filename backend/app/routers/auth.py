"""/auth/* and /me."""
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DbSession

from app import errors, models
from app.db import Db
from app.ids import new_id
from app.config import Settings, get_settings
from app.ratelimit import login_limiter, reset_limiter
from app.reminders import send_email
from app.routers.demo import forbid_for_demo, is_demo_account
from app.schemas import (LoginIn, PasswordResetConfirmIn, PasswordResetIn, RegisterIn, SessionOut, UpdateMeIn,
                         UserOut)
from app.security import (DUMMY_HASH, bearer_token, current_user, hash_password, hash_token, issue_session,
                          verify_password)

router = APIRouter(tags=["Auth"])
log = logging.getLogger("taskpulse.auth")


@router.post("/auth/register", status_code=201, response_model=SessionOut)
def register(body: RegisterIn, db: Db):
    taken = errors.conflict("EMAIL_TAKEN", "An account with this email already exists.")
    if db.execute(select(models.User.id).where(models.User.email == body.email)).first():
        raise taken
    user = models.User(id=new_id("u"), full_name=body.full_name, email=body.email,
                       password_hash=hash_password(body.password), account_role=body.account_role, email_reminders=True)
    try:
        with db.begin_nested():  # a simultaneous registration with the same email hits the unique constraint
            db.add(user)
            db.flush()
    except IntegrityError:
        raise taken from None
    token = issue_session(db, user)
    db.flush()
    db.refresh(user)
    return SessionOut(token=token, user=UserOut.model_validate(user))


@router.post("/auth/login", response_model=SessionOut)
def login(body: LoginIn, request: Request, db: Db):
    email = body.email.strip().lower()
    if not email or not body.password:
        raise errors.validation({"email": "Email and password are required."})
    # Client IP: behind Caddy, uvicorn --proxy-headers takes it from X-Forwarded-For.
    key = (request.client.host if request.client else "unknown", email)
    wait = login_limiter.retry_after(key)
    if wait is not None:  # checked before bcrypt: a blocked guesser costs no CPU
        raise errors.too_many_attempts(wait)
    user = db.execute(select(models.User).where(models.User.email == email)).scalar_one_or_none()
    ok = verify_password(body.password, user.password_hash if user else DUMMY_HASH)
    if not user or not ok:
        login_limiter.fail(key)
        raise errors.invalid_credentials()
    login_limiter.reset(key)
    token = issue_session(db, user)
    return SessionOut(token=token, user=UserOut.model_validate(user))


def _deliver_reset_link(settings: Settings, email: str, link: str) -> None:
    """Runs after the response is sent, so the reply time doesn't reveal whether the email exists."""
    ttl = settings.reset_token_ttl_minutes
    body = (f"Someone asked to reset the password of your TaskPulse account.\n\n"
            f"Open this link within {ttl} minutes to choose a new password:\n{link}\n\n"
            "If it wasn't you, ignore this email: your password stays the same.\n\n— TaskPulse")
    if settings.reset_token_sink == "file" and settings.app_env != "production":
        os.makedirs(os.path.dirname(settings.reset_token_file) or ".", exist_ok=True)
        with open(settings.reset_token_file, "a", encoding="utf-8") as f:
            f.write(f"{email} {link}\n")
    if not settings.smtp_host:
        # Without SMTP the operator reads the link from the api log (docker compose logs api) and passes it on.
        log.warning("[password-reset] SMTP not configured; link for %s: %s", email, link)
    try:
        send_email(settings, email, "Reset your TaskPulse password", body)
    except Exception:  # noqa: BLE001 — a mail outage must not turn into a 500 or reveal anything
        log.exception("Could not send the password reset email to %s", email)


@router.post("/auth/password-reset", status_code=204)
def request_password_reset(body: PasswordResetIn, request: Request, db: Db, background: BackgroundTasks):
    """Always 204: the caller learns nothing about which emails have accounts (Review Focus 4)."""
    settings = get_settings()
    key = (request.client.host if request.client else "unknown", body.email)
    if reset_limiter.retry_after(key) is not None:
        return Response(status_code=204)
    reset_limiter.fail(key)
    user = db.execute(select(models.User).where(models.User.email == body.email)).scalar_one_or_none()
    if user is not None and not is_demo_account(user):  # the shared demo password must keep working
        token = secrets.token_urlsafe(32)
        now = datetime.now(timezone.utc)
        db.add(models.PasswordReset(token_hash=hash_token(token), user_id=user.id, created_at=now,
                                    expires_at=now + timedelta(minutes=settings.reset_token_ttl_minutes)))
        origin = (settings.public_url or str(request.base_url)).rstrip("/")
        background.add_task(_deliver_reset_link, settings, user.email, f"{origin}/#/reset/{token}")
    return Response(status_code=204)


@router.post("/auth/password-reset/confirm", status_code=204)
def confirm_password_reset(body: PasswordResetConfirmIn, db: Db):
    invalid = errors.ApiError(422, "INVALID_RESET_TOKEN",
                              "This reset link is invalid or has expired. Ask for a new one.")
    if "\x00" in body.token or len(body.token) > 200:
        raise invalid
    now = datetime.now(timezone.utc)
    reset = db.execute(select(models.PasswordReset).where(models.PasswordReset.token_hash == hash_token(body.token))
                       .with_for_update()).scalar_one_or_none()  # two simultaneous confirms: only one wins
    if reset is None or reset.used_at is not None or reset.expires_at <= now:
        raise invalid
    user = db.get(models.User, reset.user_id)
    user.password_hash = hash_password(body.new_password)
    # Single use, and any other outstanding links for this account die with it.
    db.execute(update(models.PasswordReset).where(models.PasswordReset.user_id == user.id,
                                                  models.PasswordReset.used_at.is_(None)).values(used_at=now))
    db.execute(delete(models.Session).where(models.Session.user_id == user.id))
    login_limiter.reset_email(user.email)
    return Response(status_code=204)


@router.post("/auth/logout", status_code=204)
def logout(db: Db, token: str = Depends(bearer_token), _: models.User = Depends(current_user)):
    db.execute(delete(models.Session).where(models.Session.token_hash == hash_token(token)))
    return Response(status_code=204)


@router.get("/me", response_model=UserOut)
def get_me(me: models.User = Depends(current_user)):
    return me


@router.patch("/me", response_model=UserOut)
def update_me(body: UpdateMeIn, db: Db, me: models.User = Depends(current_user)):
    fields = body.model_fields_set
    if not fields:
        raise errors.validation({"_": "Nothing to update."})
    if "full_name" in fields:
        forbid_for_demo(me, "change their name")
        if body.full_name is None:
            raise errors.validation({"fullName": "Full name must be 2–80 characters."})
        me.full_name = body.full_name
    if "email_reminders" in fields:
        if body.email_reminders is None:
            raise errors.validation({"emailReminders": "emailReminders must be true or false."})
        me.email_reminders = body.email_reminders
    db.flush()
    return me
