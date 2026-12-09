"""Database connection manager supporting Supabase PostgreSQL and local SQLite fallback.

Design priorities:
- Zero external cloud credentials needed locally (SQLite fallback with WAL mode).
- Serialized write transactions and short-lived connections to prevent SQLite locking.
- Unified parameterized query helper (`?` placeholders translated to `%s` for PostgreSQL).
- Atomic transaction context manager for inventory and transfer mutations.
"""

from __future__ import annotations

import contextlib
import queue
import sqlite3
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.utils.logging import get_logger

logger = get_logger("database")

_SQLITE_WRITE_LOCK = threading.RLock()
_SCHEMA_PATH = Path(__file__).resolve().parents[3] / "database" / "schema.sql"


def _close_quietly(conn: Any, reason: str) -> None:
    """Close a DB connection during pool eviction/teardown while logging unexpected failures."""
    try:
        conn.close()
    except Exception as exc:
        logger.debug(
            "Connection close skipped",
            extra={"extra_fields": {"reason": reason, "error": type(exc).__name__}},
        )


def _rollback_quietly(conn: Any, reason: str) -> bool:
    """Reset connection state before pool return or after transaction error."""
    try:
        conn.rollback()
        return True
    except Exception as exc:
        logger.debug(
            "Connection rollback failed",
            extra={"extra_fields": {"reason": reason, "error": type(exc).__name__}},
        )
        return False


class UnifiedCursor:
    """Wraps SQLite or psycopg cursor so both accept `?` placeholders and return dicts."""

    def __init__(self, raw_cursor: Any, is_postgres: bool) -> None:
        self._cur = raw_cursor
        self._is_postgres = is_postgres

    def _adapt_sql(self, sql: str) -> str:
        if not self._is_postgres:
            return sql
        # Replace parameter placeholders outside string literals
        out: list[str] = []
        in_quote = False
        for ch in sql:
            if ch == "'":
                in_quote = not in_quote
                out.append(ch)
            elif ch == "?" and not in_quote:
                out.append("%s")
            else:
                out.append(ch)
        return "".join(out)

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> UnifiedCursor:
        self._cur.execute(self._adapt_sql(sql), params)
        return self

    def executemany(self, sql: str, seq_of_params: list[tuple[Any, ...]]) -> UnifiedCursor:
        self._cur.executemany(self._adapt_sql(sql), seq_of_params)
        return self

    def fetchone(self) -> dict[str, Any] | None:
        row = self._cur.fetchone()
        if row is None:
            return None
        return dict(row)

    def fetchall(self) -> list[dict[str, Any]]:
        rows = self._cur.fetchall()
        return [dict(r) for r in rows]


