"""Unit tests for PostgreSQL/SQLite DatabaseManager, pooling, SQL adaptation, logging, and config."""

from __future__ import annotations

import logging
import queue
import sqlite3
from pathlib import Path
from typing import Any

import pytest
from app.config import get_settings
from app.database.connection import DatabaseManager, UnifiedCursor
from app.utils.logging import CloudJsonFormatter, configure_logging


def test_unified_cursor_adapts_placeholders_outside_string_literals() -> None:
    cur = UnifiedCursor(raw_cursor=None, is_postgres=True)
    sql = "SELECT * FROM audit_events WHERE message = 'why? keep ?' AND session_id = ? AND entity_id = ?"
    adapted = cur._adapt_sql(sql)
    assert adapted == (
        "SELECT * FROM audit_events WHERE message = 'why? keep ?' AND session_id = %s AND entity_id = %s"
    )
    assert cur._adapt_sql(sql) if False else UnifiedCursor(None, False)._adapt_sql(sql) == sql


def test_postgres_pool_lifecycle_transactions_and_schema_mock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/pharmiq")
    get_settings.cache_clear()

    created_conns: list[FakePgConn] = []
    schema_count = 16

    class FakePgCursor:
        def __init__(self, conn: FakePgConn) -> None:
            self.conn = conn
            self.last_sql = ""
            self.rowcount = 1

        def execute(self, sql: str, params: Any = ()) -> None:
            self.last_sql = sql
            self.conn.executed.append((sql, params))
            if self.conn.fail_on_execute and "SELECT 1" in sql:
                raise RuntimeError("dead keepalive")

        def executemany(self, sql: str, seq: list[tuple[Any, ...]]) -> None:
            self.conn.executed.append((sql, seq))

        def fetchone(self) -> dict[str, Any] | None:
            if "information_schema.tables" in self.last_sql:
                return {"cnt": schema_count}
            return {"ok": 1}

        def fetchall(self) -> list[dict[str, Any]]:
            return [{"ok": 1}]

    class FakePgConn:
        def __init__(self) -> None:
            self.closed = False
            self.broken = False
            self.committed = 0
            self.rolled_back = 0
            self.fail_on_rollback = False
            self.fail_on_close = False
            self.fail_on_execute = False
            self.executed: list[tuple[str, Any]] = []

        def cursor(self) -> FakePgCursor:
            return FakePgCursor(self)

        def execute(self, sql: str) -> None:
            if self.fail_on_execute and "SELECT 1" in sql:
                raise RuntimeError("keepalive failed")
            self.executed.append((sql, ()))

        def commit(self) -> None:
            self.committed += 1

        def rollback(self) -> None:
            if self.fail_on_rollback:
                raise RuntimeError("rollback error")
            self.rolled_back += 1

        def close(self) -> None:
            if self.fail_on_close:
                raise RuntimeError("close error")
            self.closed = True

    mgr = DatabaseManager()
    assert mgr.backend_name == "postgresql"

    def fake_connect_postgres() -> FakePgConn:
        c = FakePgConn()
        created_conns.append(c)
        return c

    monkeypatch.setattr(mgr, "_connect_postgres", fake_connect_postgres)

    # 1. Read cursor adapts SQL & returns connection cleanly to pool
    with mgr.read_cursor() as cur:
        assert cur.execute("SELECT 1 WHERE x = ?", ("ok",)).fetchone() == {"ok": 1}
        assert "%s" in created_conns[0].executed[-1][0]
    assert created_conns[0].rolled_back == 1

    # 2. Stale (>45s) broken connection is discarded and replacement borrowed
    pool = mgr._get_pg_pool(get_settings().database_url)
    stale_conn = created_conns[0]
    stale_conn.fail_on_execute = True
    while not pool.empty():
        pool.get_nowait()
    pool.put_nowait((stale_conn, 0.0))

    monkeypatch.setattr("app.database.connection.time.monotonic", lambda: 100.0)
    with mgr.read_cursor() as cur:
        assert cur.fetchone() == {"ok": 1}
    assert stale_conn.closed is True
    assert len(created_conns) == 2

    # 3. Pre-broken pooled connection is skipped cleanly
    broken_conn = FakePgConn()
    broken_conn.broken = True
    broken_conn.fail_on_close = True
    pool.put_nowait((broken_conn, 100.0))
    borrowed = mgr._borrow_pg_conn()
    assert borrowed is created_conns[1]
    mgr._return_pg_conn(borrowed, broken=False)

    # 4. Write transaction commits cleanly and rolls back + discards on error
    with mgr.write_transaction() as cur:
        cur.executemany("INSERT INTO t VALUES (?)", [(1,), (2,)])
    assert created_conns[1].committed == 1

    with pytest.raises(RuntimeError, match="boom"):
        with mgr.write_transaction():
            raise RuntimeError("boom")
    assert created_conns[1].closed is True

    # 5. Pool eviction when full + rollback failure handling
    rb_fail = FakePgConn()
    rb_fail.fail_on_rollback = True
    mgr._return_pg_conn(rb_fail, broken=False)
    assert rb_fail.closed is True

    for _ in range(11):
        c = FakePgConn()
        try:
            mgr._return_pg_conn(c, broken=False)
        except queue.Full:
            pass

    # 6. Fast-path init_schema when 16 core tables exist vs full DDL bootstrap
    mgr.reset_initialization_flag()
    schema_count = 16
    mgr.init_schema()
    mgr.init_schema()  # hits early _initialized return

    mgr.reset_initialization_flag()
    schema_count = 0
    mgr.init_schema()

    # 7. Healthy & failing health_check + close_pools teardown
    assert mgr.health_check() == {"status": "healthy", "backend": "postgresql", "ok": True}

    def broken_read() -> Any:
        raise RuntimeError("pg down")

    monkeypatch.setattr(mgr, "read_cursor", broken_read)
    assert mgr.health_check()["status"] == "unhealthy"
    assert mgr.health_check()["ok"] is False

    mgr.close_pools()
    get_settings.cache_clear()


