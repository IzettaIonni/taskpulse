"""/auth/* and /me."""
from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DbSession

from app import errors, models
from app.db import Db
from app.ids import new_id
from app.ratelimit import login_limiter
from app.schemas import LoginIn, RegisterIn, SessionOut, UpdateMeIn, UserOut
from app.security import (DUMMY_HASH, bearer_token, current_user, hash_password, hash_token, issue_session,
                          verify_password)

router = APIRouter(tags=["Auth"])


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
        if body.full_name is None:
            raise errors.validation({"fullName": "Full name must be 2–80 characters."})
        me.full_name = body.full_name
    if "email_reminders" in fields:
        if body.email_reminders is None:
            raise errors.validation({"emailReminders": "emailReminders must be true or false."})
        me.email_reminders = body.email_reminders
    db.flush()
    return me
