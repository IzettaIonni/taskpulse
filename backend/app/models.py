"""Database tables. Column names are snake_case; the API layer (schemas.py) exposes camelCase."""
from datetime import date, datetime

from sqlalchemy import (
    ARRAY, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, SmallInteger, Text,
    UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


def _ts() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("account_role IN ('student','instructor')", name="ck_users_account_role"),)

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    email: Mapped[str] = mapped_column(Text, nullable=False, unique=True)  # stored trimmed + lower-cased
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    account_role: Mapped[str] = mapped_column(Text, nullable=False)
    email_reminders: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    created_at: Mapped[datetime] = _ts()


class Session(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[str] = mapped_column(Text, primary_key=True)  # sha256 of the bearer token
    user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[datetime] = _ts()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class PasswordReset(Base):
    """One-time password reset link (contract v1.2). Only sha256(token) is stored, like sessions."""
    __tablename__ = "password_resets"

    token_hash: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[datetime] = _ts()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Workspace(Base):
    __tablename__ = "workspaces"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    course_code: Mapped[str] = mapped_column(Text, nullable=False)
    invite_code: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    current_sprint: Mapped[str] = mapped_column(Text, nullable=False)
    sprints: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)  # history, last == current_sprint
    owner_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id"), nullable=False)
    # {"todo"|"in_progress"|"review": int 1–50}; a missing key means no limit. "done" is never limited.
    wip_limits: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}", default=dict)
    created_at: Mapped[datetime] = _ts()


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (
        CheckConstraint("member_role IN ('owner','member','observer')", name="ck_memberships_member_role"),
        CheckConstraint("project_role IS NULL OR project_role IN ('PM','DEV','UX','QA','OTHER')", name="ck_memberships_project_role"),
    )

    workspace_id: Mapped[str] = mapped_column(Text, ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    member_role: Mapped[str] = mapped_column(Text, nullable=False)
    project_role: Mapped[str | None] = mapped_column(Text, nullable=True)
    joined_at: Mapped[datetime] = _ts()


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint("status IN ('todo','in_progress','review','done')", name="ck_tasks_status"),
        CheckConstraint("priority IN ('low','medium','high','critical')", name="ck_tasks_priority"),
        Index("ix_tasks_workspace_created", "workspace_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    workspace_id: Mapped[str] = mapped_column(Text, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    status: Mapped[str] = mapped_column(Text, nullable=False)
    priority: Mapped[str] = mapped_column(Text, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    responsible_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id"), nullable=False)
    accountable_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id"), nullable=False)
    # MVP trade-off: C/I as arrays without FK; membership is validated in app code (routers/tasks.py).
    consulted_ids: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    informed_ids: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    created_by: Mapped[str] = mapped_column(Text, ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = _ts()
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PeerReview(Base):
    __tablename__ = "peer_reviews"
    __table_args__ = (
        UniqueConstraint("workspace_id", "sprint", "reviewer_id", "reviewee_id", name="uq_peer_reviews_once_per_sprint"),
        CheckConstraint("technical BETWEEN 1 AND 5", name="ck_peer_reviews_technical"),
        CheckConstraint("communication BETWEEN 1 AND 5", name="ck_peer_reviews_communication"),
        CheckConstraint("reliability BETWEEN 1 AND 5", name="ck_peer_reviews_reliability"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    workspace_id: Mapped[str] = mapped_column(Text, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    sprint: Mapped[str] = mapped_column(Text, nullable=False)
    reviewer_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    reviewee_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    technical: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    communication: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    reliability: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    created_at: Mapped[datetime] = _ts()


class ReminderLog(Base):
    __tablename__ = "reminder_log"

    task_id: Mapped[str] = mapped_column(Text, ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    sent_on: Mapped[date] = mapped_column(Date, primary_key=True)
