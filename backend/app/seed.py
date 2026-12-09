"""Demo data (app/demo.py): the same accounts, ids and tasks as js/api/mock.js.

    python -m app.seed                  # insert demo data (fails if it already exists)
    python -m app.seed --reset          # wipe ALL tables first, then insert (development and e2e only)
    python -m app.seed --demo-refresh   # replace only the demo accounts and their teams; other data is kept

A public demo server sets DEMO_ENABLED=true and runs --demo-refresh once and then nightly. In production the first two
modes are refused, and --demo-refresh only runs with DEMO_ENABLED=true: the demo password is public.
"""
import argparse
import sys
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, or_, select, text
from sqlalchemy.orm import Session as DbSession

from app import demo, models
from app.config import Settings
from app.ids import new_id
from app.security import hash_password

DEMO_PASSWORD = demo.DEMO_PASSWORD


def remove_demo_data(db: DbSession) -> None:
    """Deletes the demo accounts, the demo teams and any team a demo account created. Nothing else."""
    emails = [u[2] for u in demo.USERS]
    user_ids = set(demo.USER_IDS) | set(db.scalars(select(models.User.id).where(models.User.email.in_(emails))))
    ws_ids = set(demo.WORKSPACE_IDS) | set(db.scalars(select(models.Workspace.id).where(models.Workspace.owner_id.in_(user_ids))))
    # Memberships, tasks, reviews and reminder logs of these teams go with them (ON DELETE CASCADE).
    db.execute(delete(models.Workspace).where(models.Workspace.id.in_(ws_ids)))
    # Tasks elsewhere that point at a demo account (demo accounts can't join other teams; this is a safety net).
    db.execute(delete(models.Task).where(or_(models.Task.responsible_id.in_(user_ids), models.Task.accountable_id.in_(user_ids),
                                             models.Task.created_by.in_(user_ids))))
    db.execute(delete(models.User).where(models.User.id.in_(user_ids)))  # sessions, memberships, reviews cascade
    db.flush()


def seed(db: DbSession, *, reset: bool = False, today: date | None = None) -> None:
    if reset:
        names = ", ".join(t.name for t in models.Base.metadata.sorted_tables)
        db.execute(text(f"TRUNCATE {names} CASCADE"))
    today = today or date.today()
    base = datetime.now(timezone.utc)
    pw = hash_password(DEMO_PASSWORD)
    for uid, name, email, role in demo.USERS:
        db.add(models.User(id=uid, full_name=name, email=email, password_hash=pw, account_role=role,
                           email_reminders=True, created_at=base - timedelta(days=30)))
    db.flush()
    for ws_id, name, course, code, sprints, owner in demo.WORKSPACES:
        db.add(models.Workspace(id=ws_id, name=name, course_code=course, invite_code=code, current_sprint=sprints[-1],
                                sprints=sprints, owner_id=owner, created_at=base - timedelta(days=28)))
    db.flush()
    for i, (ws_id, uid, member_role, project_role) in enumerate(demo.MEMBERSHIPS):
        db.add(models.Membership(workspace_id=ws_id, user_id=uid, member_role=member_role, project_role=project_role,
                                 joined_at=base - timedelta(days=27, seconds=len(demo.MEMBERSHIPS) - i)))
    for i, (tid, ws_id, title, desc, status, prio, due, r, a, c, inf) in enumerate(demo.TASKS):
        # Spaced a second apart to keep list order stable, and all in the past: a task created right after a
        # reset must sort after the sample tasks.
        created = base - timedelta(seconds=len(demo.TASKS) - i)
        owner = next(w[5] for w in demo.WORKSPACES if w[0] == ws_id)
        db.add(models.Task(id=tid, workspace_id=ws_id, title=title, description=desc, status=status, priority=prio,
                           due_date=today + timedelta(days=due), responsible_id=r, accountable_id=a, consulted_ids=c,
                           informed_ids=inf, created_by=owner, created_at=created, updated_at=created,
                           completed_at=created if status == "done" else None))
    for ws_id, sprint, reviewer, reviewee, tech, comm, rel, comment in demo.REVIEWS:
        ws_sprints = next(w[4] for w in demo.WORKSPACES if w[0] == ws_id)
        age = timedelta(days=2 + 7 * (len(ws_sprints) - 1 - ws_sprints.index(sprint)))
        db.add(models.PeerReview(id=new_id("pr"), workspace_id=ws_id, sprint=sprint, reviewer_id=reviewer,
                                 reviewee_id=reviewee, technical=tech, communication=comm, reliability=rel,
                                 comment=comment, created_at=base - age))
    db.flush()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--reset", action="store_true", help="wipe all tables before inserting")
    mode.add_argument("--demo-refresh", action="store_true", help="replace only the demo accounts and their teams")
    args = parser.parse_args(argv)
    settings = Settings()  # not the cached one: read the environment as it is now
    production = settings.app_env.lower() == "production"
    if production and not args.demo_refresh:
        print("Refusing to seed in production (APP_ENV=production). A demo server uses --demo-refresh.", file=sys.stderr)
        sys.exit(1)
    if production and not settings.demo_enabled:
        print("Refusing --demo-refresh in production without DEMO_ENABLED=true.", file=sys.stderr)
        sys.exit(1)
    from app.db import SessionLocal
    with SessionLocal() as db:
        if args.demo_refresh:
            remove_demo_data(db)
        seed(db, reset=args.reset)
        db.commit()
    print("Demo data ready. Accounts: pm/dev/ux/qa/instructor@demo.test, password", DEMO_PASSWORD)


if __name__ == "__main__":
    main()
