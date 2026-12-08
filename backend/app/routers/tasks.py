"""/workspaces/{id}/tasks* with RACI rules (contract §3 rules 4–6)."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DbSession

from app import errors, models
from app.access import get_access, seat_member_ids
from app.db import Db
from app.ids import new_id
from app.schemas import Raci, TaskIn, TaskOut, TaskPatch
from app.security import current_user

router = APIRouter(tags=["Tasks"])


def validate_raci(raci: Raci, seat_ids: set[str]) -> None:
    """Exactly one R and one A; everyone must hold a team seat (observers can't be assigned); no duplicates in C/I."""
    if raci.responsible_id not in seat_ids:
        raise errors.validation({"raci": "Exactly one Responsible (R) team member is required."})
    if raci.accountable_id not in seat_ids:
        raise errors.validation({"raci": "Exactly one Accountable (A) team member is required."})
    if any(uid not in seat_ids for uid in [*raci.consulted_ids, *raci.informed_ids]):
        raise errors.validation({"raci": "Consulted/Informed must be team members of this workspace."})
    if len(set(raci.consulted_ids)) != len(raci.consulted_ids) or len(set(raci.informed_ids)) != len(raci.informed_ids):
        raise errors.validation({"raci": "Duplicate people in Consulted/Informed."})


COLUMN_LABELS = {"todo": "To Do", "in_progress": "In Progress", "review": "Review", "done": "Done"}


def check_wip_limit(db: DbSession, ws: models.Workspace, status: str) -> None:
    """Refuses a task *entering* a column that is at its limit (callers skip moves within the column).
    The workspace row is locked by the caller, so two simultaneous moves can't both take the last slot."""
    limit = (ws.wip_limits or {}).get(status)
    if not limit:
        return
    count = db.execute(select(func.count()).select_from(models.Task)
                       .where(models.Task.workspace_id == ws.id, models.Task.status == status)).scalar_one()
    if count >= limit:
        raise errors.conflict("WIP_LIMIT_REACHED",
                              f"{COLUMN_LABELS[status]} is at its WIP limit ({limit}). "
                              "Finish or move a task out of it first.")


def task_out(t: models.Task) -> TaskOut:
    return TaskOut(
        id=t.id, workspace_id=t.workspace_id, title=t.title, description=t.description, status=t.status,
        priority=t.priority, due_date=t.due_date, created_by=t.created_by, created_at=t.created_at,
        updated_at=t.updated_at, completed_at=t.completed_at,
        raci=Raci(responsible_id=t.responsible_id, accountable_id=t.accountable_id,
                  consulted_ids=list(t.consulted_ids), informed_ids=list(t.informed_ids)),
    )


def _apply_raci(t: models.Task, raci: Raci) -> None:
    t.responsible_id, t.accountable_id = raci.responsible_id, raci.accountable_id
    t.consulted_ids, t.informed_ids = list(raci.consulted_ids), list(raci.informed_ids)


def _get_task(db: DbSession, workspace_id: str, task_id: str) -> models.Task:
    if "\x00" in task_id:
        raise errors.not_found("Task")
    task = db.execute(select(models.Task).where(models.Task.id == task_id, models.Task.workspace_id == workspace_id)
                      ).scalar_one_or_none()
    if task is None:
        raise errors.not_found("Task")
    return task


@router.get("/workspaces/{workspace_id}/tasks", response_model=list[TaskOut])
def list_tasks(workspace_id: str, db: Db, me: models.User = Depends(current_user)):
    get_access(db, me, workspace_id)
    rows = db.execute(select(models.Task).where(models.Task.workspace_id == workspace_id)
                      .order_by(models.Task.created_at, models.Task.id)).scalars()
    return [task_out(t) for t in rows]


@router.post("/workspaces/{workspace_id}/tasks", status_code=201, response_model=TaskOut)
def create_task(workspace_id: str, body: TaskIn, db: Db, me: models.User = Depends(current_user)):
    ws, _ = get_access(db, me, workspace_id, write=True, lock=True)
    validate_raci(body.raci, seat_member_ids(db, workspace_id))
    check_wip_limit(db, ws, body.status)
    now = datetime.now(timezone.utc)
    task = models.Task(id=new_id("t"), workspace_id=workspace_id, title=body.title, description=body.description,
                       status=body.status, priority=body.priority, due_date=body.due_date, created_by=me.id,
                       created_at=now, updated_at=now, completed_at=now if body.status == "done" else None)
    _apply_raci(task, body.raci)
    db.add(task)
    db.flush()
    return task_out(task)


@router.patch("/workspaces/{workspace_id}/tasks/{task_id}", response_model=TaskOut)
def update_task(workspace_id: str, task_id: str, body: TaskPatch, db: Db, me: models.User = Depends(current_user)):
    # Lock the workspace only when the column may change: that is when WIP limits are checked.
    ws, _ = get_access(db, me, workspace_id, write=True, lock="status" in body.model_fields_set)
    task = _get_task(db, workspace_id, task_id)
    fields = body.model_fields_set
    if not fields:
        raise errors.validation({"_": "Nothing to update."})
    for attr in fields:
        if getattr(body, attr) is None:
            raise errors.validation({TaskPatch.model_fields[attr].alias or attr: "This field cannot be null."})
    if "raci" in fields:
        validate_raci(body.raci, seat_member_ids(db, workspace_id))
        _apply_raci(task, body.raci)
    for attr in ("title", "description", "priority", "due_date"):
        if attr in fields:
            setattr(task, attr, getattr(body, attr))
    now = datetime.now(timezone.utc)
    if "status" in fields and body.status != task.status:
        check_wip_limit(db, ws, body.status)
    if "status" in fields:
        was_done = task.status == "done"
        task.status = body.status
        if not was_done and task.status == "done":
            task.completed_at = now
        elif was_done and task.status != "done":
            task.completed_at = None
    task.updated_at = now
    db.flush()
    return task_out(task)


@router.delete("/workspaces/{workspace_id}/tasks/{task_id}", status_code=204)
def delete_task(workspace_id: str, task_id: str, db: Db, me: models.User = Depends(current_user)):
    get_access(db, me, workspace_id, write=True)
    db.delete(_get_task(db, workspace_id, task_id))
    return Response(status_code=204)
