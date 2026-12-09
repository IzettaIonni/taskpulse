"""Application factory."""
from contextlib import asynccontextmanager
from pathlib import Path

import yaml

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html

from app.config import Settings, get_settings
from app.errors import install_error_handlers
from app.routers import auth, demo, peer_reviews, tasks, workspaces

API_PREFIX = "/api/v1"
BACKEND_DIR = Path(__file__).resolve().parent.parent


def load_contract(path: str) -> dict:
    """docs/openapi.yaml is the source of truth; the API serves it instead of a code-generated schema."""
    p = Path(path)
    if not p.is_absolute():
        p = BACKEND_DIR / p
    return yaml.safe_load(p.read_text(encoding="utf-8"))


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        scheduler = None
        if settings.scheduler_enabled:
            from app.reminders import start_scheduler
            scheduler = start_scheduler(settings)  # single uvicorn worker → exactly one scheduler
        yield
        if scheduler:
            scheduler.shutdown(wait=False)

    app = FastAPI(title="TaskPulse API", openapi_url=None, docs_url=None, redoc_url=None, lifespan=lifespan)
    install_error_handlers(app)
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_methods=["GET", "POST", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type"],
        )
    app.include_router(auth.router, prefix=API_PREFIX)
    app.include_router(workspaces.router, prefix=API_PREFIX)
    app.include_router(tasks.router, prefix=API_PREFIX)
    app.include_router(peer_reviews.router, prefix=API_PREFIX)
    app.include_router(demo.router, prefix=API_PREFIX)

    contract = load_contract(settings.contract_path)

    @app.get(f"{API_PREFIX}/openapi.json", include_in_schema=False)
    def openapi_json():
        return contract

    @app.get(f"{API_PREFIX}/docs", include_in_schema=False)
    def swagger_ui():
        return get_swagger_ui_html(openapi_url=f"{API_PREFIX}/openapi.json", title="TaskPulse API — contract")
    return app


app = create_app()
