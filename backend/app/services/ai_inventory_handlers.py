"""Facility comparison, INR valuation, inventory query, and medicine aggregation handlers."""

from __future__ import annotations

from typing import Any

from app.services.ai_response_builders import DeterministicQueryContext, format_response_skeleton
from app.services.ai_tools import (
    tool_compare_facilities,
    tool_explain_forecast,
    tool_find_redistribution_opportunities,
    tool_get_analytics_summary,
    tool_get_stockout_risks,
    tool_query_inventory,
)
from app.utils.formatters import format_inr

_COMPARISON_KEYWORDS: tuple[str, ...] = (
    "compare",
    "across facilit",
    "across all facilit",
    "across hospital",
    "across all hospital",
    "all facilities",
    "all hospitals",
    "which hospital",
    "which facility",
    "valuation",
    "worth",
    "category breakdown",
)

_NETWORK_AGG_KEYWORDS: tuple[str, ...] = (
    "across",
    "all facilit",
    "all hospital",
    "every hospital",
    "every facility",
    "how much",
    "total",
    "available",
    "compare",
    "breakdown",
    "reserved",
    "expired",
    "which facility",
    "which hospital",
    "lowest",
    "highest",
    "least stock",
    "most stock",
)


def _build_valuation_response(ctx: DeterministicQueryContext) -> dict[str, Any]:
    ana = tool_get_analytics_summary(ctx.session)
    rows = [{"Category": c["category"], "Valuation (INR)": format_inr(c["valuation_inr"])} for c in ana["valuation_by_category"]]
    return format_response_skeleton(
        heading="Network Inventory Valuation by Category (INR)",
        direct_answer=(
            f"Total usable inventory valuation across all facilities is {format_inr(ana['total_inventory_valuation_inr'])}. "
            f"Highest value category: {rows[0]['Category']} ({rows[0]['Valuation (INR)']})."
            if rows
            else "No inventory valuation data."
        ),
        response_mode="table",
        cost_summary_inr=format_inr(ana["total_inventory_valuation_inr"]),
        summary_metrics=[
            {"label": "Scope", "value": "All Monitored Facilities"},
            {"label": "Categories", "value": str(len(rows))},
            {"label": "Total Valuation", "value": format_inr(ana["total_inventory_valuation_inr"]), "accent": True},
        ]
        if rows
        else [],
        table=rows,
        data_references=["inventory + unit_cost INR"],
        action_links=[{"label": "Open Reports & Analytics", "to": "/analytics"}],
        language_note=ctx.lang_note,
    )


def _build_medicine_comparison_response(ctx: DeterministicQueryContext, cmp: dict[str, Any]) -> dict[str, Any]:
    rows = [
        {
            "Facility": f["facility_name"],
            "Usable": f"{f['usable_stock']} {cmp['unit']}",
            "Daily Demand": f"{f['daily_demand']}/d",
            "Days Left": f"{f['days_until_stockout']}d" if f["days_until_stockout"] is not None else "No demand",
            "Risk": f["risk_level"],
        }
        for f in cmp["facilities"]
    ]
    return format_response_skeleton(
        heading=f"Facility Comparison: {cmp['medicine_name']}",
        direct_answer=(
            f"Across {len(rows)} facilities for {cmp['medicine_name']}, highest usable stock is at {rows[0]['Facility']} "
            f"({rows[0]['Usable']}) and lowest is at {rows[-1]['Facility']} ({rows[-1]['Usable']}, {rows[-1]['Risk']} risk)."
        )
        if rows
        else "No facility comparison records found.",
        response_mode="table",
        table=rows,
        chart={
            "type": "bar",
            "title": f"{cmp['medicine_name']} Usable Stock by Facility ({cmp['unit']})",
            "unit": cmp["unit"],
            "data": [{"label": f["facility_code"], "value": f["usable_stock"]} for f in cmp["facilities"]],
        },
        action_links=[{"label": "Compare in Inventory", "to": f"/inventory?search={cmp['medicine_name']}"}],
        language_note=ctx.lang_note,
    )


