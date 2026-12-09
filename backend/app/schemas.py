"""Request/response models. JSON is camelCase (contract), Python attributes are snake_case."""
import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, StrictBool, field_validator
from pydantic.alias_generators import to_camel

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _has_nul(value) -> bool:
    if isinstance(value, str):
        return "\x00" in value
    if isinstance(value, (list, tuple)):
        return any(_has_nul(v) for v in value)
    return False


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)

    @field_validator("*", mode="before", check_fields=False)
    @classmethod
    def _no_nul(cls, v):
        """PostgreSQL text cannot store NUL; reject it as invalid input instead of failing in the database."""
        if _has_nul(v):
            raise ValueError("Text must not contain NUL characters.")
        return v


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


def _new_password(v: str) -> str:
    if not 8 <= len(v) <= 128:
        raise ValueError("Password must be at least 8 characters.")
    return v


class PasswordResetIn(CamelModel):
    email: str

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip().lower()
        if len(v) > 120 or not EMAIL_RE.match(v):
            raise ValueError("Enter a valid email address.")
        return v


class PasswordResetConfirmIn(CamelModel):
    token: str
    new_password: str

    _p = field_validator("new_password")(_new_password)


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


WIP_COLUMNS = ("todo", "in_progress", "review")  # "done" is never limited


class WipLimits(BaseModel):
    """Keys are column (status) ids, so they stay snake_case like the status values themselves."""
    model_config = ConfigDict(extra="forbid")
    todo: int | None = None
    in_progress: int | None = None
    review: int | None = None

    @field_validator("todo", "in_progress", "review", mode="before")
    @classmethod
    def _limit(cls, v, info):
        if v is None:
            return None
        if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= 50:
            raise ValueError(f"{info.field_name} limit must be a whole number 1–50, or null for no limit.")
        return v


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
    wip_limits: WipLimits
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
    wip_limits: WipLimits | None = None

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


# ---------- tasks ----------
import datetime as _dt  # noqa: E402

STATUSES = ("todo", "in_progress", "review", "done")
PRIORITIES = ("low", "medium", "high", "critical")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _title(v: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError("Title is required.")
    if len(v) > 200:
        raise ValueError("Title must be at most 200 characters.")
    return v


def _description(v: str) -> str:
    if len(v) > 2000:
        raise ValueError("Description must be text up to 2000 characters.")
    return v.strip()


def _status(v: str) -> str:
    if v not in STATUSES:
        raise ValueError(f"Status must be one of {', '.join(STATUSES)}.")
    return v


def _priority(v: str) -> str:
    if v not in PRIORITIES:
        raise ValueError(f"Priority must be one of {', '.join(PRIORITIES)}.")
    return v


def _due_date(v: str) -> _dt.date:
    """Strict YYYY-MM-DD calendar date (Pydantic's lax date parsing would also accept timestamps)."""
    try:
        if not DATE_RE.match(v):
            raise ValueError
        return _dt.date.fromisoformat(v)
    except ValueError:
        raise ValueError("Due date is required (YYYY-MM-DD).") from None


class Raci(CamelModel):
    responsible_id: str
    accountable_id: str
    consulted_ids: list[str] = []
    informed_ids: list[str] = []


class TaskIn(CamelModel):
    title: str
    description: str = ""
    status: str = "todo"
    priority: str = "medium"
    due_date: str
    raci: Raci

    _t = field_validator("title")(_title)
    _d = field_validator("description")(_description)
    _s = field_validator("status")(_status)
    _p = field_validator("priority")(_priority)
    _dd = field_validator("due_date")(_due_date)


class TaskPatch(CamelModel):
    title: str | None = None
    description: str | None = None
    status: str | None = None
    priority: str | None = None
    due_date: str | None = None
    raci: Raci | None = None

    @field_validator("title")
    @classmethod
    def _t(cls, v): return None if v is None else _title(v)

    @field_validator("description")
    @classmethod
    def _d(cls, v): return None if v is None else _description(v)

    @field_validator("status")
    @classmethod
    def _s(cls, v): return None if v is None else _status(v)

    @field_validator("priority")
    @classmethod
    def _p(cls, v): return None if v is None else _priority(v)

    @field_validator("due_date")
    @classmethod
    def _dd(cls, v): return None if v is None else _due_date(v)


class TaskOut(CamelModel):
    id: str
    workspace_id: str
    title: str
    description: str
    status: str
    priority: str
    due_date: _dt.date
    raci: Raci
    created_by: str
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None


# ---------- peer reviews ----------
from pydantic import StrictInt  # noqa: E402


def _rating(v: int, info) -> int:
    if not 1 <= v <= 5:
        raise ValueError(f"{info.field_name} must be an integer 1–5.")
    return v


class PeerReviewIn(CamelModel):
    reviewee_id: str
    sprint: str | None = None
    technical: StrictInt
    communication: StrictInt
    reliability: StrictInt
    comment: str | None = ""

    _r = field_validator("technical", "communication", "reliability")(_rating)

    @field_validator("comment")
    @classmethod
    def _comment(cls, v: str | None) -> str:
        v = v or ""
        if len(v) > 1000:
            raise ValueError("Comment must be up to 1000 characters.")
        return v.strip()

    @field_validator("sprint")
    @classmethod
    def _sprint(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        if len(v) > 40:
            raise ValueError("Sprint label too long.")
        return v or None


class PeerReviewOut(CamelModel):
    """Deliberately has no reviewerId: reviews are anonymous (contract §3 rule 8)."""
    id: str
    workspace_id: str
    sprint: str
    reviewee_id: str
    technical: int
    communication: int
    reliability: int
    comment: str
    created_at: datetime


class SummaryMember(CamelModel):
    user_id: str
    review_count: int
    given_count: int
    average: float | None
    technical: float | None
    communication: float | None
    reliability: float | None


class SummaryComment(CamelModel):
    reviewee_id: str
    comment: str
    technical: int
    communication: int
    reliability: int


class PeerReviewSummaryOut(CamelModel):
    sprint: str
    members: list[SummaryMember]
    comments: list[SummaryComment]


# ---------- demo (contract v1.3) ----------
class DemoAccountOut(CamelModel):
    email: str
    full_name: str
    role: str


class DemoInfoOut(CamelModel):
    password: str
    accounts: list[DemoAccountOut]
    resets: str
