"""Workspace access rules shared by every workspace-scoped route (contract §2)."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DbSession

from app import errors, models

MAX_MEMBERS = 6


def get_access(db: DbSession, user: models.User, workspace_id: str, *, write: bool = False,
               lock: bool = False) -> tuple[models.Workspace, models.Membership]:
    """Non-members get 404 (not 403) so they can't probe which workspaces exist; observers are read-only."""
    if "\x00" in workspace_id:  # cannot exist; PostgreSQL would reject the query
        raise errors.not_found("Workspace")
    q = select(models.Workspace).where(models.Workspace.id == workspace_id)
    ws = db.execute(q.with_for_update() if lock else q).scalar_one_or_none()
    membership = ws and db.get(models.Membership, (ws.id, user.id))
    if ws is None or membership is None:
        raise errors.not_found("Workspace")
    if write and membership.member_role == "observer":
        raise errors.read_only()
    return ws, membership


def seats_taken(db: DbSession, workspace_id: str) -> int:
    return db.execute(
        select(func.count()).select_from(models.Membership)
        .where(models.Membership.workspace_id == workspace_id, models.Membership.member_role != "observer")
    ).scalar_one()


def seat_member_ids(db: DbSession, workspace_id: str) -> set[str]:
    return set(db.execute(
        select(models.Membership.user_id)
        .where(models.Membership.workspace_id == workspace_id, models.Membership.member_role != "observer")
    ).scalars())
