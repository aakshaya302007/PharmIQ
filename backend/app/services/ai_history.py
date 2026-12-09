"""Session-scoped AI conversation persistence, history loading, and metadata management."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import HTTPException

from app.database.connection import db


def _parse_json_dict(raw: str | None) -> dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


def load_conversation_history(
    session_id: str, conversation_id: str, limit: int = 8
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Load chronological messages and merged follow-up context for a conversation."""
    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, role, content_text, response_json, context_json, created_at
            FROM ai_messages
            WHERE session_id = ? AND conversation_id = ?
            ORDER BY created_at ASC, CASE role WHEN 'user' THEN 0 ELSE 1 END ASC, id ASC
            """,
            (session_id, conversation_id),
        )
        rows = cur.fetchall()

    merged_ctx: dict[str, Any] = {}
    for row in rows:
        ctx = _parse_json_dict(row.get("context_json"))
        merged_ctx.update({k: v for k, v in ctx.items() if v is not None})

    messages = [
        {
            "id": row["id"],
            "role": row["role"],
            "text": row["content_text"],
            "payload": _parse_json_dict(row.get("response_json")) if row["role"] == "assistant" else None,
            "created_at": row["created_at"],
        }
        for row in rows[-limit:]
    ]
    return messages, merged_ctx


def save_turn(
    session_id: str,
    conversation_id: str,
    question: str,
    response_payload: dict[str, Any],
    context_update: dict[str, Any],
) -> tuple[str, str]:
    """Persist user + assistant messages chronologically inside a single write transaction."""
    user_dt = datetime.now(UTC)
    asst_dt = datetime.now(UTC)
    if asst_dt <= user_dt:
        asst_dt = user_dt + timedelta(microseconds=1)

    user_msg_id = f"MSG-{uuid.uuid4().hex[:12]}"
    asst_msg_id = f"MSG-{uuid.uuid4().hex[:12]}"
    with db.write_transaction() as cur:
        cur.execute(
            """
            INSERT INTO ai_messages (id, session_id, conversation_id, role, content_text, response_json, context_json, created_at)
            VALUES (?, ?, ?, 'user', ?, '{}', '{}', ?)
            """,
            (user_msg_id, session_id, conversation_id, question, user_dt.isoformat(timespec="microseconds")),
        )
        cur.execute(
            """
            INSERT INTO ai_messages (id, session_id, conversation_id, role, content_text, response_json, context_json, created_at)
            VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?)
            """,
            (
                asst_msg_id,
                session_id,
                conversation_id,
                response_payload.get("direct_answer", ""),
                json.dumps(response_payload, default=str),
                json.dumps(context_update, default=str),
                asst_dt.isoformat(timespec="microseconds"),
            ),
        )
    return user_msg_id, asst_msg_id


def get_conversation_history(session_id: str, conversation_id: str) -> list[dict[str, Any]]:
    messages, _ = load_conversation_history(session_id, conversation_id, limit=200)
    return messages


def clear_conversation(session_id: str, conversation_id: str) -> None:
    with db.write_transaction() as cur:
        cur.execute(
            "DELETE FROM ai_messages WHERE session_id = ? AND conversation_id = ?",
            (session_id, conversation_id),
        )


def delete_conversation(session_id: str, conversation_id: str) -> None:
    clear_conversation(session_id, conversation_id)


def _accumulate_conversation_row(entry: dict[str, Any], row: dict[str, Any]) -> None:
    entry["message_count"] += 1
    entry["updated_at"] = row["created_at"]
    txt = str(row.get("content_text") or "").strip()
    if row["role"] == "user" and not entry["title"]:
        entry["title"] = (txt[:46] + "...") if len(txt) > 46 else txt
    if txt:
        entry["last_preview"] = (txt[:72] + "...") if len(txt) > 72 else txt
    if row["role"] == "assistant":
        resp_meta = _parse_json_dict(row.get("response_json"))
        if resp_meta:
            entry["last_provider"] = resp_meta.get("service_status") or resp_meta.get("provider")
    ctx = _parse_json_dict(row.get("context_json"))
    if ctx.get("conversation_title"):
        entry["custom_title"] = str(ctx["conversation_title"]).strip()


def list_conversations(session_id: str) -> list[dict[str, Any]]:
    """Return all conversations for the active session ordered by most recent update."""
    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, conversation_id, role, content_text, response_json, context_json, created_at
            FROM ai_messages
            WHERE session_id = ?
            ORDER BY created_at ASC, CASE role WHEN 'user' THEN 0 ELSE 1 END ASC, id ASC
            """,
            (session_id,),
        )
        rows = cur.fetchall()

    grouped: dict[str, dict[str, Any]] = {}
    for r in rows:
        cid = r["conversation_id"]
        entry = grouped.setdefault(
            cid,
            {
                "conversation_id": cid,
                "title": "",
                "custom_title": None,
                "message_count": 0,
                "created_at": r["created_at"],
                "updated_at": r["created_at"],
                "last_preview": "",
                "last_provider": None,
            },
        )
        _accumulate_conversation_row(entry, r)

    result = [
        {
            "conversation_id": e["conversation_id"],
            "title": e["custom_title"] or e["title"] or "New conversation",
            "message_count": e["message_count"],
            "created_at": e["created_at"],
            "updated_at": e["updated_at"],
            "last_preview": e["last_preview"],
            "last_provider": e["last_provider"],
        }
        for e in grouped.values()
    ]
    result.sort(key=lambda item: item["updated_at"], reverse=True)
    return result