class DatabaseManager:
    """Manages connections and schema initialization for SQLite or PostgreSQL."""

    def __init__(self) -> None:
        self._initialized = False
        self._init_lock = threading.Lock()
        self._pg_pool_lock = threading.Lock()
        self._pg_pools: dict[str, queue.Queue[tuple[Any, float]]] = {}

    @property
    def backend_name(self) -> str:
        return "postgresql" if get_settings().is_postgres_configured else "sqlite"

    def _connect_sqlite(self) -> sqlite3.Connection:
        settings = get_settings()
        db_path = Path(settings.sqlite_path)
        db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(
            str(db_path),
            timeout=15.0,
            isolation_level=None,  # Explicit transaction control
            check_same_thread=False,
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA busy_timeout=10000;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _connect_postgres(self) -> Any:
        import psycopg
        from psycopg.rows import dict_row

        settings = get_settings()
        conn = psycopg.connect(
            settings.database_url,
            row_factory=dict_row,
            connect_timeout=10,
            prepare_threshold=None,
        )
        return conn

    def _get_pg_pool(self, dsn: str) -> queue.Queue[tuple[Any, float]]:
        with self._pg_pool_lock:
            pool = self._pg_pools.get(dsn)
            if pool is None:
                pool = queue.Queue(maxsize=10)
                self._pg_pools[dsn] = pool
            return pool

    def _borrow_pg_conn(self) -> Any:
        dsn = get_settings().database_url
        pool = self._get_pg_pool(dsn)
        now = time.monotonic()
        while True:
            try:
                conn, last_used = pool.get_nowait()
            except queue.Empty:
                return self._connect_postgres()
            if getattr(conn, "closed", True) or getattr(conn, "broken", False):
                _close_quietly(conn, "stale_or_broken_borrow")
                continue
            if (now - last_used) > 45.0:
                try:
                    conn.execute("SELECT 1")
                    conn.rollback()
                except Exception:
                    _close_quietly(conn, "keepalive_failed")
                    continue
            return conn

    def _return_pg_conn(self, conn: Any, *, broken: bool = False) -> None:
        if broken or getattr(conn, "closed", True) or getattr(conn, "broken", False):
            _close_quietly(conn, "broken_return")
            return
        if not _rollback_quietly(conn, "reset_before_pool"):
            _close_quietly(conn, "rollback_failed_return")
            return
        pool = self._get_pg_pool(get_settings().database_url)
        try:
            pool.put_nowait((conn, time.monotonic()))
        except queue.Full:
            _close_quietly(conn, "pool_full")

    def close_pools(self) -> None:
        with self._pg_pool_lock:
            pools = list(self._pg_pools.values())
            self._pg_pools.clear()
        for pool in pools:
            while True:
                try:
                    conn, _ = pool.get_nowait()
                except queue.Empty:
                    break
                _close_quietly(conn, "shutdown_pool")

    @contextmanager
    def read_cursor(self) -> Iterator[UnifiedCursor]:
        """Short-lived read-only connection (pooled for PostgreSQL)."""
        is_pg = get_settings().is_postgres_configured
        if is_pg:
            conn = self._borrow_pg_conn()
            failed = False
            try:
                cur = conn.cursor()
                yield UnifiedCursor(cur, True)
            except Exception:
                failed = True
                raise
            finally:
                self._return_pg_conn(conn, broken=failed)
        else:
            conn = self._connect_sqlite()
            try:
                cur = conn.cursor()
                yield UnifiedCursor(cur, False)
            finally:
                conn.close()

    @contextmanager
    def write_transaction(self) -> Iterator[UnifiedCursor]:
        """Atomic write transaction, serialized for SQLite and pooled for PostgreSQL."""
        is_pg = get_settings().is_postgres_configured
        if is_pg:
            conn = self._borrow_pg_conn()
            failed = False
            try:
                cur = conn.cursor()
                yield UnifiedCursor(cur, True)
                conn.commit()
            except Exception:
                failed = True
                _rollback_quietly(conn, "pg_transaction_error")
                raise
            finally:
                self._return_pg_conn(conn, broken=failed)
        else:
            with _SQLITE_WRITE_LOCK:
                conn = self._connect_sqlite()
                try:
                    conn.execute("BEGIN IMMEDIATE;")
                    cur = conn.cursor()
                    yield UnifiedCursor(cur, False)
                    conn.execute("COMMIT;")
                except Exception:
                    with contextlib.suppress(sqlite3.Error):
                        conn.execute("ROLLBACK;")
                    raise
                finally:
                    conn.close()

    def init_schema(self) -> None:
        with self._init_lock:
            if self._initialized:
                return
            is_pg = get_settings().is_postgres_configured
            if is_pg:
                # Fast-path: skip 29 sequential DDL statements over WAN if all core tables already exist
                with self.read_cursor() as cur:
                    cur.execute(
                        """
                        SELECT COUNT(DISTINCT table_name) AS cnt
                        FROM information_schema.tables
                        WHERE table_schema = current_schema()
                          AND table_name IN (
                              'demo_sessions', 'facilities', 'medicines', 'suppliers',
                              'transportation_constraints', 'historical_consumption',
                              'medicine_batches', 'inventory', 'stock_movements',
                              'purchase_orders', 'redistribution_proposals',
                              'transfer_reservations', 'simulated_transfers',
                              'scenario_events', 'audit_events', 'ai_messages'
                          )
                        """
                    )
                    tbl_row = cur.fetchone()
                if tbl_row and int(tbl_row["cnt"]) == 16:
                    self._initialized = True
                    logger.info(
                        "Database schema verified",
                        extra={"extra_fields": {"backend": self.backend_name}},
                    )
                    return
            else:
                with _SQLITE_WRITE_LOCK:
                    init_conn = self._connect_sqlite()
                    try:
                        init_conn.execute("PRAGMA journal_mode=WAL;")
                    finally:
                        init_conn.close()
            sql_text = _SCHEMA_PATH.read_text(encoding="utf-8")
            statements = [s.strip() for s in sql_text.split(";") if s.strip()]
            with self.write_transaction() as cur:
                # Apply safe incremental migrations for existing local SQLite databases
                if not is_pg:
                    cur.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name='medicines'"
                    )
                    if cur.fetchone():
                        cur.execute("PRAGMA table_info(medicines)")
                        med_cols = {r["name"] for r in cur.fetchall()}
                        if "session_id" not in med_cols:
                            # Rebuild local dev DB cleanly when upgrading from v1 schema
                            for tbl in (
                                "ai_messages",
                                "stock_movements",
                                "audit_events",
                                "scenario_events",
                                "simulated_transfers",
                                "transfer_reservations",
                                "redistribution_proposals",
                                "purchase_orders",
                                "inventory",
                                "medicine_batches",
                                "historical_consumption",
                                "transportation_constraints",
                                "medicines",
                                "facilities",
                                "suppliers",
                                "demo_sessions",
                            ):
                                cur.execute(f"DROP TABLE IF EXISTS {tbl}")

                for stmt in statements:
                    cur.execute(stmt)
            self._initialized = True
            logger.info(
                "Database schema initialized",
                extra={"extra_fields": {"backend": self.backend_name}},
            )

    def reset_initialization_flag(self) -> None:
        with self._init_lock:
            self._initialized = False
        self.close_pools()

    def health_check(self) -> dict[str, Any]:
        try:
            with self.read_cursor() as cur:
                cur.execute("SELECT 1 AS ok")
                row = cur.fetchone()
            return {"status": "healthy", "backend": self.backend_name, "ok": bool(row and row.get("ok") == 1)}
        except Exception as exc:
            logger.error("Database health check failed", extra={"extra_fields": {"error": str(exc)}})
            return {"status": "unhealthy", "backend": self.backend_name, "ok": False}


db = DatabaseManager()
