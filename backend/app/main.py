"""FastAPI application entrypoint for PharmIQ."""

from __future__ import annotations

import os

# Prevent BLAS/OpenMP thread-pool deadlocks inside FastAPI worker threads on Windows
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")

import threading
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.database.connection import db
from app.database.seed_loader import ensure_reference_data_seeded
from app.routes.api import router as api_router
from app.utils.logging import configure_logging, get_logger

logger = get_logger("main")

_RATE_LOCK = threading.Lock()
_IP_BUCKETS: dict[str, list[float]] = {}


_MAX_TRACKED_IPS = 2048


def _is_rate_limited(client_ip: str, limit_per_min: int) -> bool:
    now = time.time()
    with _RATE_LOCK:
        if client_ip not in _IP_BUCKETS and len(_IP_BUCKETS) >= _MAX_TRACKED_IPS:
            stale_ips = [ip for ip, b in _IP_BUCKETS.items() if not b or (now - b[-1]) > 60.0]
            for ip in stale_ips:
                _IP_BUCKETS.pop(ip, None)
            while len(_IP_BUCKETS) >= _MAX_TRACKED_IPS:
                _IP_BUCKETS.pop(next(iter(_IP_BUCKETS)), None)
        bucket = _IP_BUCKETS.setdefault(client_ip, [])
        while bucket and (now - bucket[0]) > 60.0:
            bucket.pop(0)
        if len(bucket) >= limit_per_min:
            return True
        bucket.append(now)
        return False


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    configure_logging(settings.log_level)
    settings.validate_production_safety()
    ensure_reference_data_seeded()
    logger.info("PharmIQ API started", extra={"extra_fields": {"env": settings.app_env}})
    try:
        yield
    finally:
        db.close_pools()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="PharmIQ API",
        description="AI-powered medicine supply intelligence platform (Simulated Healthcare Supply Network)",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Session-Token"],
    )

    @app.middleware("http")
    async def security_and_limits_middleware(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        # Enforce body size limit
        content_len = request.headers.get("content-length")
        if content_len and content_len.isdigit() and int(content_len) > settings.max_request_body_bytes:
            return JSONResponse(status_code=413, content={"detail": "Request payload too large."})

        # Rate limiting on /api endpoints
        if request.url.path.startswith("/api"):
            ip = request.client.host if request.client else "local"
            if _is_rate_limited(ip, settings.api_rate_limit_per_minute):
                return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded. Slow down requests."})

        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        if request.url.path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(Exception)
    async def safe_unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.error(
            "Unhandled server exception",
            extra={"extra_fields": {"path": request.url.path, "error_type": type(exc).__name__}},
        )
        return JSONResponse(
            status_code=500,
            content={"detail": "An internal processing error occurred. Please retry."},
        )

    app.include_router(api_router)

    @app.get("/healthz")
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    # Serve built frontend assets in production / Cloud Run single-container deployment
    frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    if frontend_dist.exists():
        assets_dir = frontend_dist / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}")
        async def spa_fallback(full_path: str) -> FileResponse:
            target = (frontend_dist / full_path).resolve()
            if full_path and target.is_file() and str(target).startswith(str(frontend_dist.resolve())):
                return FileResponse(str(target))
            return FileResponse(str(frontend_dist / "index.html"))

    return app


app = create_app()
