"""Application factory."""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings
from app.errors import install_error_handlers
from app.routers import auth, peer_reviews, tasks, workspaces

API_PREFIX = "/api/v1"


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        scheduler = None
        if settings.reminders_enabled:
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
    return app


app = create_app()
