"""Explainability, methodology breakdown, and scenario what-if deterministic handlers."""

from __future__ import annotations

import json
from typing import Any

from app.services.ai_response_builders import DeterministicQueryContext, format_response_skeleton
from app.services.ai_tools import (
    tool_analyze_scenario_or_whatif,
    tool_compare_facilities,
    tool_explain_forecast,
    tool_get_expiry_risks,
    tool_get_procurement_recommendations,
)
from app.utils.formatters import format_inr


def _pick_target_facility(ctx: DeterministicQueryContext, facs: list[dict[str, Any]]) -> dict[str, Any] | None:
    if ctx.active_fac_id:
        match = next((f for f in facs if f["facility_id"] == ctx.active_fac_id), None)
        if match:
            return match
    if ctx.max_val is not None and facs:
        return min(facs, key=lambda f: abs(f["healthy_pct"] - float(ctx.max_val)))
    if ctx.min_val is not None and facs:
        return min(facs, key=lambda f: abs(f["healthy_pct"] - float(ctx.min_val)))
    return facs[0] if facs else None


def handle_health_explanation(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 2a: Facility inventory health percentage and risk-tier formula breakdown."""
    if not ("inventory health" in ctx.q_low or ("health" in ctx.q_low and ("%" in ctx.q_low or "why" in ctx.q_low))):
        return None
    cmp = tool_compare_facilities(ctx.session)
    target_fac = _pick_target_facility(ctx, cmp["facilities"])
    if not target_fac:
        return None

    ctx.new_ctx["facility_id"] = target_fac["facility_id"]
    rm_rows = [
        {
            "Medicine": f"{r['medicine_name']} ({r['strength']})",
            "Stockout Risk": r["stockout_risk"],
            "Days Left": f"{r['days_until_stockout']}d" if r["days_until_stockout"] is not None else "No demand",
            "Usable": f"{r['usable_stock']} {r['unit']}",
            "Expiry Risk": r["expiry_risk"],
        }
        for r in target_fac["risk_medicines"]
    ]
    return format_response_skeleton(
        heading=f"Facility Health Breakdown: {target_fac['facility_name']}",
        direct_answer=(
            f"{target_fac['facility_name']} ({target_fac['facility_code']}) shows {target_fac['healthy_pct']}% Stockout Health "
            f"({target_fac['stockout_safe_count']}/{target_fac['skus_monitored']} Low/Moderate stockout-risk SKUs; "
            f"{target_fac['critical_risks']} Critical, {target_fac['high_risks']} High). Separately, its 60-day Expiry Health is "
            f"{target_fac['expiry_health_pct']}% ({target_fac['near_expiry_batches']} near-expiry, {target_fac['expired_batches']} expired batches; "
            f"{format_inr(target_fac['expiry_wastage_risk_inr'])} exposure), giving {target_fac['overall_safety_pct']}% composite safety."
        ),
        response_mode="analytical",
        risk_summary=f"Stockout {target_fac['healthy_pct']}% · Expiry {target_fac['expiry_health_pct']}% · Overall {target_fac['overall_safety_pct']}%",
        methodology={
            "formula": "Stockout Health % = (Low + Moderate Stockout Risk SKUs) ÷ Total Facility SKUs × 100",
            "actual_inputs": f"{target_fac['stockout_safe_count']} ÷ {target_fac['skus_monitored']} = {target_fac['healthy_pct']}%",
            "thresholds": "Overall Safety % counts only SKUs with both Low/Moderate stockout risk AND Valid/Monitor expiry status.",
            "limitations": "Measures monitored formulary SKUs in the active session; stockouts and expiry exposure are intentionally tracked separately.",
        },
        table=rm_rows,
        data_references=[
            f"Stockout Safe: {target_fac['stockout_safe_count']}/{target_fac['skus_monitored']}",
            f"Expiry Wastage Risk: {format_inr(target_fac['expiry_wastage_risk_inr'])}",
        ],
        action_links=[
            {"label": "Inspect Facility Inventory", "to": f"/inventory?facilityId={target_fac['facility_id']}"},
            {"label": "View Stockout Predictions", "to": f"/stockouts?facilityId={target_fac['facility_id']}"},
            {"label": "Open Reports & Analytics", "to": "/analytics"},
        ],
        language_note=ctx.lang_note,
    )


def handle_chart_methodology(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 2b: Analytics and chart generation methodology."""
    if not (
        any(k in ctx.q_low for k in ("graph", "chart", "visual", "plot"))
        and any(k in ctx.q_low for k in ("how", "generat", "calculat", "explain", "source"))
    ):
        return None
    from app.services.analytics_service import compute_analytics_report

    rep = compute_analytics_report(ctx.session)
    ce = rep["chart_explanations"]
    rd_rows = [
        {
            "Risk Tier": r["name"],
            "SKU Count": r["count"],
            "Share": f"{r['percentage']}%",
            "Classification Rule": r["threshold_rule"],
        }
        for r in rep["risk_distribution"]
    ]
    return format_response_skeleton(
        heading="Analytics & Chart Generation Methodology",
        direct_answer=(
            f"PharmIQ charts compute directly from live session DB batches, movements, and forecasts ({rep['total_skus']} monitored facility-medicine SKUs). "
            "Stockout Risk Distribution uses exact days-until-stockout and safety thresholds; Facility Health separates Stockout Health from FEFO Expiry Health; "
            "and Demand Outlook uses Ridge Regression (alpha=2.0) vs. 14-day Moving Average on 120-day consumption history."
        ),
        response_mode="analytical",
        methodology={
            "formula": f"Risk Chart: {ce['risk_distribution']['methodology']} | Facility Health: {ce['facility_inventory_health']['methodology']}",
            "actual_inputs": f"Total evaluated SKUs: {rep['total_skus']} | Demand Outlook: {ce['consumption_trends']['forecast_period']}",
            "thresholds": "Critical <= 4.0d or shortage <= 7.0d | High <= 7.0d or < safety | Moderate <= 14.0d or < reorder | Low > 14.0d.",
            "limitations": "Aggregate 'All Medicines' demand plots normalize across heterogeneous units; filter to one medicine for exact physical units.",
        },
        table=rd_rows,
        data_references=["analytics_service.py", "forecasting/engine.py", "expiry_service.py"],
        action_links=[
            {"label": "Open Reports & Analytics", "to": "/analytics"},
            {"label": "View Stockout Predictions", "to": "/stockouts"},
        ],
        language_note=ctx.lang_note,
    )


def handle_unused_stock_methodology(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 2c: Predicted unused stock FEFO calculation formula."""
    if not ("unused stock" in ctx.q_low or ("unused" in ctx.q_low and "calculat" in ctx.q_low)):
        return None
    exp_ex = tool_get_expiry_risks(
        ctx.session, window_days=60, medicine_id=ctx.active_med_id, facility_id=ctx.active_fac_id, limit=5
    )
    b0 = next((b for b in exp_ex["batches"] if not b["is_expired"] and b["estimated_unused_quantity"] > 0), None)
    ex_line = (
        f" Example ({b0['batch_number']}, {b0['medicine_name']}): {b0['remaining_quantity']} {b0['unit']} available, "
        f"{b0['expected_consumption_before_expiry']} consumed locally before expiry in {b0['days_until_expiry']}d → "
        f"{b0['estimated_unused_quantity']} {b0['unit']} predicted unused ({format_inr(b0['potential_wastage_value_inr'])}). "
        f"Physical redistribution rounds down via floor() to {int(b0['eligible_redistribution_qty'])} whole {b0['unit']}."
        if b0
        else ""
    )
    return format_response_skeleton(
        heading="Predicted Unused Stock Calculation (FEFO)",
        direct_answer=(
            "Predicted unused stock applies First Expiry, First Out (FEFO): batches are ordered by earliest expiry_date so earlier batches "
            "consume local predicted daily demand first. Remaining effective days after earlier batches times predicted_daily_demand gives "
            "expected local consumption; any remainder is statistical unused stock (decimals allowed) multiplied by unit cost in INR, while "
            "transferable quantities use floor() integers." + ex_line
        ),
        response_mode="analytical",
        methodology={
            "formula": "effective_days = max(0, days_until_expiry - consumed_cursor_days); expected_consumed = min(available_qty, daily_demand × effective_days); unused = max(0, available_qty - expected_consumed)",
            "actual_inputs": f"Batch {b0['batch_number']} ({b0['expiry_date']})" if b0 else "Live FEFO batch ledger",
            "thresholds": "Statistical unused estimate retains 2 decimals; physical redistribution floors to whole packages (>= 1) & >= 3d shelf life.",
            "limitations": "Uses trailing/Ridge demand projection assuming stable local dispensing rate.",
        },
        data_references=["expiry_service.py", "redistribution_service.py"],
        action_links=[{"label": "Open Expiry Intelligence", "to": "/expiry"}],
        language_note=ctx.lang_note,
    )


def handle_procurement_cost_methodology(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 2d: Procurement cost calculation in INR."""
    if not ("procurement cost" in ctx.q_low and ("calculat" in ctx.q_low or "formula" in ctx.q_low or "how" in ctx.q_low)):
        return None
    proc_ex = tool_get_procurement_recommendations(
        ctx.session, medicine_id=ctx.active_med_id, facility_id=ctx.active_fac_id, limit=3
    )
    r0 = proc_ex["recommendations"][0] if proc_ex["recommendations"] else None
    ex_line = (
        f" Example ({r0['medicine_name']} at {r0['facility_name']}): {int(r0['recommended_quantity'])} {r0['unit']} after "
        f"{int(r0['redistribution_offset_qty'])} {r0['unit']} redistribution offset = {format_inr(r0['estimated_cost_inr'])}."
        if r0
        else ""
    )
    return format_response_skeleton(
        heading="Procurement Cost Calculation Methodology (INR)",
        direct_answer=(
            "Procurement first subtracts current usable stock, active confirmed/delayed POs, and feasible inter-facility redistribution transfers "
            "from the 30-day target coverage (30 × predicted_daily_demand + safety_stock). Positive net gaps above max(5, 3 × daily_demand) round "
            "to 5-unit lot multiples and multiply by unit_cost in INR." + ex_line
        ),
        response_mode="analytical",
        cost_summary_inr=format_inr(proc_ex["summary"]["total_estimated_cost"]),
        summary_metrics=[
            {"label": "Active Plan", "value": f"{proc_ex['summary']['total_recommendations']} recommended order(s)"},
            {"label": "Redistribution Offset", "value": f"{int(proc_ex['summary']['redistribution_savings_units'])} units saved first"},
            {"label": "Total Est. Spend", "value": format_inr(proc_ex["summary"]["total_estimated_cost"]), "accent": True},
        ],
        methodology={
            "formula": "net_gap = (daily_demand × 30 + safety_stock) - usable_stock - active_POs - redistribution_offset; rec_qty = ceil(net_gap / 5) × 5; cost_inr = rec_qty × unit_cost",
            "actual_inputs": f"{proc_ex['summary']['total_recommendations']} orders · {int(proc_ex['summary']['redistribution_savings_units'])} units offset first",
            "thresholds": "Minimum order gate: net_gap > max(5, 3 × predicted_daily_demand); overlapping transfer proposals are capped against 30d gross gap.",
            "limitations": "Unit costs use active medicine master INR pricing; lead-time delays affect urgency date rather than unit price.",
        },
        data_references=["procurement_service.py"],
        action_links=[{"label": "Open Procurement Planning", "to": "/procurement"}],
        language_note=ctx.lang_note,
    )


def handle_general_methodology(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 2e: Simulation methodology or medicine-level Ridge/MAE forecast explanation."""
    if not any(k in ctx.q_low for k in ("formula", "calculat", "methodology", "ridge", "mae", "threshold", "how are these simulation")):
        return None
    if "simulation" in ctx.q_low:
        scen = tool_analyze_scenario_or_whatif(ctx.session, facility_id=ctx.active_fac_id)
        return format_response_skeleton(
            heading="Scenario Simulation Calculation Methodology",
            direct_answer=(
                "Simulations apply your configured demand multiplier, supplier lead-time delay, inventory reduction percentage, and blocked transport lanes against your session's baseline inventory before re-running Ridge forecasting, FEFO expiry, redistribution validation, and net procurement."
            ),
            response_mode="analytical",
            methodology={
                "formula": "adjusted_daily_demand = baseline_demand × demand_multiplier; adjusted_usable = baseline_usable × (1 - reduction_pct/100)",
                "actual_inputs": json.dumps(scen.get("parameters") or {"status": "baseline"}, default=str),
                "thresholds": "Critical <= 3.0d | High <= 7.0d | Moderate <= 14.0d | Blocked lanes fail Transfer Rule 4",
                "limitations": "Isolated simulated environment; no physical orders or deliveries are modified.",
            },
            data_references=["scenario_events", "forecasting/engine.py", "procurement_service.py"],
            action_links=[{"label": "Open Scenario Simulator", "to": "/simulator"}],
            language_note=ctx.lang_note,
        )

    exp_f = tool_explain_forecast(
        ctx.session, medicine_id=ctx.active_med_id, facility_id=ctx.active_fac_id, horizon_days=ctx.horizon
    )
    if not exp_f.get("found"):
        return None
    m_info = exp_f["methodology"]
    return format_response_skeleton(
        heading=f"Forecast Explanation: {exp_f['medicine_name']} ({exp_f['facility_code']})",
        direct_answer=(
            f"{exp_f['medicine_name']} at {exp_f['facility_name']} uses {exp_f['model_used'].replace('_', ' ')} "
            f"(Holdout MAE: {exp_f['validation_mae']}). Calculation: {m_info['actual_calculation']}."
        ),
        response_mode="analytical",
        risk_summary=f"{exp_f['risk_level']} risk · {exp_f['days_until_stockout']}d left",
        medicine_facility=f"{exp_f['medicine_name']} — {exp_f['facility_name']}",
        current_stock=f"{exp_f['usable_stock']} {exp_f['unit']}",
        predicted_daily_demand=f"{exp_f['predicted_daily_demand']} {exp_f['unit']}/day",
        estimated_stockout_time=f"{exp_f['days_until_stockout']} days",
        methodology=m_info,
        chart={
            "type": "line",
            "title": f"Consumption & Forecast ({exp_f['unit']}/day)",
            "unit": exp_f["unit"],
            "data": exp_f["chart_series"],
        },
        data_references=[
            f"Holdout MAE {exp_f['validation_mae']}",
            f"Horizon {ctx.horizon}d",
            f"Quality: {exp_f['data_quality']}",
        ],
        action_links=[
            {"label": "View Stockout Prediction", "to": f"/stockouts?medicineId={exp_f['medicine_id']}&facilityId={exp_f['facility_id']}"},
        ],
        language_note=ctx.lang_note,
    )


def handle_scenario_whatif(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 3: Active simulation comparison and read-only hypothetical what-if demand scaling."""
    scenario_triggers = (
        "double",
        "2x",
        "surge",
        "what if",
        "scenario",
        "active simulation",
        "what changed",
        "change after",
        "after simulation",
        "why did procurement cost",
        "critical medicines change",
    )
    if not any(k in ctx.q_low for k in scenario_triggers):
        return None
    mult = 2.0 if ("double" in ctx.q_low or "2x" in ctx.q_low) else (1.5 if "50%" in ctx.q_low else None)
    scen = tool_analyze_scenario_or_whatif(ctx.session, demand_multiplier=mult, facility_id=ctx.active_fac_id)
    if scen["mode"] == "baseline_only":
        return format_response_skeleton(
            heading="Scenario Simulation Status",
            direct_answer=scen["message"],
            response_mode="concise",
            recommended_action="Open Scenario Simulator to test demand surges, supplier delays, or route disruptions, or ask 'What happens if medicine demand doubles?'.",
            data_references=["scenario_events (none active)"],
            action_links=[{"label": "Open Scenario Simulator", "to": "/simulator"}],
            language_note=ctx.lang_note,
        )

    b_s, s_s = scen["baseline"], scen["simulated"]
    label_prefix = "Hypothetical What-If (Session Unchanged)" if scen["mode"] == "hypothetical_readonly" else "Active Scenario Impact"
    delta_crit = s_s["critical_risks"] - b_s["critical_risks"]
    delta_cost = s_s["procurement_cost_inr"] - b_s["procurement_cost_inr"]
    comp_rows = [
        {"Metric": "Critical Stockout Risks", "Baseline": b_s["critical_risks"], "Simulated": s_s["critical_risks"]},
        {"Metric": "High Stockout Risks", "Baseline": b_s["high_risks"], "Simulated": s_s["high_risks"]},
        {"Metric": "Projected Shortage (Units)", "Baseline": int(b_s["total_shortage_units"]), "Simulated": int(s_s["total_shortage_units"])},
        {"Metric": "Procurement Orders", "Baseline": b_s["procurement_orders"], "Simulated": s_s["procurement_orders"]},
        {"Metric": "Procurement Cost (INR)", "Baseline": format_inr(b_s["procurement_cost_inr"]), "Simulated": format_inr(s_s["procurement_cost_inr"])},
        {"Metric": "Potential Expiry Wastage (INR)", "Baseline": format_inr(b_s["potential_wastage_inr"]), "Simulated": format_inr(s_s["potential_wastage_inr"])},
    ]
    wastage_note = (
        "Potential expiry wastage decreases when higher simulated demand consumes near-expiry batches faster locally."
        if s_s["potential_wastage_inr"] < b_s["potential_wastage_inr"]
        else "Procurement costs increase proportionally with higher net 30-day shortage gaps after redistribution."
    )
    return format_response_skeleton(
        heading=f"{label_prefix}: Supply Network Comparison",
        direct_answer=(
            f"Critical risks move from {b_s['critical_risks']} to {s_s['critical_risks']} ({delta_crit:+d}), "
            f"and estimated 30-day procurement changes from {format_inr(b_s['procurement_cost_inr'])} to "
            f"{format_inr(s_s['procurement_cost_inr'])} ({format_inr(abs(delta_cost))} {'increase' if delta_cost >= 0 else 'reduction'}). {wastage_note}"
        ),
        response_mode="comparison",
        cost_summary_inr=format_inr(s_s["procurement_cost_inr"]),
        summary_metrics=[
            {"label": "Critical Risks", "value": f"{b_s['critical_risks']} → {s_s['critical_risks']}"},
            {"label": "Net Shortage", "value": f"{int(b_s['total_shortage_units'])} → {int(s_s['total_shortage_units'])} units"},
            {"label": "Expiry Risk", "value": format_inr(s_s["potential_wastage_inr"])},
            {"label": "Est. Procurement", "value": format_inr(s_s["procurement_cost_inr"]), "accent": True},
        ],
        expected_simulated_impact=f"Net shortage shifts from {int(b_s['total_shortage_units'])} to {int(s_s['total_shortage_units'])} units.",
        table=comp_rows,
        data_references=[f"Mode: {scen['mode']}", "Baseline vs. Simulated engines"],
        action_links=[
            {"label": "Open Scenario Simulator", "to": "/simulator"},
            {"label": "View Stockout Predictions", "to": "/stockouts"},
        ],
        language_note=ctx.lang_note,
    )
