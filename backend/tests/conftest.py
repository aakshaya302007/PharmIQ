"""Pytest fixtures providing isolated temporary SQLite databases and thread-safe ASGI client."""

from __future__ import annotations

import asyncio
import os
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from app.config import get_settings
from app.database.connection import db


class ASGITestClient:
    """Thread-safe synchronous wrapper over httpx.AsyncClient + ASGITransport."""

    def __init__(self, app: Any) -> None:
        self._app = app

    def _request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        async def _send() -> httpx.Response:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self._app),
                base_url="http://testserver",
            ) as ac:
                return await ac.request(method, url, **kwargs)

        return asyncio.run(_send())

    def get(self, url: str, **kwargs: Any) -> httpx.Response:
        return self._request("GET", url, **kwargs)

    def post(self, url: str, **kwargs: Any) -> httpx.Response:
        return self._request("POST", url, **kwargs)

    def patch(self, url: str, **kwargs: Any) -> httpx.Response:
        return self._request("PATCH", url, **kwargs)

    def delete(self, url: str, **kwargs: Any) -> httpx.Response:
        return self._request("DELETE", url, **kwargs)


@pytest.fixture()
def client(tmp_path: Path) -> Iterator[ASGITestClient]:
    db_file = tmp_path / "test_pharmiq.db"
    os.environ["DATABASE_URL"] = ""
    os.environ["SQLITE_PATH"] = str(db_file)
    os.environ["SESSION_SECRET"] = "test-secret-key-for-pytest-only"
    os.environ["GEMINI_API_KEY"] = ""
    get_settings.cache_clear()
    db.reset_initialization_flag()

    from app.database import seed_loader

    seed_loader._REFERENCE_SEEDED = False
    seed_loader.ensure_reference_data_seeded(force=True)

    from app.main import create_app

    app = create_app()
    yield ASGITestClient(app)

    get_settings.cache_clear()
    db.reset_initialization_flag()
