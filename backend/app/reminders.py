"""Deadline reminders (Should: Automated Reminders, contract §3 rule 10).

Once per run (hourly by default): every open task due *tomorrow* triggers one email to its Responsible person,
if that person opted in (users.email_reminders). reminder_log guarantees at most one email per task per user per
day, even across restarts (each log row is committed right after its email). A failed send leaves no log row,
so the next run retries.
"""
import logging
import smtplib
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from zoneinfo import ZoneInfo

from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy import and_, exists, select
from sqlalchemy.orm import Session as DbSession

from app import models
from app.config import Settings

log = logging.getLogger("taskpulse.reminders")


def due_reminders(db: DbSession, today: date) -> list[tuple[models.Task, models.User]]:
    already_sent = exists().where(and_(
        models.ReminderLog.task_id == models.Task.id,
        models.ReminderLog.user_id == models.User.id,
        models.ReminderLog.sent_on == today))
    rows = db.execute(
        select(models.Task, models.User)
        .join(models.User, models.User.id == models.Task.responsible_id)
        .join(models.Membership, and_(models.Membership.workspace_id == models.Task.workspace_id,
                                      models.Membership.user_id == models.User.id))
        .where(models.Task.status != "done",
               models.Task.due_date == today + timedelta(days=1),
               models.User.email_reminders.is_(True),
               models.Membership.member_role != "observer",
               ~already_sent)
        .order_by(models.Task.due_date, models.Task.id)
    ).all()
    return [(t, u) for t, u in rows]


def send_email(settings: Settings, to: str, subject: str, body: str) -> None:
    if not settings.smtp_host:
        log.info("[reminder] to=%s subject=%s (SMTP not configured, logged only)", to, subject)
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = settings.smtp_from, to, subject
    msg.set_content(body)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as smtp:
        smtp.starttls()
        if settings.smtp_user:
            smtp.login(settings.smtp_user, settings.smtp_password or "")
        smtp.send_message(msg)


def run_once(db: DbSession, settings: Settings, today: date) -> int:
    sent = 0
    for task, user in due_reminders(db, today):
        ws = db.get(models.Workspace, task.workspace_id)
        subject = f'TaskPulse: "{task.title}" is due tomorrow'
        body = (f"Hi {user.full_name},\n\nYou are Responsible (R) for \"{task.title}\" in {ws.name}.\n"
                f"Due date: {task.due_date.isoformat()}.\n\n— TaskPulse")
        try:
            send_email(settings, user.email, subject, body)
        except Exception:  # keep going; no log row means the next run retries this one
            log.exception("Reminder for task %s to %s failed", task.id, user.email)
            continue
        db.add(models.ReminderLog(task_id=task.id, user_id=user.id, sent_on=today))
        db.commit()  # per email: a restart/kill mid-run must not resend what already went out
        sent += 1
    return sent


def today_in(settings: Settings) -> date:
    return datetime.now(ZoneInfo(settings.reminder_timezone)).date()


def start_scheduler(settings: Settings) -> BackgroundScheduler:
    from app.db import SessionLocal

    def job() -> None:
        with SessionLocal() as db:
            n = run_once(db, settings, today_in(settings))
            db.commit()
        if n:
            log.info("Sent %d deadline reminder(s)", n)

    scheduler = BackgroundScheduler(timezone=settings.reminder_timezone)
    scheduler.add_job(job, "interval", minutes=settings.reminder_interval_minutes, id="deadline-reminders",
                      next_run_time=datetime.now(ZoneInfo(settings.reminder_timezone)), coalesce=True, max_instances=1)
    scheduler.start()
    return scheduler
