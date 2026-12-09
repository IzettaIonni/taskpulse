"""/workspaces*, membership and invite codes (contract §3 rules 1–3, 9)."""
from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DbSession

from app import demo, errors, models
from app.access import MAX_MEMBERS, get_access, seats_taken
from app.db import Db
from app.ids import new_id, new_invite_code
from app.schemas import (PROJECT_ROLES, WIP_COLUMNS, CreateWorkspaceIn, JoinWorkspaceIn, MemberOut, MyMembership,
                         UpdateMyMembershipIn, UpdateWorkspaceIn, WipLimits, WorkspaceOut)
from app.routers.demo import forbid_for_demo
from app.security import current_user

router = APIRouter(tags=["Workspaces"])


def sprints_of(ws: models.Workspace) -> list[str]:
    history = list(ws.sprints or [])
    if ws.current_sprint not in history:
        history.append(ws.current_sprint)
    return history


def workspace_out(db: DbSession, ws: models.Workspace, user: models.User) -> WorkspaceOut:
    mine = db.get(models.Membership, (ws.id, user.id))
    return WorkspaceOut(
        id=ws.id, name=ws.name, course_code=ws.course_code, invite_code=ws.invite_code,
        current_sprint=ws.current_sprint, sprints=sprints_of(ws), owner_id=ws.owner_id,
        member_count=seats_taken(db, ws.id), max_members=MAX_MEMBERS, created_at=ws.created_at,
        wip_limits=WipLimits(**{c: (ws.wip_limits or {}).get(c) for c in WIP_COLUMNS}),
        my_membership=MyMembership(member_role=mine.member_role if mine else "observer",
                                   project_role=mine.project_role if mine else None),
    )


def member_out(m: models.Membership, u: models.User) -> MemberOut:
    return MemberOut(user_id=u.id, full_name=u.full_name, email=u.email, member_role=m.member_role,
                     project_role=m.project_role, joined_at=m.joined_at)


@router.get("/workspaces", response_model=list[WorkspaceOut])
def list_workspaces(db: Db, me: models.User = Depends(current_user)):
    rows = db.execute(
        select(models.Workspace).join(models.Membership, models.Membership.workspace_id == models.Workspace.id)
        .where(models.Membership.user_id == me.id).order_by(models.Workspace.created_at)
    ).scalars()
    return [workspace_out(db, ws, me) for ws in rows]


@router.post("/workspaces", status_code=201, response_model=WorkspaceOut)
def create_workspace(body: CreateWorkspaceIn, db: Db, me: models.User = Depends(current_user)):
    if me.account_role != "student":
        raise errors.forbidden("Only students can create workspaces. Instructors join with an invite code.")
    code = new_invite_code()
    while db.execute(select(models.Workspace.id).where(models.Workspace.invite_code == code)).first():
        code = new_invite_code()
    ws = models.Workspace(id=new_id("ws"), name=body.name, course_code=body.course_code, invite_code=code,
                          current_sprint="Sprint 1", sprints=["Sprint 1"], owner_id=me.id)
    db.add(ws)
    db.flush()
    db.add(models.Membership(workspace_id=ws.id, user_id=me.id, member_role="owner", project_role=body.project_role))
    db.flush()
    db.refresh(ws)
    return workspace_out(db, ws, me)


@router.post("/workspaces/join", response_model=WorkspaceOut)
def join_workspace(body: JoinWorkspaceIn, db: Db, me: models.User = Depends(current_user)):
    code = body.invite_code.strip().upper()
    if not code:
        raise errors.validation({"inviteCode": "Invite code is required."})
    # Row lock: two simultaneous joins on the last seat must not both succeed (Review Focus 2).
    ws = db.execute(select(models.Workspace).where(func.upper(models.Workspace.invite_code) == code)
                    .with_for_update()).scalar_one_or_none()
    if ws is None:
        raise errors.ApiError(404, "INVITE_NOT_FOUND", f'No workspace found with invite code "{code}".')
    if db.get(models.Membership, (ws.id, me.id)):
        return workspace_out(db, ws, me)
    if ws.id not in demo.WORKSPACE_IDS and ws.owner_id not in demo.USER_IDS:
        forbid_for_demo(me, "join real teams")  # the nightly refresh removes demo accounts with everything they touch
    if me.account_role == "instructor":
        db.add(models.Membership(workspace_id=ws.id, user_id=me.id, member_role="observer", project_role=None))
    else:
        if body.project_role not in PROJECT_ROLES:
            raise errors.validation({"projectRole": "Choose your project role."})
        if seats_taken(db, ws.id) >= MAX_MEMBERS:
            raise errors.conflict("WORKSPACE_FULL", f"Workspace is full (max {MAX_MEMBERS} members).")
        db.add(models.Membership(workspace_id=ws.id, user_id=me.id, member_role="member", project_role=body.project_role))
    db.flush()
    return workspace_out(db, ws, me)


@router.get("/workspaces/{workspace_id}", response_model=WorkspaceOut)
def get_workspace(workspace_id: str, db: Db, me: models.User = Depends(current_user)):
    ws, _ = get_access(db, me, workspace_id)
    return workspace_out(db, ws, me)


@router.patch("/workspaces/{workspace_id}", response_model=WorkspaceOut)
def update_workspace(workspace_id: str, body: UpdateWorkspaceIn, db: Db, me: models.User = Depends(current_user)):
    ws, _ = get_access(db, me, workspace_id, write=True, lock=True)
    fields = body.model_fields_set
    if not fields:
        raise errors.validation({"_": "Nothing to update."})
    for attr, key in (("name", "name"), ("course_code", "courseCode"), ("current_sprint", "currentSprint"),
                      ("wip_limits", "wipLimits")):
        if attr in fields and getattr(body, attr) is None:
            raise errors.validation({key: "This field cannot be null."})
    if "name" in fields:
        ws.name = body.name
    if "course_code" in fields:
        ws.course_code = body.course_code
    if "wip_limits" in fields:
        # Only the columns named in the request change; null removes that column's limit.
        limits = dict(ws.wip_limits or {})
        for col in body.wip_limits.model_fields_set:
            value = getattr(body.wip_limits, col)
            if value is None:
                limits.pop(col, None)
            else:
                limits[col] = value
        ws.wip_limits = limits
    if "current_sprint" in fields and body.current_sprint != ws.current_sprint:
        history = [s for s in sprints_of(ws) if s != body.current_sprint]  # a re-opened label moves to the end
        ws.sprints = history + [body.current_sprint]
        ws.current_sprint = body.current_sprint
    db.flush()
    return workspace_out(db, ws, me)


@router.get("/workspaces/{workspace_id}/members", response_model=list[MemberOut])
def list_members(workspace_id: str, db: Db, me: models.User = Depends(current_user)):
    get_access(db, me, workspace_id)
    rows = db.execute(
        select(models.Membership, models.User).join(models.User, models.User.id == models.Membership.user_id)
        .where(models.Membership.workspace_id == workspace_id).order_by(models.Membership.joined_at)
    ).all()
    return [member_out(m, u) for m, u in rows]


@router.patch("/workspaces/{workspace_id}/members/me", response_model=MemberOut)
def update_my_membership(workspace_id: str, body: UpdateMyMembershipIn, db: Db, me: models.User = Depends(current_user)):
    _, membership = get_access(db, me, workspace_id, write=True)
    membership.project_role = body.project_role
    db.flush()
    return member_out(membership, me)
