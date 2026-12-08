"""Session management, HMAC token verification, caching, and session isolation."""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import threading
from datetime import UTC, datetime
from typing import Any

from fastapi import Header, HTTPException, Request

from app.config import get_settings
from app.database.connection import db
from app.database.seed_loader import create_seeded_session, reset_session_data
from app.utils.logging import get_logger

logger = get_logger("session")

# Bounded per-session derived-computation cache (tuned for 512 MB containers; eviction never deletes DB records)
_CACHE_LOCK = threading.Lock()
_SESSION_CACHE: dict[str, dict[str, Any]] = {}
_MAX_CACHED_SESSIONS = 30


def invalidate_session_cache(session_id: str) -> None:
    with _CACHE_LOCK:
        _SESSION_CACHE.pop(session_id, None)


def get_cached_value(session_id: str, key: str) -> Any | None:
    with _CACHE_LOCK:
        bucket = _SESSION_CACHE.get(session_id)
        if not bucket:
            return None
        return bucket.get(key)


def set_cached_value(session_id: str, key: str, value: Any) -> None:
    with _CACHE_LOCK:
        if session_id not in _SESSION_CACHE and len(_SESSION_CACHE) >= _MAX_CACHED_SESSIONS:
            # Evict oldest inserted session bucket
            oldest = next(iter(_SESSION_CACHE))
            _SESSION_CACHE.pop(oldest, None)
        bucket = _SESSION_CACHE.setdefault(session_id, {})
        bucket[key] = value


def sign_session_token(session_id: str) -> str:
    secret = get_settings().effective_session_secret.encode("utf-8")
    sig = hmac.new(secret, session_id.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{session_id}.{sig}"


def verify_session_token(token: str) -> str | None:
    if not token or "." not in token:
        return None
    session_id, provided_sig = token.rsplit(".", 1)
    if not session_id or not provided_sig:
        return None
    expected_sig = sign_session_token(session_id).rsplit(".", 1)[1]
    if not hmac.compare_digest(provided_sig, expected_sig):
        return None
    return session_id


def create_new_session(dataset_mode: str = "standard") -> dict[str, Any]:
    session_id = f"sess_{secrets.token_urlsafe(18)}"
    created = create_seeded_session(session_id, dataset_mode=dataset_mode)
    token = sign_session_token(session_id)
    return {
        "session_id": session_id,
        "session_token": token,
        "dataset_mode": created["dataset_mode"],
        "created_at": created["created_at"],
        "expires_at": created["expires_at"],
        "simulated_environment": True,
    }


def reset_existing_session(session_id: str, dataset_mode: str | None = None) -> dict[str, Any]:
    invalidate_session_cache(session_id)
    res = reset_session_data(session_id, dataset_mode=dataset_mode)
    return {
        **res,
        "simulated_environment": True,
    }


def get_session_record(session_id: str) -> dict[str, Any] | None:
    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, dataset_mode, created_at, expires_at, last_active_at, ai_request_count, active_scenario_json
            FROM demo_sessions
            WHERE id = ?
            """,
            (session_id,),
        )
        row = cur.fetchone()
    if not row:
        return None
    expires_at = datetime.fromisoformat(row["expires_at"])
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if expires_at <= datetime.now(UTC):
        return None
    try:
        row["active_scenario"] = json.loads(row.get("active_scenario_json") or "{}")
    except json.JSONDecodeError:
        row["active_scenario"] = {}
    return row


def require_session(
    request: Request,
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
) -> dict[str, Any]:
    """FastAPI dependency enforcing signed, non-expired, isolated demo sessions."""
    token = x_session_token or request.cookies.get("pharmiq_session")
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Missing session token. Initialize a demo session via POST /api/sessions.",
        )
    session_id = verify_session_token(token)
    if not session_id:
        raise HTTPException(
            status_code=401,
            detail="Invalid or tampered session token.",
        )
    session = get_session_record(session_id)
    if not session:
        raise HTTPException(
            status_code=401,
            detail="Demo session expired or not found. Please start a new session.",
        )
    return session
