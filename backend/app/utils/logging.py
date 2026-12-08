"""Structured JSON logging compatible with Google Cloud Logging and secret sanitization."""

from __future__ import annotations

import json
import logging
import re
from datetime import UTC, datetime
from typing import Any

_SECRET_PATTERNS = [
    re.compile(r"(AIza[0-9A-Za-z\-_]{20,})"),
    re.compile(r"(eyJ[0-9A-Za-z\-_]+\.[0-9A-Za-z\-_]+\.[0-9A-Za-z\-_]+)"),
    re.compile(r"(postgres(?:ql)?://[^\s\"']+)"),
    re.compile(r"(Bearer\s+[0-9A-Za-z\-_.]+)", re.IGNORECASE),
]


def sanitize_log_text(text: str) -> str:
    cleaned = text
    for pat in _SECRET_PATTERNS:
        cleaned = pat.sub("[REDACTED]", cleaned)
    return cleaned


class CloudJsonFormatter(logging.Formatter):
    """Formats log records as Cloud Logging compatible JSON lines."""

    _SEVERITY_MAP = {
        logging.DEBUG: "DEBUG",
        logging.INFO: "INFO",
        logging.WARNING: "WARNING",
        logging.ERROR: "ERROR",
        logging.CRITICAL: "CRITICAL",
    }

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "severity": self._SEVERITY_MAP.get(record.levelno, "INFO"),
            "logger": record.name,
            "message": sanitize_log_text(record.getMessage()),
        }
        if hasattr(record, "extra_fields") and isinstance(record.extra_fields, dict):
            for k, v in record.extra_fields.items():
                payload[k] = sanitize_log_text(str(v)) if isinstance(v, str) else v
        if record.exc_info:
            payload["exception"] = sanitize_log_text(self.formatException(record.exc_info))
        return json.dumps(payload, default=str)


def configure_logging(level_name: str = "INFO") -> None:
    level = getattr(logging, level_name.upper(), logging.INFO)
    root = logging.getLogger("pharmiq")
    root.setLevel(level)
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(CloudJsonFormatter())
        root.addHandler(handler)
    root.propagate = False


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(f"pharmiq.{name}")
