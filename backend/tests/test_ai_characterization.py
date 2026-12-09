"""Characterization tests locking down deterministic AI engine intent routing and payloads."""

from __future__ import annotations

from typing import Any

from app.services.ai_service import _answer_open_ended_deterministic
from app.services.session_service import get_session_record
from tests.conftest import ASGITestClient

CHARACTERIZATION_PROBES: list[tuple[str, str, str | None, str | None, dict[str, Any], str]] = [
    ("case_a_multi_formulation", "Compare Insulin across facilities", None, None, {}, "en"),
    ("case_1_open_transfer", "Open the recommended transfer", None, None, {}, "en"),
    ("case_2_health_why", "Why is FAC-01 inventory health at that %?", "FAC-01", None, {}, "en"),
    ("case_2_chart_explain", "How is this graph generated?", None, None, {}, "en"),
    ("case_2_unused_stock", "How is predicted unused stock calculated?", None, None, {}, "en"),
    ("case_2_procurement_cost", "How is procurement cost calculated?", None, None, {}, "en"),
    ("case_2_sim_formula", "How are these simulation numbers calculated?", None, None, {}, "en"),
    ("case_2_forecast_formula", "Explain the calculation methodology for Oxytocin", None, None, {}, "en"),
    ("case_3_whatif_double", "What happens if medicine demand doubles?", None, None, {}, "en"),
    ("case_3_baseline_only", "What changed in the active simulation?", None, None, {}, "en"),
    (
        "case_4b_oxytocin_not_exp",
        "Why is Oxytocin not recommended for expiry-driven redistribution?",
        None,
        None,
        {},
        "en",
    ),
    ("case_4b_diazepam_rec", "Why is Diazepam recommended for redistribution?", None, None, {}, "en"),
    (
        "case_4_cross_match",
        "Which near-expiry medicines are also short at another hospital and what does transfer cost?",
        None,
        None,
        {},
        "en",
    ),
    ("case_5_transfer_cost", "How much will the transfer for Oxytocin cost?", None, None, {}, "en"),
    ("case_5_transfer_safety", "Is redistributing Oxytocin safe and what will happen after?", None, None, {}, "en"),
    ("case_6_movements", "Show recent stock movements and adjustments", None, None, {}, "en"),
    ("case_7_expiry_window", "Which medicines are expiring in 45 days?", None, None, {}, "en"),
    ("case_8_procurement_plan", "What immediate procurement orders should we buy this week?", None, None, {}, "en"),
    ("case_9_valuation", "What is our inventory valuation by category?", None, None, {}, "en"),
    ("case_9_compare_hospitals", "Which hospital has the highest shortage risk?", None, None, {}, "en"),
    ("case_10_inv_filter", "How many Antibiotics require cold chain?", None, None, {}, "en"),
    ("case_11_unmatched", "What is the stock of UnknownWonderDrug123?", None, None, {}, "en"),
    ("case_11_network_oxytocin", "How much Oxytocin is available across all facilities?", None, None, {}, "en"),
    ("case_11_why_oxytocin", "Why is Oxytocin at Metro General Hospital at risk?", "FAC-01", None, {}, "en"),
    ("case_12_out_of_scope", "What is the weather forecast tomorrow?", None, None, {}, "en"),
    ("case_12_default_critical", "Which critical shortages need urgent attention?", None, None, {}, "en"),
    ("lang_note_hi", "Which critical shortages need urgent attention?", None, None, {}, "hi"),
]


def run_characterization_snapshot(client: Any) -> dict[str, dict[str, Any]]:
    """Execute all characterization probes on an isolated standard session."""
    sess_res = client.post("/api/sessions", json={"dataset_mode": "standard"})
    assert sess_res.status_code == 200
    session_id = sess_res.json()["session_id"]
    session = get_session_record(session_id)
    assert session is not None

    out: dict[str, dict[str, Any]] = {}
    for label, question, fac_id, med_id, prev_ctx, lang in CHARACTERIZATION_PROBES:
        resp, new_ctx = _answer_open_ended_deterministic(session, question, fac_id, med_id, prev_ctx, lang)
        out[label] = {"resp": resp, "ctx": new_ctx}

    # Multi-turn follow-up chain using live previous context
    r1, ctx1 = _answer_open_ended_deterministic(session, "Which medicine is most critical?", None, None, {}, "en")
    r2, ctx2 = _answer_open_ended_deterministic(session, "Can another hospital provide it?", None, None, ctx1, "en")
    r3, ctx3 = _answer_open_ended_deterministic(session, "Is it safe?", None, None, ctx2, "en")
    r4, ctx4 = _answer_open_ended_deterministic(session, "How much will it cost?", None, None, ctx3, "en")
    r5, ctx5 = _answer_open_ended_deterministic(session, "Open the recommended transfer", None, None, ctx4, "en")
    out["followup_chain"] = {
        "r1": r1,
        "ctx1": ctx1,
        "r2": r2,
        "ctx2": ctx2,
        "r3": r3,
        "ctx3": ctx3,
        "r4": r4,
        "ctx4": ctx4,
        "r5": r5,
        "ctx5": ctx5,
    }
    return out