def handle_facility_comparison_and_valuation(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 9: Category INR valuation, per-medicine facility spread, and hospital risk ranking."""
    is_stock_lookup = ctx.active_med_id and any(k in ctx.q_low for k in ("how much", "available", "total", "stock"))
    if is_stock_lookup or not any(k in ctx.q_low for k in _COMPARISON_KEYWORDS):
        return None
    if any(k in ctx.q_low for k in ("valuation", "worth", "category")):
        return _build_valuation_response(ctx)

    cmp = tool_compare_facilities(ctx.session, medicine_id=ctx.active_med_id)
    if cmp["comparison_mode"] == "by_medicine":
        return _build_medicine_comparison_response(ctx, cmp)

    fac_rows = cmp["facilities"]
    f0 = fac_rows[0] if fac_rows else None
    rows = [
        {
            "Facility": f["facility_name"],
            "Health %": f"{f['healthy_pct']}%",
            "Critical": f["critical_risks"],
            "High": f["high_risks"],
            "Valuation (INR)": format_inr(f["inventory_valuation_inr"]),
            "Expiry Risk (INR)": format_inr(f["expiry_wastage_risk_inr"]),
        }
        for f in fac_rows
    ]
    return format_response_skeleton(
        heading="Healthcare Facility Risk & Stock Comparison",
        direct_answer=(
            f"{f0['facility_name']} currently faces the highest risk load with {f0['critical_risks']} critical "
            f"and {f0['high_risks']} high-risk formulation(s) ({f0['healthy_pct']}% healthy)."
            if f0
            else "No facilities monitored."
        ),
        response_mode="comparison",
        table=rows,
        chart={
            "type": "bar",
            "title": "Facility Inventory Health (% Safe SKUs)",
            "unit": "%",
            "data": [{"label": f["facility_code"], "value": f["healthy_pct"]} for f in fac_rows],
        },
        action_links=[
            {"label": "View Medicine Inventory", "to": f"/inventory?facilityId={f0['facility_id']}"}
            if f0
            else {"label": "View Medicine Inventory", "to": "/inventory"},
            {"label": "View Stockout Predictions", "to": "/stockouts"},
        ],
        language_note=ctx.lang_note,
    )


def _is_inventory_filter_query(ctx: DeterministicQueryContext) -> bool:
    if any(k in ctx.q_low for k in ("run out", "critical", "why is", "risk")):
        return False
    return any(
        (
            ctx.cat is not None,
            ctx.storage is not None,
            ctx.max_val is not None,
            ctx.min_val is not None,
            any(
                k in ctx.q_low
                for k in ("how many", "list ", "which medicines", "below safety", "safety stock", "valuation", "reserved")
            ),
        )
    )


def handle_inventory_filter_query(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 10: Dynamic filtered inventory search (category, storage, status, thresholds)."""
    if not _is_inventory_filter_query(ctx):
        return None

    status_arg = "Surplus" if "surplus" in ctx.q_low else ("Low Stock" if "low stock" in ctx.q_low else None)
    qty_hint = any(k in ctx.q_low for k in ("unit", "stock", "less than", "below"))
    max_qty = ctx.max_val if (qty_hint and "day" not in ctx.q_low) else None
    inv_q = tool_query_inventory(
        ctx.session,
        facility_id=ctx.active_fac_id,
        medicine_id=ctx.active_med_id,
        category=ctx.cat,
        storage_requirement=ctx.storage,
        stock_status=status_arg,
        below_safety_stock=("below safety" in ctx.q_low or "safety stock" in ctx.q_low),
        max_quantity=max_qty,
        min_quantity=ctx.min_val,
        expiring_within_days=int(ctx.max_val) if ("expir" in ctx.q_low and ctx.max_val) else None,
        sort_by="usable_quantity",
        sort_dir="desc" if ("highest" in ctx.q_low or "most" in ctx.q_low) else "asc",
        limit=ctx.top_n or 12,
        agg="count" if "how many" in ctx.q_low else "list",
    )
    rows = [
        {
            "Medicine": f"{i['medicine_name']} ({i['strength']})",
            "Facility": f"{i['facility_code']}",
            "Usable": f"{i['usable_stock']} {i['unit']}",
            "Safety": f"{i['safety_stock']}",
            "Value (INR)": format_inr(i["valuation_inr"]),
            "Status": i["stock_status"],
        }
        for i in inv_q["items"][:8]
    ]
    unit_note = (
        f" Combined total across compatible units: {inv_q['total_usable_units']} {inv_q['common_unit']}."
        if inv_q["compatible_units"] and inv_q["total_usable_units"] is not None
        else " Measurement units vary across formulations, so totals are summarized in INR rather than mixed units."
    )
    filter_metrics: list[dict[str, Any]] = [
        {"label": "Matched SKUs", "value": str(inv_q["total_matches"])},
    ]
    if inv_q["compatible_units"] and inv_q["total_usable_units"] is not None:
        filter_metrics.append({"label": "Combined Usable", "value": f"{inv_q['total_usable_units']} {inv_q['common_unit']}"})
    filter_metrics.append({"label": "Total Valuation", "value": format_inr(inv_q["total_valuation_inr"]), "accent": True})
    return format_response_skeleton(
        heading="Dynamic Inventory Query Results",
        direct_answer=f"Found {inv_q['total_matches']} matching facility-medicine record(s) valued at {format_inr(inv_q['total_valuation_inr'])}.{unit_note}",
        response_mode="concise" if "how many" in ctx.q_low and inv_q["total_matches"] == 0 else "table",
        cost_summary_inr=format_inr(inv_q["total_valuation_inr"]),
        summary_metrics=filter_metrics if rows else [],
        table=rows,
        data_references=[f"Matched {inv_q['total_matches']} SKUs in live session inventory"],
        action_links=[{"label": "View Medicine Inventory", "to": "/inventory"}],
        language_note=ctx.lang_note,
    )


def _build_network_medicine_aggregate(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    inv_med = tool_query_inventory(
        ctx.session,
        medicine_id=ctx.active_med_id,
        facility_id=None,
        sort_by="usable_quantity",
        sort_dir="desc",
        limit=25,
        agg="list",
    )
    stk_med = tool_get_stockout_risks(ctx.session, horizon_days=ctx.horizon, medicine_id=ctx.active_med_id, limit=25)
    risk_by_fac = {r["facility_id"]: r for r in stk_med["items"]}
    med_items = inv_med["items"]
    if not (med_items and inv_med["compatible_units"]):
        return None

    med_label = f"{med_items[0]['medicine_name']} ({med_items[0]['strength']})"
    unit = inv_med["common_unit"] or med_items[0]["unit"]
    tot_usable = inv_med["total_usable_units"] or 0.0
    tot_reserved = inv_med["total_reserved_units"] or 0.0
    tot_expired = inv_med["total_expired_units"] or 0.0
    tot_on_hand = inv_med["total_on_hand_units"] or 0.0
    tot_val = format_inr(inv_med["total_valuation_inr"])
    ctx.new_ctx["medicine_id"] = ctx.active_med_id
    ctx.new_ctx["medicine_name"] = med_items[0]["medicine_name"]
    ctx.new_ctx["facility_id"] = None

    rows = [
        {
            "Facility": f"{it['facility_name']} ({it['facility_code']})",
            "Usable": f"{it['usable_stock']:g} {unit}",
            "Reserved": f"{it['reserved_stock']:g} {unit}",
            "Expired": f"{it['expired_stock']:g} {unit}",
            "On Hand": f"{it['on_hand_stock']:g} {unit}",
            "Risk": risk_by_fac.get(it["facility_id"], {}).get("risk_level", it["stock_status"]),
        }
        for it in med_items
    ]
    highest = rows[0]
    lowest = rows[-1]
    direct = (
        f"Across all {len(rows)} facilities, usable {med_label} totals {tot_usable:g} {unit} "
        f"(total on hand: {tot_on_hand:g} {unit}, reserved: {tot_reserved:g} {unit}, "
        f"expired excluded: {tot_expired:g} {unit}; valuation {tot_val}). "
        f"Highest usable stock is at {highest['Facility']} ({highest['Usable']}); "
        f"lowest is at {lowest['Facility']} ({lowest['Usable']}, {lowest['Risk']} risk)."
    )
    return format_response_skeleton(
        heading=f"{med_items[0]['medicine_name']} Availability Across All {len(rows)} Facilities",
        direct_answer=direct,
        response_mode="table",
        risk_summary=f"Usable: {tot_usable:g} {unit} · Valuation: {tot_val}",
        medicine_facility=f"{med_items[0]['medicine_name']} — All {len(rows)} Facilities",
        current_stock=f"{tot_usable:g} {unit} usable ({tot_on_hand:g} on hand)",
        predicted_daily_demand=f"{sum(r.get('predicted_daily_demand', 0) for r in stk_med['items']):.1f} {unit}/day (network)",
        estimated_stockout_time=(
            f"Min {min_days}d"
            if (min_days := min((r["days_until_stockout"] for r in stk_med["items"] if r.get("days_until_stockout") is not None), default=None)) is not None
            else "No depletion"
        ),
        recommended_action=f"Inspect facility breakdown or transfer surplus from {highest['Facility']} to {lowest['Facility']} in Smart Redistribution.",
        cost_summary_inr=tot_val,
        table=rows,
        chart={
            "type": "bar",
            "title": f"{med_items[0]['medicine_name']} Usable Stock by Facility ({unit})",
            "unit": unit,
            "data": [{"label": it["facility_code"], "value": it["usable_stock"]} for it in med_items],
        },
        data_references=[
            f"Aggregated {len(rows)} facility inventory records in active session",
            f"Usable + Reserved = {tot_on_hand:g} {unit}; Expired excluded = {tot_expired:g} {unit}",
        ],
        action_links=[
            {"label": f"Inspect All {med_items[0]['medicine_name']} Inventory", "to": f"/inventory?medicineId={ctx.active_med_id}"},
            {"label": "View Stockout Predictions", "to": f"/stockouts?medicineId={ctx.active_med_id}"},
            {"label": "Check Redistribution Options", "to": f"/redistribution?medicineId={ctx.active_med_id}"},
        ],
        language_note=ctx.lang_note,
    )


def _build_single_medicine_stockout_analysis(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    stk = tool_get_stockout_risks(
        ctx.session, horizon_days=ctx.horizon, facility_id=ctx.active_fac_id, medicine_id=ctx.active_med_id, limit=5
    )
    if not stk["items"]:
        return None
    top = stk["items"][0]
    ctx.new_ctx["medicine_id"] = top["medicine_id"]
    ctx.new_ctx["medicine_name"] = top["medicine_name"]
    ctx.new_ctx["facility_id"] = top["facility_id"]
    exp_f = tool_explain_forecast(
        ctx.session, medicine_id=top["medicine_id"], facility_id=top["facility_id"], horizon_days=ctx.horizon
    )
    props = tool_find_redistribution_opportunities(ctx.session, medicine_id=top["medicine_id"], status="proposed", limit=2)
    p0 = props["proposals"][0] if props["proposals"] else None
    if p0:
        ctx.new_ctx["proposal_id"] = p0["proposal_id"]

    if top["data_quality"] == "insufficient" and top["predicted_daily_demand"] == 0:
        direct = (
            f"{top['medicine_name']} at {top['facility_name']} currently has {top['usable_stock']} {top['unit']} usable stock. "
            f"Consumption history is currently insufficient ({top['data_quality']}) to estimate a depletion rate without fabricating history."
        )
    else:
        direct = (
            f"{top['medicine_name']} at {top['facility_name']} has {top['usable_stock']} {top['unit']} usable stock "
            f"against {top['predicted_daily_demand']} {top['unit']}/day predicted demand ({top['risk_level']} risk, "
            f"{top['days_until_stockout']}d left, {top['actionable_shortage_units']} {top['unit']} {ctx.horizon}d shortfall)."
        )
    rows = [
        {
            "Facility": r["facility_name"],
            "Usable": f"{r['usable_stock']} {r['unit']}",
            "Daily Est.": f"{r['predicted_daily_demand']}/d",
            "Days Left": f"{r['days_until_stockout']}d" if r["days_until_stockout"] is not None else "N/A",
            "Risk": r["risk_level"],
        }
        for r in stk["items"]
    ]
    links = [
        {"label": "View Stockout Prediction", "to": f"/stockouts?medicineId={top['medicine_id']}&facilityId={top['facility_id']}"},
        {"label": "View Medicine Inventory", "to": f"/inventory?medicineId={top['medicine_id']}&facilityId={top['facility_id']}"},
    ]
    if p0:
        links.insert(0, {"label": f"Review Transfer: {p0['medicine_name']}", "to": f"/redistribution?proposalId={p0['proposal_id']}"})

    return format_response_skeleton(
        heading=f"Supply Analysis: {top['medicine_name']} ({top['facility_code']})",
        direct_answer=direct,
        response_mode="analytical",
        risk_summary=f"{top['risk_level']} risk · Model: {top['model_used'].replace('_', ' ')}",
        medicine_facility=f"{top['medicine_name']} — {top['facility_name']}",
        current_stock=f"{top['usable_stock']} {top['unit']}",
        predicted_daily_demand=f"{top['predicted_daily_demand']} {top['unit']}/day",
        estimated_stockout_time=f"{top['days_until_stockout']}d" if top["days_until_stockout"] is not None else "Insufficient history",
        risk_reason=exp_f.get("methodology", {}).get("actual_calculation", top["recommended_action"]),
        recommended_action=p0["rationale"] if p0 else top["recommended_action"],
        redistribution_or_procurement_details=(
            f"Transfer {int(p0['quantity'])} {p0['unit']} from {p0['donor_facility_name']} for {format_inr(p0['transport_cost_inr'])}"
            if p0
            else "Check Procurement Planning if no partner surplus exists."
        ),
        expected_simulated_impact=f"Resolves up to {int(p0['expected_shortage_reduction'])} {top['unit']} shortfall."
        if p0
        else "Monitor consumption daily.",
        table=rows,
        chart={
            "type": "line",
            "title": f"{top['medicine_name']} Consumption & Forecast ({top['unit']}/day)",
            "unit": top["unit"],
            "data": exp_f.get("chart_series", []),
        }
        if exp_f.get("chart_series")
        else None,
        methodology=exp_f.get("methodology"),
        data_references=[f"Model: {top['model_used']}", f"Holdout MAE: {top['validation_mae']}"],
        action_links=links,
        language_note=ctx.lang_note,
    )


def handle_medicine_analysis_and_aggregation(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 11: Unmatched medicine guardrail, network aggregation, or highest-risk medicine status."""
    specific_unmatched = (
        not ctx.meds
        and not ctx.active_med_id
        and any(p in ctx.q_low for p in ("stock of ", "forecast for ", "status of ", "about "))
        and not any(
            g in ctx.q_low
            for g in ("hospital", "facility", "network", "all stock", "every medicine", "all medicine", "medicines", "critical")
        )
    )
    if specific_unmatched:
        return format_response_skeleton(
            heading="Medicine Not Found in Current Session",
            direct_answer="That medicine name was not found in your active session inventory. Check the exact spelling or add the formulation under Medicine Inventory.",
            response_mode="guardrail",
            recommended_action="Browse or add new formulations in Medicine Inventory.",
            action_links=[{"label": "View Medicine Inventory", "to": "/inventory"}],
            language_note=ctx.lang_note,
        )

    med_status_kw = ("why", "status", "how much", "available", "total", "stock", "forecast", "compare", "across", "reserved", "expired")
    if not (ctx.active_med_id and any(k in ctx.q_low for k in med_status_kw)):
        return None

    wants_network_aggregate = (
        ctx.active_fac_id is None
        and not ("why is" in ctx.q_low or "run out" in ctx.q_low)
        and any(k in ctx.q_low for k in _NETWORK_AGG_KEYWORDS)
    )
    if wants_network_aggregate:
        agg_resp = _build_network_medicine_aggregate(ctx)
        if agg_resp:
            return agg_resp

    return _build_single_medicine_stockout_analysis(ctx)