def test_sqlite_legacy_schema_migration_and_rollback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_file = tmp_path / "legacy_v1.db"
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("SQLITE_PATH", str(db_file))
    get_settings.cache_clear()

    raw = sqlite3.connect(str(db_file))
    raw.execute("CREATE TABLE medicines (id TEXT PRIMARY KEY, name TEXT)")
    raw.commit()
    raw.close()

    mgr = DatabaseManager()
    mgr.init_schema()

    with mgr.read_cursor() as cur:
        cur.execute("PRAGMA table_info(medicines)")
        cols = {r["name"] for r in cur.fetchall()}
    assert "session_id" in cols

    # Verify SQLite rollback restores atomicity on error
    with pytest.raises(ValueError, match="abort"):
        with mgr.write_transaction() as cur:
            cur.execute(
                "INSERT INTO suppliers (id, name, region, base_lead_time_days, reliability_score, cold_chain_certified) "
                "VALUES ('SUP-ROLLBACK', 'Rollback Supply', 'North', 3, 0.9, 1)"
            )
            raise ValueError("abort")

    with mgr.read_cursor() as cur:
        cur.execute("SELECT id FROM suppliers WHERE id = 'SUP-ROLLBACK'")
        assert cur.fetchone() is None
    get_settings.cache_clear()


def test_config_production_safety_and_logging_redaction(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("SESSION_SECRET", "")
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://pharmiq-preview.onrender.com/")
    get_settings.cache_clear()
    settings = get_settings()
    assert "https://pharmiq-preview.onrender.com" in settings.cors_origin_list
    with pytest.raises(RuntimeError, match="SESSION_SECRET"):
        settings.validate_production_safety()

    monkeypatch.setenv("APP_ENV", "development")
    get_settings.cache_clear()
    dev_settings = get_settings()
    assert len(dev_settings.effective_session_secret) == 64

    configure_logging("INFO")
    fmt = CloudJsonFormatter()
    try:
        raise ValueError("postgresql://admin:secret@host:5432/db")
    except ValueError as exc:
        rec = logging.LogRecord(
            name="pharmiq.test",
            level=logging.ERROR,
            pathname=__file__,
            lineno=1,
            msg="Failed connecting %s",
            args=("postgresql://admin:secret@host:5432/db",),
            exc_info=(type(exc), exc, exc.__traceback__),
        )
        rec.extra_fields = {"token": "Bearer topsecrettoken12345"}  # type: ignore[attr-defined]
        formatted = fmt.format(rec)
    assert "secret@host" not in formatted
    assert "topsecrettoken12345" not in formatted
    assert "[REDACTED]" in formatted
    get_settings.cache_clear()
