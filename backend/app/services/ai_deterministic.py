"""Focused deterministic intent handlers and dispatcher for PharmIQ AI Decision Intelligence."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from app.services.ai_explain_handlers import (
    handle_chart_methodology,
    handle_general_methodology,
    handle_health_explanation,
    handle_procurement_cost_methodology,
    handle_scenario_whatif,
    handle_unused_stock_methodology,
)
from app.services.ai_inventory_handlers import (
    handle_facility_comparison_and_valuation,
    handle_inventory_filter_query,
    handle_medicine_analysis_and_aggregation,
)
from app.services.ai_redistribution_handlers import (
    handle_expiry_shortage_crossmatch,
    handle_redistribution_eligibility_diagnosis,
    handle_redistribution_query,
)
from app.services.ai_response_builders import (
    DeterministicQueryContext,
    build_deterministic_context,
    format_response_skeleton,
)
from app.services.ai_tools import (
    tool_find_redistribution_opportunities,
    tool_get_expiry_risks,
    tool_get_movements_and_batches,
    tool_get_procurement_recommendations,
    tool_get_stockout_risks,
)
from app.utils.formatters import format_inr

_DOMAIN_KEYWORDS: tuple[str, ...] = (
    "shortage",
    "stockout",
    "critical",
    "risk",
    "urgent",
    "priority",
    "attention",
    "run out",
    "deplet",
    "stock",
    "inventory",
    "medicine",
    "drug",
    "supply",
    "hospital",
    "facility",
    "network",
    "demand forecast",
    "stock forecast",
    "consumption forecast",
    "demand",
    "status",
    "overview",
    "alert",
    "prevent",
    "recommend",
    "batch",
    "safety",
)


def _handle_ambiguous_medicine(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case A: Clarification prompt when multiple formulations match without a facility scope."""
    if not (len(ctx.meds) > 1 and not ctx.fac):
        return None
    med_names = ", ".join(f"{m['name']} ({m['strength']})" for m in ctx.meds[:4])
    return format_response_skeleton(
        heading="Clarification: Multiple Formulations Matched",
        direct_answer=(
            f"Multiple formulations matched your question: {med_names}. "
            "Specify which formulation or facility you want to inspect, or review all matched items below."
        ),
        response_mode="guardrail",
        data_references=["medicines_master"],
        action_links=[{"label": "View Medicine Inventory", "to": f"/inventory?search={ctx.meds[0]['name']}"}],
        language_note=ctx.lang_note,
    )


