"""deploy/backup.sh and deploy/restore.sh against the test Postgres (the VPS runs them through docker compose).

The scripts take PG_DUMP / PSQL overrides, so here they talk to a scratch database directly. Skipped without
pg_dump/psql on PATH.
"""
import os
import shutil
import subprocess
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from tests.conftest import create_ws, register

DEPLOY = Path(__file__).resolve().parents[2] / "deploy"
pytestmark = pytest.mark.skipif(not (shutil.which("pg_dump") and shutil.which("psql")), reason="pg_dump/psql not installed")


def libpq(url: str, db: str | None = None) -> str:
    u = make_url(url).set(drivername="postgresql")
    if db:
        u = u.set(database=db)
    return u.render_as_string(hide_password=False)


@pytest.fixture
def scratch_db():
    src = os.environ["DATABASE_URL"]
    admin = create_engine(make_url(src).set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as c:
        c.execute(text("DROP DATABASE IF EXISTS taskpulse_restore_test WITH (FORCE)"))
        c.execute(text("CREATE DATABASE taskpulse_restore_test"))
    yield libpq(src, "taskpulse_restore_test")
    with admin.connect() as c:
        c.execute(text("DROP DATABASE IF EXISTS taskpulse_restore_test WITH (FORCE)"))
    admin.dispose()


def counts(url: str) -> dict[str, int]:
    eng = create_engine(make_url(url).set(drivername="postgresql+psycopg"))
    with eng.connect() as c:
        out = {t: c.execute(text(f"SELECT count(*) FROM {t}")).scalar_one()
               for t in ("users", "sessions", "workspaces", "memberships", "tasks", "alembic_version")}
    eng.dispose()
    return out


def run(script: str, *args: str, env: dict) -> subprocess.CompletedProcess:
    return subprocess.run(["bash", str(DEPLOY / script), *args], env={**os.environ, **env},
                          capture_output=True, text=True, timeout=120)


def test_backup_then_restore_gives_the_same_rows(client, tmp_path, scratch_db):
    token, _ = register(client)
    create_ws(client, token)
    source = libpq(os.environ["DATABASE_URL"])
    res = run("backup.sh", str(tmp_path), env={"PG_DUMP": f"pg_dump -d {source}"})
    assert res.returncode == 0, res.stderr
    dump = Path(res.stdout.strip().splitlines()[-1])
    assert dump.parent == tmp_path and dump.name.startswith("taskpulse-") and dump.name.endswith(".sql.gz")

    psql = f"psql -d {scratch_db}"
    assert run("restore.sh", str(dump), env={"PSQL": psql, "YES": "1"}).returncode == 0
    assert counts(scratch_db) == counts(source)

    with create_engine(make_url(scratch_db).set(drivername="postgresql+psycopg")).begin() as c:
        c.execute(text("DROP TABLE tasks CASCADE"))
        c.execute(text("TRUNCATE users CASCADE"))
    res = run("restore.sh", str(dump), env={"PSQL": psql, "YES": "1"})
    assert res.returncode == 0, res.stderr
    assert counts(scratch_db) == counts(source)  # restoring over a damaged database repairs it


def test_backup_keeps_the_newest_seven(tmp_path):
    for i in range(9):
        (tmp_path / f"taskpulse-2026010{i}-000000.sql.gz").write_bytes(b"")
    (tmp_path / "notes.txt").write_text("not a backup")
    source = libpq(os.environ["DATABASE_URL"])
    assert run("backup.sh", str(tmp_path), env={"PG_DUMP": f"pg_dump -d {source}"}).returncode == 0
    kept = sorted(p.name for p in tmp_path.glob("taskpulse-*.sql.gz"))
    assert len(kept) == 7 and "taskpulse-20260100-000000.sql.gz" not in kept
    assert (tmp_path / "notes.txt").exists()


def test_failed_dump_leaves_no_file(tmp_path):
    res = run("backup.sh", str(tmp_path), env={"PG_DUMP": "pg_dump -d postgresql://nobody@127.0.0.1:1/none"})
    assert res.returncode != 0
    assert list(tmp_path.iterdir()) == []


def test_restore_asks_before_replacing(tmp_path):
    f = tmp_path / "x.sql.gz"
    subprocess.run(["bash", "-c", f"echo 'SELECT 1;' | gzip > {f}"], check=True)
    res = subprocess.run(["bash", str(DEPLOY / "restore.sh"), str(f)], input="no\n", capture_output=True, text=True,
                         env={**os.environ, "PSQL": "false"})
    assert res.returncode != 0 and "Cancelled" in res.stdout + res.stderr
