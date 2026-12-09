"""Application configuration for PharmIQ."""

from __future__ import annotations

import os
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE) if ENV_FILE.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = Field(default="development", alias="APP_ENV")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")
    port: int = Field(default=8080, alias="PORT")
    cors_origins: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173",
        alias="CORS_ORIGINS",
    )

    session_secret: str = Field(default="", alias="SESSION_SECRET")
    session_ttl_hours: int = Field(default=24, alias="SESSION_TTL_HOURS")

    # Optional legacy/unused Supabase REST keys (not used at runtime when DATABASE_URL is configured)
    supabase_url: str = Field(default="", alias="SUPABASE_URL")
    supabase_service_role_KEY: str = Field(default="", alias="SUPABASE_SERVICE_ROLE_KEY")
    database_url: str = Field(default="", alias="DATABASE_URL")
    sqlite_path: str = Field(
        default=str(ROOT_DIR / "backend" / "pharmiq_local.db"),
        alias="SQLITE_PATH",
    )

    gemini_api_key: str = Field(default="", alias="GEMINI_API_KEY")
    gemini_model: str = Field(default="gemini-3.5-flash-lite", alias="GEMINI_MODEL")
    ai_max_requests_per_session: int = Field(default=30, alias="AI_MAX_REQUESTS_PER_SESSION")
    ai_global_rpm_limit: int = Field(default=60, alias="AI_GLOBAL_RPM_LIMIT")
    ai_timeout_seconds: int = Field(default=15, alias="AI_TIMEOUT_SECONDS")

    # API rate limiting & safety bounds
    api_rate_limit_per_minute: int = Field(default=240, alias="API_RATE_LIMIT_PER_MINUTE")
    max_request_body_bytes: int = Field(default=512 * 1024, alias="MAX_REQUEST_BODY_BYTES")

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]
        render_url = os.environ.get("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
        if render_url and render_url not in origins:
            origins.append(render_url)
        return origins

    @property
    def effective_session_secret(self) -> str:
        if self.session_secret:
            return self.session_secret
        # Deterministic per-process fallback in development only
        if not hasattr(self, "_dev_secret"):
            object.__setattr__(self, "_dev_secret", secrets.token_hex(32))
        return self._dev_secret  # type: ignore[attr-defined]

    @property
    def is_postgres_configured(self) -> bool:
        return bool(self.database_url and self.database_url.startswith(("postgres://", "postgresql://")))

    @property
    def is_gemini_configured(self) -> bool:
        key = self.gemini_api_key.strip()
        return bool(key and not key.startswith("your_") and len(key) > 10)

    def validate_production_safety(self) -> None:
        if self.app_env.lower() == "production" and not self.session_secret:
            raise RuntimeError("SESSION_SECRET must be explicitly set when APP_ENV=production.")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    # Allow runtime env override for test isolation
    if os.environ.get("SQLITE_PATH"):
        settings.sqlite_path = os.environ["SQLITE_PATH"]
    return settings
