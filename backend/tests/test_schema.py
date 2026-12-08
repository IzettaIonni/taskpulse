from alembic import command
from sqlalchemy import inspect

from tests.conftest import alembic_config

EXPECTED_TABLES = {
    "users", "sessions", "workspaces", "memberships", "tasks",
    "peer_reviews", "reminder_log", "password_resets", "alembic_version",
}


def test_migration_creates_all_tables(db_engine):
    assert set(inspect(db_engine).get_table_names()) == EXPECTED_TABLES


def test_downgrade_then_upgrade_roundtrip(db_engine):
    cfg = alembic_config()
    command.downgrade(cfg, "base")
    assert set(inspect(db_engine).get_table_names()) == {"alembic_version"}
    command.upgrade(cfg, "head")
    assert set(inspect(db_engine).get_table_names()) == EXPECTED_TABLES


def test_review_rating_and_uniqueness_constraints_exist(db_engine):
    insp = inspect(db_engine)
    checks = " ".join(c["sqltext"] for c in insp.get_check_constraints("peer_reviews"))
    assert "technical" in checks and "reliability" in checks
    uniques = [set(u["column_names"]) for u in insp.get_unique_constraints("peer_reviews")]
    assert {"workspace_id", "sprint", "reviewer_id", "reviewee_id"} in uniques


def test_wip_limits_column_defaults_to_empty(db_engine):
    cols = {c["name"]: c for c in inspect(db_engine).get_columns("workspaces")}
    assert "wip_limits" in cols and not cols["wip_limits"]["nullable"]
