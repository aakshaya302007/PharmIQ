"""Shared dataclasses, query context resolution, and response builders for AI Decision Intelligence."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from app.services.ai_tools import resolve_entities

FOLLOWUP_KEYWORDS: tuple[str, ...] = (
    " it",
    "that medicine",
    "this medicine",
    "this transfer",
    "the transfer",
    "recommended transfer",
    "another hospital",
    "how much will it cost",
    "is it safe",
    "why is it",
    "after the transfer",
    "improvement will the transfer",
    "open the",
    "which facility",
    "which hospital",
    "lowest stock",
    "lowest usable",
    "highest stock",
    "highest usable",
    "least stock",
    "most stock",
    "facility breakdown",
)

LANG_NOTE_TEXT = (
    "Multilingual translation to Hindi/Tamil requires live Gemini API configuration; "
    "displaying verified rule-based intelligence in English."
)


@dataclass(slots=True)
class DeterministicQueryContext:
    """Resolved entities, constraints, and multi-turn state for deterministic handlers."""

    session: dict[str, Any]
    question: str
    q_low: str
    entities: dict[str, Any]
    fac: dict[str, Any] | None
    meds: list[dict[str, Any]]
    cat: str | None
    storage: str | None
    top_n: int | None
    max_val: float | None
    min_val: float | None
    horizon: int
    is_followup: bool
    active_med_id: str | None
    active_med_name: str | None
    active_fac_id: str | None
    lang_note: str | None
    new_ctx: dict[str, Any] = field(default_factory=dict)


def extract_numeric_constraint(q_low: str) -> tuple[int | None, float | None, float | None]:
    """Extract top-N, max threshold, or min threshold from natural language."""
    top_n = None
    m_top = re.search(r"\b(?:top|first|lowest|highest)\s+(\d{1,2})\b", q_low)
    if m_top:
        top_n = int(m_top.group(1))

    max_val = None
    m_lt = re.search(r"(?:under|less than|below|<|<=|within)\s+(\d+(?:\.\d+)?)", q_low)
    if m_lt:
        max_val = float(m_lt.group(1))

    min_val = None
    m_gt = re.search(r"(?:above|more than|over|greater than|>|>=|at least)\s+(\d+(?:\.\d+)?)", q_low)
    if m_gt:
        min_val = float(m_gt.group(1))

    return top_n, max_val, min_val


def format_response_skeleton(
    *,
    heading: str,
    direct_answer: str,
    response_mode: str = "analytical",
    risk_summary: str = "",
    medicine_facility: str = "Network-wide",
    current_stock: str = "N/A",
    predicted_daily_demand: str = "N/A",
    estimated_stockout_time: str = "N/A",
    risk_reason: str = "",
    recommended_action: str = "",
    redistribution_or_procurement_details: str = "",
    expected_simulated_impact: str = "",
    cost_summary_inr: str = "",
    summary_metrics: list[dict[str, Any]] | None = None,
    table: list[dict[str, Any]] | None = None,
    chart: dict[str, Any] | None = None,
    before_after: dict[str, Any] | None = None,
    methodology: dict[str, Any] | None = None,
    data_references: list[str] | None = None,
    action_links: list[dict[str, str]] | None = None,
    language_note: str | None = None,
) -> dict[str, Any]:
    """Assemble the standardized AI assistant structured response payload."""
    return {
        "heading": heading,
        "summary": direct_answer,
        "direct_answer": direct_answer,
        "response_mode": response_mode,
        "risk_summary": risk_summary,
        "medicine_facility": medicine_facility,
        "current_stock": current_stock,
        "predicted_daily_demand": predicted_daily_demand,
        "estimated_stockout_time": estimated_stockout_time,
        "risk_reason": risk_reason,
        "recommended_action": recommended_action,
        "redistribution_or_procurement_details": redistribution_or_procurement_details,
        "expected_simulated_impact": expected_simulated_impact,
        "cost_summary_inr": cost_summary_inr,
        "summary_metrics": summary_metrics or [],
        "table": table or [],
        "chart": chart,
        "before_after": before_after,
        "methodology": methodology,
        "data_references": data_references or [],
        "action_links": action_links or [],
        "language_note": language_note,
        "structured_points": {
            "why_shortage_occurs": risk_reason or direct_answer,
            "recommended_action": recommended_action or direct_answer,
            "constraints_applied": "Donor safety buffer, FEFO non-expired batches (>=3d), cold-chain & lane checks enforced.",
            "expected_impact": expected_simulated_impact or direct_answer,
        },
    }


def _resolve_horizon_days(q_low: str) -> int:
    if "30 day" in q_low or "30d" in q_low:
        return 30
    if "7 day" in q_low or "this week" in q_low:
        return 7
    return 14


def build_deterministic_context(
    session: dict[str, Any],
    question: str,
    facility_id: str | None,
    medicine_id: str | None,
    prev_ctx: dict[str, Any],
    lang: str,
) -> DeterministicQueryContext:
    """Resolve entities, follow-up pronouns, and active session scope."""
    q_low = question.lower().strip()
    entities = resolve_entities(session, question, facility_hint=facility_id, medicine_hint=medicine_id)
    fac = entities["facility"]
    meds = entities["medicines"]
    top_n, max_val, min_val = extract_numeric_constraint(q_low)
    horizon = _resolve_horizon_days(q_low)

    is_followup = any(w in q_low for w in FOLLOWUP_KEYWORDS)
    active_med_id = meds[0]["id"] if meds else (prev_ctx.get("medicine_id") if is_followup else None)
    active_med_name = meds[0]["name"] if meds else (prev_ctx.get("medicine_name") if is_followup else None)
    explicit_network = bool(entities.get("explicit_network_scope"))
    active_fac_id = None if explicit_network else (fac["id"] if fac else (prev_ctx.get("facility_id") if is_followup else None))
    lang_note = LANG_NOTE_TEXT if lang in ("hi", "ta") else None

    new_ctx: dict[str, Any] = {
        "medicine_id": active_med_id,
        "medicine_name": active_med_name,
        "facility_id": active_fac_id,
        "proposal_id": prev_ctx.get("proposal_id"),
    }
    return DeterministicQueryContext(
        session=session,
        question=question,
        q_low=q_low,
        entities=entities,
        fac=fac,
        meds=meds,
        cat=entities["category"],
        storage=entities["storage_requirement"],
        top_n=top_n,
        max_val=max_val,
        min_val=min_val,
        horizon=horizon,
        is_followup=is_followup,
        active_med_id=active_med_id,
        active_med_name=active_med_name,
        active_fac_id=active_fac_id,
        lang_note=lang_note,
        new_ctx=new_ctx,
    )
