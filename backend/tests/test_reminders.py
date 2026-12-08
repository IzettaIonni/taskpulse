from datetime import date

import pytest

from app import reminders
from app.config import get_settings
from app.db import SessionLocal
from tests.conftest import auth, join, register, team

TODAY = date(2026, 12, 10)


@pytest.fixture
def outbox(monkeypatch):
    sent = []
    monkeypatch.setattr(reminders, "send_email", lambda settings, to, subject, body: sent.append((to, subject, body)))
    return sent


def run(today=TODAY) -> int:
    with SessionLocal() as db:
        n = reminders.run_once(db, get_settings(), today)
        db.commit()
    return n


def make_task(client, ws, owner_t, r_id, a_id, due, status="todo", title="Prepare demo"):
    res = client.post(f"/api/v1/workspaces/{ws['id']}/tasks", headers=auth(owner_t), json={
        "title": title, "dueDate": due, "status": status,
        "raci": {"responsibleId": r_id, "accountableId": a_id, "consultedIds": [], "informedIds": []}})
    assert res.status_code == 201, res.text
    return res.json()


def test_reminds_responsible_for_task_due_tomorrow(client, outbox):
    ws, ((owner_t, owner), (_, dev)) = team(client, size=2)
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11")
    assert run() == 1
    to, subject, body = outbox[0]
    assert to == dev["email"]
    assert subject == 'TaskPulse: "Prepare demo" is due tomorrow'
    assert ws["name"] in body and "2026-12-11" in body


def test_skips_done_overdue_far_future_and_opted_out(client, outbox):
    ws, ((owner_t, owner), (dev_t, dev)) = team(client, size=2)
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11", status="done")
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-09")
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-15")
    assert run() == 0
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11")
    client.patch("/api/v1/me", headers=auth(dev_t), json={"emailReminders": False})
    assert run() == 0 and outbox == []


def test_second_run_same_day_sends_nothing(client, outbox):
    ws, ((owner_t, owner), (_, dev)) = team(client, size=2)
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11")
    assert run() == 1
    assert run() == 0
    assert len(outbox) == 1


def test_next_day_can_remind_again_if_still_due_tomorrow(client, outbox):
    ws, ((owner_t, owner), (_, dev)) = team(client, size=2)
    task = make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11")
    assert run() == 1
    client.patch(f"/api/v1/workspaces/{ws['id']}/tasks/{task['id']}", headers=auth(owner_t), json={"dueDate": "2026-12-12"})
    assert run(date(2026, 12, 11)) == 1


def test_failed_send_is_retried_later(client, monkeypatch):
    ws, ((owner_t, owner), (_, dev)) = team(client, size=2)
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11")

    def boom(*_):
        raise OSError("SMTP down")
    monkeypatch.setattr(reminders, "send_email", boom)
    assert run() == 0
    sent = []
    monkeypatch.setattr(reminders, "send_email", lambda s, to, subj, body: sent.append(to))
    assert run() == 1 and sent == [dev["email"]]


def test_scheduler_starts_with_the_app_and_stops_on_shutdown(monkeypatch):
    from fastapi.testclient import TestClient

    from app.config import Settings
    from app.main import create_app

    started = []
    real_start = reminders.start_scheduler

    def spy(settings):
        sched = real_start(settings)
        started.append(sched)
        return sched

    monkeypatch.setattr(reminders, "start_scheduler", spy)
    settings = Settings(scheduler_enabled=True, reminders_enabled=True, reminder_interval_minutes=60, database_url=get_settings().database_url)
    with TestClient(create_app(settings)):
        assert len(started) == 1
        assert started[0].running and started[0].get_job("deadline-reminders") is not None
    assert not started[0].running


def test_scheduler_disabled_by_setting(monkeypatch):
    from fastapi.testclient import TestClient

    from app.config import Settings
    from app.main import create_app

    monkeypatch.setattr(reminders, "start_scheduler", lambda s: pytest.fail("scheduler must not start"))
    with TestClient(create_app(Settings(scheduler_enabled=False, database_url=get_settings().database_url))):
        pass


def test_reminders_off_still_cleans_sessions(monkeypatch):
    from fastapi.testclient import TestClient

    from app.config import Settings
    from app.main import create_app

    started = []
    real_start = reminders.start_scheduler
    monkeypatch.setattr(reminders, "start_scheduler", lambda s: started.append(real_start(s)) or started[-1])
    settings = Settings(scheduler_enabled=True, reminders_enabled=False, database_url=get_settings().database_url)
    with TestClient(create_app(settings)):
        assert started[0].get_job("deadline-reminders") is None
        assert started[0].get_job("session-cleanup") is not None


def test_process_killed_mid_run_does_not_resend_already_sent(client, monkeypatch):
    from sqlalchemy import func, select

    from app.models import ReminderLog

    ws, ((owner_t, owner), (_, dev)) = team(client, size=2)
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11", title="First")
    make_task(client, ws, owner_t, dev["id"], owner["id"], "2026-12-11", title="Second")
    calls = []

    def dies_on_second(settings, to, subject, body):
        calls.append(subject)
        if len(calls) == 2:
            raise SystemExit("container killed")  # not an Exception: nothing after this point runs

    monkeypatch.setattr(reminders, "send_email", dies_on_second)
    with pytest.raises(SystemExit):
        run()
    with SessionLocal() as db:
        assert db.execute(select(func.count()).select_from(ReminderLog)).scalar_one() == 1
    resent = []
    monkeypatch.setattr(reminders, "send_email", lambda s, to, subj, body: resent.append(subj))
    assert run() == 1 and resent == [calls[1]]