def _handle_open_transfer_link(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 1: Explicit deep-link navigation to a recommended proposed transfer."""
    if not (("open" in ctx.q_low or "show me" in ctx.q_low or "take me to" in ctx.q_low) and "transfer" in ctx.q_low):
        return None
    props = tool_find_redistribution_opportunities(
        ctx.session, medicine_id=ctx.active_med_id, facility_id=ctx.active_fac_id, status="proposed", limit=3
    )
    prop = props["proposals"][0] if props["proposals"] else None
    if not prop:
        return None

    ctx.new_ctx["proposal_id"] = prop["proposal_id"]
    ctx.new_ctx["medicine_id"] = prop["medicine_id"]
    ctx.new_ctx["medicine_name"] = prop["medicine_name"]
    return format_response_skeleton(
        heading=f"Open Transfer for Review: {prop['medicine_name']}",
        direct_answer=(
            f"Use Review Transfer below to open the proposal for {int(prop['quantity'])} {prop['unit']} of "
            f"{prop['medicine_name']} ({prop['donor_facility_code']} → {prop['recipient_facility_code']}, "
            f"cost {format_inr(prop['transport_cost_inr'])}) for human safety verification and approval."
        ),
        response_mode="concise",
        medicine_facility=f"{prop['medicine_name']} ({prop['donor_facility_code']} → {prop['recipient_facility_code']})",
        cost_summary_inr=format_inr(prop["transport_cost_inr"]),
        recommended_action="Human confirmation required in Smart Redistribution drawer; AI Assistant remains read-only.",
        data_references=[f"Proposal {prop['proposal_id']}", f"Batch {prop['batch_number']}"],
        action_links=[
            {"label": f"Review Transfer: {prop['medicine_name']}", "to": f"/redistribution?proposalId={prop['proposal_id']}"},
        ],
        language_note=ctx.lang_note,
    )


def _handle_movements_query(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 6: Recent stock movements, additions, adjustments, and dispensing logs."""
    if not any(k in ctx.q_low for k in ("movement", "adjust", "recent", "history", "audit", "added", "dispens", "consumed")):
        return None
    movs = tool_get_movements_and_batches(
        ctx.session, facility_id=ctx.active_fac_id, medicine_id=ctx.active_med_id, limit=ctx.top_n or 10
    )
    if not movs["movements"]:
        return format_response_skeleton(
            heading="Stock Movement & Audit History",
            direct_answer="No custom stock movements or adjustments have been recorded in this session yet.",
            response_mode="concise",
            action_links=[{"label": "View Medicine Inventory", "to": "/inventory"}],
            language_note=ctx.lang_note,
        )
    m0 = movs["movements"][0]
    rows = [
        {
            "Medicine": m["medicine_name"],
            "Facility": m["facility_name"],
            "Type": m["movement_type"].replace("_", " "),
            "Delta": m["quantity_delta"],
            "Balance After": m["balance_after"],
            "Reason": m["reason"],
        }
        for m in movs["movements"][:8]
    ]
    return format_response_skeleton(
        heading="Recent Stock Movements & Adjustments",
        direct_answer=(
            f"{movs['count']} recorded movement(s). Latest: {m0['movement_type'].replace('_', ' ')} for "
            f"{m0['medicine_name']} at {m0['facility_name']} ({m0['quantity_delta']:+g}, balance {m0['balance_after']})."
        ),
        response_mode="table",
        table=rows,
        data_references=["stock_movements audit ledger"],
        action_links=[{"label": "View Medicine Inventory", "to": "/inventory"}],
        language_note=ctx.lang_note,
    )


def _handle_expiry_window_query(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 7: Near-expiry FEFO exposure and quarantined expired batch reporting."""
    if not any(k in ctx.q_low for k in ("expir", "wastage", "spoil", "fefo", "shelf", "quarantin")):
        return None
    w_days = 90 if "90" in ctx.q_low else (60 if "60" in ctx.q_low else (30 if "30" in ctx.q_low else 45))
    only_elig = "eligib" in ctx.q_low or "rescue" in ctx.q_low or "save" in ctx.q_low
    only_exp = "already expired" in ctx.q_low or "quarantin" in ctx.q_low
    exp = tool_get_expiry_risks(
        ctx.session,
        window_days=w_days,
        facility_id=ctx.active_fac_id,
        medicine_id=ctx.active_med_id,
        only_redistribution_eligible=only_elig,
        only_expired=only_exp,
        limit=ctx.top_n or 10,
    )
    batches = exp["batches"]
    if not batches:
        direct = f"No batches match that expiry filter within the {w_days}-day window."
        rows: list[dict[str, Any]] = []
        links = [{"label": "Review Expiring Batches", "to": "/expiry"}]
    else:
        b0 = batches[0]
        ctx.new_ctx["medicine_id"] = b0["medicine_id"]
        ctx.new_ctx["medicine_name"] = b0["medicine_name"]
        ctx.new_ctx["facility_id"] = b0["facility_id"]
        direct = (
            f"{exp['summary']['near_expiry_batches']} near-expiry batch(es) ({exp['summary']['expired_batches']} quarantined expired) "
            f"with {format_inr(exp['summary']['total_potential_wastage_value'])} estimated wastage in {w_days}d. "
            f"Priority: {b0['medicine_name']} at {b0['facility_name']} ({b0['expiry_date']}, wastage {format_inr(b0['potential_wastage_value_inr'])})."
        )
        rows = [
            {
                "Medicine": b["medicine_name"],
                "Facility": b["facility_name"],
                "Batch": b["batch_number"],
                "Expiry": f"{b['expiry_date']} ({b['days_until_expiry']}d)",
                "Unused": f"{b['estimated_unused_quantity']} {b['unit']}",
                "Wastage (INR)": format_inr(b["potential_wastage_value_inr"]),
            }
            for b in batches[:7]
        ]
        links = [
            {"label": f"Review Expiring Batch: {b0['batch_number']}", "to": f"/expiry?batchId={b0['batch_id']}&facilityId={b0['facility_id']}"},
            {"label": "Review Redistribution", "to": "/redistribution"},
        ]
    return format_response_skeleton(
        heading=f"Expiry Intelligence ({w_days}-Day FEFO Window)",
        direct_answer=direct,
        response_mode="table" if rows else "concise",
        cost_summary_inr=format_inr(exp["summary"]["total_potential_wastage_value"]),
        summary_metrics=[
            {"label": "FEFO Window", "value": f"{w_days} days"},
            {
                "label": "Batches At Risk",
                "value": f"{exp['summary']['near_expiry_batches']} near-expiry · {exp['summary']['expired_batches']} expired",
            },
            {"label": "Transfer-Eligible", "value": f"{int(exp['summary']['eligible_redistribution_units'])} units"},
            {"label": "Est. Wastage Risk", "value": format_inr(exp["summary"]["total_potential_wastage_value"]), "accent": True},
        ]
        if rows
        else [],
        table=rows,
        data_references=[f"FEFO window {w_days}d", f"{exp['summary']['eligible_redistribution_units']} redistribution-eligible units"],
        action_links=links,
        language_note=ctx.lang_note,
    )


def _handle_procurement_query(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 8: 30-day supplier purchase recommendations after redistribution offsets."""
    if not any(k in ctx.q_low for k in ("procur", "purchas", "buy", "order", "supplier", "lead time", "vs")):
        return None
    urg = "Immediate" if "immediate" in ctx.q_low else ("Urgent" if "urgent" in ctx.q_low else None)
    proc = tool_get_procurement_recommendations(
        ctx.session, facility_id=ctx.active_fac_id, medicine_id=ctx.active_med_id, urgency=urg, limit=ctx.top_n or 10
    )
    recs = proc["recommendations"]
    if not recs:
        direct = "Current usable inventory and validated redistributions cover projected 30-day demand without new purchase orders."
        rows: list[dict[str, Any]] = []
        links = [{"label": "Review Procurement", "to": "/procurement"}]
    else:
        r0 = recs[0]
        ctx.new_ctx["medicine_id"] = r0["medicine_id"]
        ctx.new_ctx["medicine_name"] = r0["medicine_name"]
        direct = (
            f"{proc['summary']['total_recommendations']} order(s) recommended ({proc['summary']['immediate_count']} immediate) "
            f"totaling {format_inr(proc['summary']['total_estimated_cost'])} after offsetting {int(proc['summary']['redistribution_savings_units'])} redistributed units. "
            f"Top priority: {int(r0['recommended_quantity'])} {r0['unit']} of {r0['medicine_name']} for {r0['facility_name']} ({format_inr(r0['estimated_cost_inr'])}, {r0['supplier_name']}, {r0['lead_time_days']}d lead)."
        )
        rows = [
            {
                "Medicine": r["medicine_name"],
                "Facility": r["facility_name"],
                "Qty": f"{int(r['recommended_quantity'])} {r['unit']}",
                "Offset": f"{int(r['redistribution_offset_qty'])}",
                "Est. Cost (INR)": format_inr(r["estimated_cost_inr"]),
                "Urgency": r["urgency"],
            }
            for r in recs[:6]
        ]
        links = [
            {"label": f"Review Procurement: {r0['medicine_name']}", "to": f"/procurement?facilityId={r0['facility_id']}&medicineId={r0['medicine_id']}"},
            {"label": "Review Smart Redistribution", "to": "/redistribution"},
        ]
    proc_metrics: list[dict[str, Any]] = []
    if rows:
        r0 = recs[0]
        proc_metrics = [
            {
                "label": "Orders Needed",
                "value": f"{proc['summary']['total_recommendations']} ({proc['summary']['immediate_count']} immediate)",
            },
            {"label": "Redistributed First", "value": f"{int(proc['summary']['redistribution_savings_units'])} units offset"},
            {"label": "Lead Order ETA", "value": f"{r0['medicine_name']} ({r0['lead_time_days']}d lead)"},
            {"label": "Est. Spend (INR)", "value": format_inr(proc["summary"]["total_estimated_cost"]), "accent": True},
        ]
    return format_response_skeleton(
        heading="Intelligent Procurement & Supplier Plan",
        direct_answer=direct,
        response_mode="table" if rows else "concise",
        cost_summary_inr=format_inr(proc["summary"]["total_estimated_cost"]),
        summary_metrics=proc_metrics,
        table=rows,
        data_references=[f"{int(proc['summary']['redistribution_savings_units'])} units saved via redistribution first"],
        action_links=links,
        language_note=ctx.lang_note,
    )


def _handle_default_stockout_or_scope_notice(ctx: DeterministicQueryContext) -> dict[str, Any]:
    """Case 12: Explicit domain scope guardrail or urgent stockout priority summary."""
    if not any(kw in ctx.q_low for kw in _DOMAIN_KEYWORDS):
        return format_response_skeleton(
            heading="Rule-Based Fallback Scope Notice",
            direct_answer=(
                "Rule-based intelligence can answer structured questions on PharmIQ facility inventory, stockout forecasts, "
                "FEFO near-expiry batches, redistribution proposals, 30-day procurement, and demand simulations, "
                "but cannot synthesize external or unsupported free-form queries."
            ),
            response_mode="guardrail",
            recommended_action="Rephrase with a specific medicine, facility, risk tier, or supply-chain workflow.",
            action_links=[
                {"label": "View Medicine Inventory", "to": "/inventory"},
                {"label": "View Stockout Predictions", "to": "/stockouts"},
            ],
            language_note=ctx.lang_note,
        )

    risk_filter = "Critical" if "critical" in ctx.q_low else ("High" if "high risk" in ctx.q_low else None)
    stk = tool_get_stockout_risks(
        ctx.session, horizon_days=ctx.horizon, facility_id=ctx.active_fac_id, risk_level=risk_filter, limit=ctx.top_n or 8
    )
    items = [i for i in stk["items"] if i["risk_level"] in ("Critical", "High", "Moderate")] or stk["items"]
    if not items:
        return format_response_skeleton(
            heading="Supply Network Stockout Outlook",
            direct_answer=f"No critical or high stockout risks are projected within {ctx.horizon} days.",
            response_mode="concise",
            action_links=[{"label": "View Stockout Predictions", "to": "/stockouts"}],
            language_note=ctx.lang_note,
        )

    top0 = items[0]
    ctx.new_ctx["medicine_id"] = top0["medicine_id"]
    ctx.new_ctx["medicine_name"] = top0["medicine_name"]
    ctx.new_ctx["facility_id"] = top0["facility_id"]
    props0 = tool_find_redistribution_opportunities(ctx.session, medicine_id=top0["medicine_id"], status="proposed", limit=1)
    p0 = props0["proposals"][0] if props0["proposals"] else None
    if p0:
        ctx.new_ctx["proposal_id"] = p0["proposal_id"]

    rows = [
        {
            "Medicine": f"{r['medicine_name']} ({r['strength']})",
            "Facility": r["facility_name"],
            "Usable": f"{r['usable_stock']} {r['unit']}",
            "Demand": f"{r['predicted_daily_demand']}/d",
            "Days Left": f"{r['days_until_stockout']}d" if r["days_until_stockout"] is not None else "N/A",
            "Risk": r["risk_level"],
        }
        for r in items[:6]
    ]
    links = [
        {"label": "View Stockout Prediction", "to": f"/stockouts?medicineId={top0['medicine_id']}&facilityId={top0['facility_id']}"},
        {"label": "View Medicine Inventory", "to": f"/inventory?medicineId={top0['medicine_id']}&facilityId={top0['facility_id']}"},
    ]
    if p0:
        links.insert(0, {"label": f"Review Transfer: {p0['medicine_name']}", "to": f"/redistribution?proposalId={p0['proposal_id']}"})

    return format_response_skeleton(
        heading=f"Most Critical Stockout Risks ({ctx.horizon}-Day Horizon)",
        direct_answer=(
            f"Most urgent SKU: {top0['medicine_name']} ({top0['strength']}) at {top0['facility_name']} with "
            f"{top0['usable_stock']} {top0['unit']} usable ({top0['days_until_stockout']}d remaining at "
            f"{top0['predicted_daily_demand']} {top0['unit']}/day). Network has {stk['critical_count']} critical and {stk['high_count']} high-risk SKUs."
        ),
        response_mode="analytical",
        risk_summary=f"{stk['critical_count']} Critical · {stk['high_count']} High",
        medicine_facility=f"{top0['medicine_name']} — {top0['facility_name']}",
        current_stock=f"{top0['usable_stock']} {top0['unit']}",
        predicted_daily_demand=f"{top0['predicted_daily_demand']} {top0['unit']}/day",
        estimated_stockout_time=f"{top0['days_until_stockout']} days",
        risk_reason=f"Demand of {top0['predicted_daily_demand']} {top0['unit']}/day depletes usable buffer in {top0['days_until_stockout']} days.",
        recommended_action=p0["rationale"] if p0 else top0["recommended_action"],
        expected_simulated_impact=f"Transfer saves {int(p0['expected_shortage_reduction'])} {top0['unit']} for {format_inr(p0['transport_cost_inr'])}."
        if p0
        else "Review redistribution & procurement.",
        table=rows,
        data_references=[f"Horizon {ctx.horizon}d", f"Total evaluated: {stk['total_evaluated']} SKUs"],
        action_links=links,
        language_note=ctx.lang_note,
    )


_INTENT_HANDLERS: tuple[Callable[[DeterministicQueryContext], dict[str, Any] | None], ...] = (
    _handle_ambiguous_medicine,
    _handle_open_transfer_link,
    handle_health_explanation,
    handle_chart_methodology,
    handle_unused_stock_methodology,
    handle_procurement_cost_methodology,
    handle_general_methodology,
    handle_scenario_whatif,
    handle_redistribution_eligibility_diagnosis,
    handle_expiry_shortage_crossmatch,
    handle_redistribution_query,
    _handle_movements_query,
    _handle_expiry_window_query,
    _handle_procurement_query,
    handle_facility_comparison_and_valuation,
    handle_inventory_filter_query,
    handle_medicine_analysis_and_aggregation,
)


def answer_open_ended_deterministic(
    session: dict[str, Any],
    question: str,
    facility_id: str | None,
    medicine_id: str | None,
    prev_ctx: dict[str, Any],
    lang: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Resolve open-ended queries via ordered deterministic intent handlers."""
    ctx = build_deterministic_context(session, question, facility_id, medicine_id, prev_ctx, lang)
    for handler in _INTENT_HANDLERS:
        resp = handler(ctx)
        if resp is not None:
            return resp, ctx.new_ctx
    return _handle_default_stockout_or_scope_notice(ctx), ctx.new_ctx
