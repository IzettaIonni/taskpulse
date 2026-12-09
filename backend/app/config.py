"""Runtime configuration. Every value comes from environment variables (12-factor)."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://postgres@localhost:5432/taskpulse"
    app_env: str = "development"
    session_ttl_days: int = 30
    bcrypt_rounds: int = 12
    cors_origins: list[str] = []
    contract_path: str = "../docs/openapi.yaml"
    # Public demo server: GET /demo lists the demo accounts and their published password (app/demo.py), and those
    # accounts can't rename themselves, reset the password or join other teams. Data: python -m app.seed --demo-refresh.
    demo_enabled: bool = False

    scheduler_enabled: bool = True   # hourly jobs: session cleanup, and reminders if enabled (tests turn it off)
    reminders_enabled: bool = True
    reminder_interval_minutes: int = 60
    reminder_timezone: str = "Asia/Almaty"

    # Origin used in password-reset links, e.g. https://taskpulse.example.com. Empty = the origin the request came to.
    public_url: str | None = None
    reset_token_ttl_minutes: int = 60
    # Test-only: "file" appends "<email> <link>" lines to reset_token_file. Ignored when APP_ENV=production.
    reset_token_sink: str | None = None
    reset_token_file: str = "/tmp/taskpulse-reset-links.txt"

    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "TaskPulse <no-reply@taskpulse.local>"


@lru_cache
def get_settings() -> Settings:
    return Settings()
