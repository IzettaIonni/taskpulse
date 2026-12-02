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