def rename_conversation(session_id: str, conversation_id: str, title: str) -> dict[str, Any]:
    """Persist a custom conversation title in the session's conversation metadata."""
    clean_title = title.strip()
    if not clean_title:
        raise HTTPException(status_code=422, detail="Conversation title cannot be empty.")

    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, context_json
            FROM ai_messages
            WHERE session_id = ? AND conversation_id = ?
            ORDER BY created_at DESC, CASE role WHEN 'assistant' THEN 0 ELSE 1 END ASC, id DESC
            LIMIT 1
            """,
            (session_id, conversation_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Conversation not found.")

    ctx = _parse_json_dict(row.get("context_json"))
    ctx["conversation_title"] = clean_title[:120]
    with db.write_transaction() as cur:
        cur.execute(
            "UPDATE ai_messages SET context_json = ? WHERE id = ? AND session_id = ?",
            (json.dumps(ctx, default=str), row["id"], session_id),
        )
    return {"conversation_id": conversation_id, "title": ctx["conversation_title"]}


def drop_last_turn(session_id: str, conversation_id: str, question: str) -> None:
    """Remove the trailing assistant/user turn before regenerating a response cleanly."""
    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, role, content_text
            FROM ai_messages
            WHERE session_id = ? AND conversation_id = ?
            ORDER BY created_at DESC, CASE role WHEN 'assistant' THEN 0 ELSE 1 END ASC, id DESC
            LIMIT 2
            """,
            (session_id, conversation_id),
        )
        tail = cur.fetchall()
    if not tail:
        return
    ids_to_delete: list[str] = []
    if tail[0]["role"] == "assistant":
        ids_to_delete.append(tail[0]["id"])
        if len(tail) > 1 and tail[1]["role"] == "user" and tail[1]["content_text"].strip() == question:
            ids_to_delete.append(tail[1]["id"])
    elif tail[0]["role"] == "user" and tail[0]["content_text"].strip() == question:
        ids_to_delete.append(tail[0]["id"])
    if ids_to_delete:
        with db.write_transaction() as cur:
            for mid in ids_to_delete:
                cur.execute(
                    "DELETE FROM ai_messages WHERE id = ? AND session_id = ?",
                    (mid, session_id),
                )