def test_deterministic_engine_characterization_all_branches(client: ASGITestClient) -> None:
    snap = run_characterization_snapshot(client)

    assert snap["case_a_multi_formulation"]["resp"]["heading"] == "Clarification: Multiple Formulations Matched"
    assert snap["case_a_multi_formulation"]["resp"]["response_mode"] == "guardrail"

    assert snap["case_1_open_transfer"]["resp"]["heading"].startswith("Open Transfer for Review:")
    assert snap["case_1_open_transfer"]["resp"]["action_links"][0]["to"].startswith("/redistribution?proposalId=")

    assert snap["case_2_health_why"]["resp"]["heading"].startswith("Facility Health Breakdown:")
    assert snap["case_2_health_why"]["resp"]["methodology"] is not None
    assert snap["case_2_chart_explain"]["resp"]["heading"] == "Analytics & Chart Generation Methodology"
    assert snap["case_2_unused_stock"]["resp"]["heading"] == "Predicted Unused Stock Calculation (FEFO)"
    assert snap["case_2_procurement_cost"]["resp"]["heading"] == "Procurement Cost Calculation Methodology (INR)"
    assert snap["case_2_sim_formula"]["resp"]["heading"] == "Scenario Simulation Calculation Methodology"
    assert snap["case_2_forecast_formula"]["resp"]["heading"].startswith("Forecast Explanation: Oxytocin")

    assert snap["case_3_whatif_double"]["resp"]["heading"].startswith("Hypothetical What-If")
    assert snap["case_3_whatif_double"]["resp"]["response_mode"] == "comparison"
    assert snap["case_3_baseline_only"]["resp"]["heading"] == "Scenario Simulation Status"

    assert snap["case_4b_oxytocin_not_exp"]["resp"]["heading"].startswith("Expiry Redistribution Eligibility:")
    diazepam_resp = snap["case_4b_diazepam_rec"]["resp"]
    assert diazepam_resp["heading"] == "Why Diazepam Is Recommended for Redistribution"
    assert diazepam_resp["current_stock"] != "N/A"
    assert diazepam_resp["predicted_daily_demand"] != "N/A"
    assert diazepam_resp["summary_metrics"]
    assert all(str(m.get("value", "")).strip() not in ("", "N/A") for m in diazepam_resp["summary_metrics"])

    for label, entry in snap.items():
        if label == "followup_chain":
            continue
        metrics = entry["resp"].get("summary_metrics") or []
        assert all(str(m.get("value", "")).strip() not in ("", "N/A") for m in metrics)

    assert snap["case_4_cross_match"]["resp"]["heading"] == "Near-Expiry Surplus Matched to Shortage Hospitals"
    assert snap["case_5_transfer_cost"]["resp"]["response_mode"] == "concise"
    assert "₹" in snap["case_5_transfer_cost"]["resp"]["cost_summary_inr"]
    assert snap["case_5_transfer_safety"]["resp"]["before_after"] is not None

    assert "Movement" in snap["case_6_movements"]["resp"]["heading"]
    assert snap["case_7_expiry_window"]["resp"]["heading"] == "Expiry Intelligence (45-Day FEFO Window)"
    assert snap["case_8_procurement_plan"]["resp"]["heading"] == "Intelligent Procurement & Supplier Plan"
    assert snap["case_9_valuation"]["resp"]["heading"] == "Network Inventory Valuation by Category (INR)"
    assert snap["case_9_compare_hospitals"]["resp"]["heading"] == "Healthcare Facility Risk & Stock Comparison"
    assert snap["case_10_inv_filter"]["resp"]["heading"] == "Dynamic Inventory Query Results"
    assert snap["case_11_unmatched"]["resp"]["heading"] == "Medicine Not Found in Current Session"
    assert "Availability Across All" in snap["case_11_network_oxytocin"]["resp"]["heading"]
    assert snap["case_11_why_oxytocin"]["resp"]["heading"].startswith("Supply Analysis: Oxytocin")
    assert snap["case_12_out_of_scope"]["resp"]["heading"] == "Rule-Based Fallback Scope Notice"
    assert snap["case_12_default_critical"]["resp"]["heading"].startswith("Most Critical Stockout Risks")
    assert snap["lang_note_hi"]["resp"]["language_note"] is not None

    chain = snap["followup_chain"]
    assert chain["ctx1"]["medicine_id"] is not None
    assert chain["r3"]["before_after"] is not None
    assert chain["r4"]["response_mode"] == "concise"
    assert chain["r5"]["action_links"][0]["to"].startswith("/redistribution?proposalId=")
