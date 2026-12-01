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


# ---------- workspaces ----------
PROJECT_ROLES = ("PM", "DEV", "UX", "QA", "OTHER")


def _ws_name(v: str) -> str:
    v = v.strip()
    if not 2 <= len(v) <= 80:
        raise ValueError("Name must be 2–80 characters.")
    return v


def _course_code(v: str) -> str:
    v = v.strip()
    if not 1 <= len(v) <= 20:
        raise ValueError("Course code is required (max 20).")
    return v


def _sprint(v: str) -> str:
    v = v.strip()
    if not 1 <= len(v) <= 40:
        raise ValueError("Sprint label is required (max 40).")
    return v


def _project_role(v: str) -> str:
    if v not in PROJECT_ROLES:
        raise ValueError("Choose your project role.")
    return v


class MyMembership(CamelModel):
    member_role: str
    project_role: str | None


class WorkspaceOut(CamelModel):
    id: str
    name: str
    course_code: str
    invite_code: str
    current_sprint: str
    sprints: list[str]
    owner_id: str
    member_count: int
    max_members: int
    created_at: datetime
    my_membership: MyMembership


class MemberOut(CamelModel):
    user_id: str
    full_name: str
    email: str
    member_role: str
    project_role: str | None
    joined_at: datetime


class CreateWorkspaceIn(CamelModel):
    name: str
    course_code: str
    project_role: str

    _n = field_validator("name")(_ws_name)
    _c = field_validator("course_code")(_course_code)
    _r = field_validator("project_role")(_project_role)


class UpdateWorkspaceIn(CamelModel):
    name: str | None = None
    course_code: str | None = None
    current_sprint: str | None = None

    @field_validator("name")
    @classmethod
    def _n(cls, v): return None if v is None else _ws_name(v)

    @field_validator("course_code")
    @classmethod
    def _c(cls, v): return None if v is None else _course_code(v)

    @field_validator("current_sprint")
    @classmethod
    def _s(cls, v): return None if v is None else _sprint(v)


class JoinWorkspaceIn(CamelModel):
    invite_code: str
    project_role: str | None = None


class UpdateMyMembershipIn(CamelModel):
    project_role: str

    _r = field_validator("project_role")(_project_role)
