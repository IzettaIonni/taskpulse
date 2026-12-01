"""Request/response models. JSON is camelCase (contract), Python attributes are snake_case."""
import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, StrictBool, field_validator
from pydantic.alias_generators import to_camel

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


def _full_name(v: str) -> str:
    v = v.strip()
    if not 2 <= len(v) <= 80:
        raise ValueError("Full name must be 2–80 characters.")
    return v


# ---------- auth ----------
class UserOut(CamelModel):
    id: str
    full_name: str
    email: str
    account_role: str
    created_at: datetime
    email_reminders: bool


class SessionOut(CamelModel):
    token: str
    user: UserOut


class RegisterIn(CamelModel):
    full_name: str
    email: str
    password: str
    account_role: str

    _name = field_validator("full_name")(_full_name)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip().lower()
        if len(v) > 120 or not EMAIL_RE.match(v):
            raise ValueError("Enter a valid email address.")
        return v

    @field_validator("password")
    @classmethod
    def _password(cls, v: str) -> str:
        if not 8 <= len(v) <= 128:
            raise ValueError("Password must be at least 8 characters.")
        return v

    @field_validator("account_role")
    @classmethod
    def _role(cls, v: str) -> str:
        if v not in ("student", "instructor"):
            raise ValueError("Choose student or instructor.")
        return v


class LoginIn(CamelModel):
    email: str
    password: str


class UpdateMeIn(CamelModel):
    full_name: str | None = None
    email_reminders: StrictBool | None = None

    @field_validator("full_name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        return None if v is None else _full_name(v)
