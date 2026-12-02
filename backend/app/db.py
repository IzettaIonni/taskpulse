"""Database engine and per-request session (commit on success, rollback on error)."""
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings

engine = create_engine(get_settings().database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


# scope="function": the commit runs when the endpoint returns, *before* the response is sent. With the default scope
# FastAPI 0.165 commits after the body is already on the wire (a client could get 201 for a write that then fails,
# or read stale data right after a write).
Db = Annotated[Session, Depends(get_db, scope="function")]
