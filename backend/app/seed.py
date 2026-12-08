"""Demo data for local development and e2e tests — the same accounts, ids and tasks as js/api/mock.js.

    python -m app.seed            # insert demo data (fails if it already exists)
    python -m app.seed --reset    # wipe ALL tables first, then insert

Refuses to run when APP_ENV=production: the demo password is public.
"""
import argparse
import os
import sys
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session as DbSession

from app import models
from app.security import hash_password

DEMO_PASSWORD = "demo1234"
USERS = [
    ("u_demo_pm", "Demo PM", "pm@demo.test", "student"),
    ("u_demo_dev", "Demo Developer", "dev@demo.test", "student"),
    ("u_demo_ux", "Demo Designer", "ux@demo.test", "student"),
    ("u_demo_qa", "Demo QA", "qa@demo.test", "student"),
    ("u_demo_inst", "Demo Instructor", "instructor@demo.test", "instructor"),
]
MEMBERSHIPS = [("u_demo_pm", "owner", "PM"), ("u_demo_dev", "member", "DEV"), ("u_demo_ux", "member", "UX"),
               ("u_demo_qa", "member", "QA"), ("u_demo_inst", "observer", None)]
# id, title, description, status, priority, due offset (days from today), R, A, C, I
TASKS = [
    ("t_demo_1", "Approve Project Charter and MVP scope", "Sample task. Charter, Must/Should list and RACI approved with the sponsor.",
     "done", "high", -20, "u_demo_pm", "u_demo_pm", ["u_demo_dev", "u_demo_ux", "u_demo_qa"], []),
    ("t_demo_2", "Write user stories and acceptance criteria for Must features", "Sample task. Given/When/Then criteria for the 5 Must features.",
     "done", "high", -14, "u_demo_qa", "u_demo_pm", ["u_demo_dev"], []),
    ("t_demo_3", "Implement sign-up, sign-in and user profile", "Sample task. Must feature: User Auth & Profiles.",
     "done", "critical", -6, "u_demo_dev", "u_demo_dev", ["u_demo_ux"], ["u_demo_pm"]),
    ("t_demo_4", "Implement group workspace with invite codes", "Sample task. Must feature: Group Workspace Creation (2–6 members).",
     "review", "critical", 1, "u_demo_dev", "u_demo_pm", ["u_demo_ux"], []),
    ("t_demo_5", "Kanban board with RACI tags and due dates", "Sample task. Must features: Kanban Task Board, RACI Role Assignment, Due Date Highlight.",
     "in_progress", "critical", -1, "u_demo_dev", "u_demo_dev", ["u_demo_ux"], ["u_demo_pm"]),
    ("t_demo_6", "Usability test of the main flow with 5 students", "Sample task. Target: at least 4 of 5 complete the flow without help.",
     "todo", "high", 7, "u_demo_qa", "u_demo_pm", ["u_demo_ux"], ["u_demo_dev"]),
    ("t_demo_7", "Prepare final demo script", "Sample task.",
     "todo", "medium", 12, "u_demo_pm", "u_demo_pm", ["u_demo_dev", "u_demo_ux", "u_demo_qa"], []),
]


def seed(db: DbSession, *, reset: bool = False, today: date | None = None) -> None:
    if reset:
        names = ", ".join(t.name for t in models.Base.metadata.sorted_tables)
        db.execute(text(f"TRUNCATE {names} CASCADE"))
    today = today or date.today()
    base = datetime.now(timezone.utc)
    pw = hash_password(DEMO_PASSWORD)
    for uid, name, email, role in USERS:
        db.add(models.User(id=uid, full_name=name, email=email, password_hash=pw, account_role=role,
                           email_reminders=True, created_at=base))
    db.flush()
    db.add(models.Workspace(id="ws_demo", name="TaskPulse Demo (sample data)", course_code="PjM 101", invite_code="TP-DEMO",
                            current_sprint="Sprint 1", sprints=["Sprint 1"], owner_id="u_demo_pm", created_at=base))
    db.flush()
    for i, (uid, member_role, project_role) in enumerate(MEMBERSHIPS):
        db.add(models.Membership(workspace_id="ws_demo", user_id=uid, member_role=member_role,
                                 project_role=project_role, joined_at=base - timedelta(seconds=len(MEMBERSHIPS) - i)))
    for i, (tid, title, desc, status, prio, due, r, a, c, inf) in enumerate(TASKS):
        # Spaced a second apart to keep list order stable, and all in the past: a task created right after a
        # reset must sort after the sample tasks.
        created = base - timedelta(seconds=len(TASKS) - i)
        db.add(models.Task(id=tid, workspace_id="ws_demo", title=title, description=desc, status=status, priority=prio,
                           due_date=today + timedelta(days=due), responsible_id=r, accountable_id=a, consulted_ids=c,
                           informed_ids=inf, created_by="u_demo_pm", created_at=created, updated_at=created,
                           completed_at=created if status == "done" else None))
    db.flush()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reset", action="store_true", help="wipe all tables before inserting")
    args = parser.parse_args(argv)
    if os.environ.get("APP_ENV", "").lower() == "production":
        print("Refusing to seed demo data in production (APP_ENV=production).", file=sys.stderr)
        sys.exit(1)
    from app.db import SessionLocal
    with SessionLocal() as db:
        seed(db, reset=args.reset)
        db.commit()
    print("Demo data ready. Accounts: pm/dev/ux/qa/instructor@demo.test, password", DEMO_PASSWORD)


if __name__ == "__main__":
    main()
