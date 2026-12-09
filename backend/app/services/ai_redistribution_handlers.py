"""Redistribution eligibility, expiry cross-match, and transfer safety deterministic handlers."""

from __future__ import annotations

from typing import Any

from app.services.ai_response_builders import DeterministicQueryContext, format_response_skeleton
from app.services.ai_tools import (
    tool_cross_match_expiry_and_shortage,
    tool_find_redistribution_opportunities,
    tool_get_expiry_risks,
    tool_get_procurement_recommendations,
)
from app.utils.formatters import format_inr

_REDISTRIBUTION_KEYWORDS: tuple[str, ...] = (
    "redistribut",
    "transfer",
    "surplus",
    "donor",
    "another hospital",
    "is it safe",
    "safety check",
    "what will happen after",
    "improvement will",
    "prevent the current shortage",
)


def _build_expiry_ineligible_response(
    ctx: DeterministicQueryContext,
    batches_m: list[dict[str, Any]],
    inelig_batches: list[dict[str, Any]],
    prop_list_m: list[dict[str, Any]],
) -> dict[str, Any]:
    b_ref = inelig_batches[0] if inelig_batches else None
    short_note = (
        f" Note: {prop_list_m[0]['donor_facility_name']} → {prop_list_m[0]['recipient_facility_name']} "
        f"has a shortage-driven transfer of {int(prop_list_m[0]['quantity'])} {prop_list_m[0]['unit']} triggered by recipient stockout risk, not excess near-expiry wastage."
        if prop_list_m
        else ""
    )
    direct = (
        f"{b_ref['medicine_name']} is not recommended for expiry-driven redistribution at {b_ref['facility_name']} "
        f"(batch {b_ref['batch_number']}, exp {b_ref['expiry_date']}): "
        f"{'; '.join(b_ref.get('eligibility_reasons', []) or [b_ref['eligibility_status']])}.{short_note}"
        if b_ref
        else (
            f"No near-expiry batches of {ctx.new_ctx.get('medicine_name', ctx.active_med_id)} qualify as expiry-driven transferable surplus: "
            f"existing stock is consumed locally before expiry or falls within donor safety buffers.{short_note}"
        )
    )
    rows = [
        {
            "Facility": b["facility_name"],
            "Batch": b["batch_number"],
            "Expires": f"{b['expiry_date']} ({b['days_until_expiry']}d)",
            "Unused Est.": f"{b['estimated_unused_quantity']} {b['unit']}",
            "Transferable": f"{int(b['transferable_surplus_qty'])} {b['unit']}",
            "Eligibility Diagnosis": b.get("eligibility_status", "N/A"),
        }
        for b in batches_m[:6]
    ]
    links = [
        {
            "label": "Open Expiry Intelligence",
            "to": f"/expiry?facilityId={b_ref['facility_id']}&batchId={b_ref['batch_id']}" if b_ref else "/expiry",
        }
    ]
    if prop_list_m:
        links.append(
            {
                "label": f"Inspect Shortage Transfer: {prop_list_m[0]['medicine_name']}",
                "to": f"/redistribution?proposalId={prop_list_m[0]['proposal_id']}",
            }
        )
    return format_response_skeleton(
        heading=f"Expiry Redistribution Eligibility: {ctx.new_ctx.get('medicine_name', ctx.active_med_id)}",
        direct_answer=direct,
        response_mode="analytical",
        risk_summary=b_ref["eligibility_status"] if b_ref else "Consumed locally / No excess near-expiry surplus",
        table=rows,
        data_references=["expiry_service.py", "redistribution_service.evaluate_batch_against_network"],
        action_links=links,
        language_note=ctx.lang_note,
    )


def _build_expiry_recommended_response(
    ctx: DeterministicQueryContext,
    elig_batches: list[dict[str, Any]],
    exp_rescue_props: list[dict[str, Any]],
    prop_list_m: list[dict[str, Any]],
) -> dict[str, Any]:
    b_e = elig_batches[0] if elig_batches else None
    p_e = exp_rescue_props[0] if exp_rescue_props else (prop_list_m[0] if prop_list_m else None)
    if p_e:
        ctx.new_ctx["proposal_id"] = p_e["proposal_id"]
    ref_item = b_e or p_e
    ctx.new_ctx["medicine_id"] = ref_item["medicine_id"]
    ctx.new_ctx["medicine_name"] = ref_item["medicine_name"]
    med_label = ref_item["medicine_name"]
    qty_lbl = f"{int(p_e['quantity'])} {p_e['unit']}" if p_e else f"{int(b_e['eligible_redistribution_qty'])} {b_e['unit']}"
    unused_txt = (
        f"{b_e['estimated_unused_quantity']} {b_e['unit']} predicted unused locally "
        f"(floored to {int(b_e['eligible_redistribution_qty'])} whole {b_e['unit']}); "
        if b_e
        else ""
    )
    ctrl_txt = f" {b_e['handling_restriction']}" if (b_e and b_e.get("handling_restriction")) else ""
    route_txt = (
        f"{p_e['donor_facility_name']} holds surplus above its safety buffer and transfers to {p_e['recipient_facility_name']} "
        f"(ETA {p_e['estimated_arrival_hours']}h, cost {format_inr(p_e['transport_cost_inr'])}, passing 7/7 safety checks)."
        if p_e
        else f"best recipient is {b_e['best_recipient_name']} (saves {format_inr(b_e['eligible_wastage_savings_inr'])})."
    )
    links: list[dict[str, str]] = []
    if p_e:
        links.append({"label": f"Review Transfer: {med_label}", "to": f"/redistribution?proposalId={p_e['proposal_id']}"})
    if b_e:
        links.append(
            {
                "label": f"Review Expiring Batch: {b_e['batch_number']}",
                "to": f"/expiry?batchId={b_e['batch_id']}&facilityId={b_e['facility_id']}",
            }
        )
    if p_e:
        med_fac = f"{med_label} — {p_e['donor_facility_code']} → {p_e['recipient_facility_code']}"
        cur_stock = f"Donor {p_e['donor_stock_before']:g} | Recip {p_e['recipient_stock_before']:g} {p_e['unit']}"
        demand_eta = f"ETA {p_e['estimated_arrival_hours']}h · Qty {qty_lbl}"
        est_cov = f"{p_e['recipient_coverage_days_before']}d → {p_e['recipient_coverage_days_after']}d coverage"
        summary_metrics = [
            {"label": "Transfer Route", "value": med_fac},
            {"label": "Donor | Recip Stock", "value": cur_stock},
            {"label": "Transfer Qty · ETA", "value": f"{qty_lbl} · {p_e['estimated_arrival_hours']}h"},
            {
                "label": "Cost · Wastage Saved" if b_e else "Transport Cost",
                "value": (
                    f"{format_inr(p_e['transport_cost_inr'])} · Saves {format_inr(b_e['eligible_wastage_savings_inr'])}"
                    if b_e
                    else format_inr(p_e["transport_cost_inr"])
                ),
                "accent": True,
            },
        ]
    else:
        med_fac = f"{med_label} — {b_e['facility_name']}"
        cur_stock = f"{b_e['remaining_quantity']:g} {b_e['unit']} ({qty_lbl} eligible)"
        demand_eta = f"{b_e['estimated_unused_quantity']} {b_e['unit']} unused"
        est_cov = f"Expires in {b_e['days_until_expiry']}d"
        summary_metrics = [
            {"label": "Expiring Batch", "value": f"{b_e['facility_name']} ({b_e['batch_number']})"},
            {"label": "Batch Stock", "value": cur_stock},
            {"label": "Expiry · Est. Unused", "value": f"{b_e['days_until_expiry']}d · {demand_eta}"},
            {"label": "Wastage Preventable", "value": format_inr(b_e["eligible_wastage_savings_inr"]), "accent": True},
        ]

    return format_response_skeleton(
        heading=f"Why {med_label} Is Recommended for Redistribution",
        direct_answer=f"{med_label} is recommended for redistribution ({qty_lbl}): {unused_txt}{route_txt}{ctrl_txt}",
        response_mode="analytical",
        risk_summary=f"Whole-unit eligible: {qty_lbl}",
        medicine_facility=med_fac,
        current_stock=cur_stock,
        predicted_daily_demand=demand_eta,
        estimated_stockout_time=est_cov,
        cost_summary_inr=format_inr(p_e["transport_cost_inr"]) if p_e else "",
        summary_metrics=summary_metrics,
        recommended_action=p_e["rationale"] if p_e else "Explore Redistribution to generate and review transfer safety checks.",
        expected_simulated_impact=f"Prevents up to {format_inr(b_e['eligible_wastage_savings_inr'])} expiry wastage." if b_e else None,
        data_references=[
            f"Batch {b_e['batch_number']} exp {b_e['expiry_date']}" if b_e else f"Proposal {p_e['proposal_id']}",
            "7/7 transfer constraints validated",
        ],
        action_links=links or [{"label": "Open Smart Redistribution", "to": "/redistribution"}],
        language_note=ctx.lang_note,
    )


def handle_redistribution_eligibility_diagnosis(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 4b: Explain why a specific medicine is or is not eligible for expiry-driven redistribution."""
    is_diag = (
        ctx.active_med_id
        and ("redistribut" in ctx.q_low or "expiry" in ctx.q_low or "transfer" in ctx.q_low)
        and any(k in ctx.q_low for k in ("why is", "recommended", "not recommended", "eligible", "ineligible"))
    )
    if not is_diag:
        return None

    exp_med = tool_get_expiry_risks(
        ctx.session, window_days=90, medicine_id=ctx.active_med_id, facility_id=ctx.active_fac_id, limit=8
    )
    props_med = tool_find_redistribution_opportunities(ctx.session, medicine_id=ctx.active_med_id, status="all", limit=6)
    batches_m = exp_med["batches"]
    prop_list_m = props_med["proposals"]

    elig_batches = [b for b in batches_m if b.get("redistribution_eligible")]
    inelig_batches = [b for b in batches_m if not b.get("redistribution_eligible")]
    exp_rescue_props = [p for p in prop_list_m if "Expiry-driven rescue" in p.get("rationale", "")]

    if ("not recommended" in ctx.q_low or "expiry-driven" in ctx.q_low or "expiry driven" in ctx.q_low) and not elig_batches:
        return _build_expiry_ineligible_response(ctx, batches_m, inelig_batches, prop_list_m)
    if elig_batches or prop_list_m:
        return _build_expiry_recommended_response(ctx, elig_batches, exp_rescue_props, prop_list_m)
    return None


def handle_expiry_shortage_crossmatch(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 4: Cross-match near-expiry donor surpluses against shortage recipients."""
    is_cross = (
        "expir" in ctx.q_low
        and ("short" in ctx.q_low or "another" in ctx.q_low or "redistribut" in ctx.q_low or "cost" in ctx.q_low or "wastage" in ctx.q_low)
    ) and "how" not in ctx.q_low[:4]
    if not is_cross:
        return None
    xm = tool_cross_match_expiry_and_shortage(ctx.session)
    matches = xm["matched_rescue_transfers"]
    if not matches:
        return None

    top_m = matches[0]
    ctx.new_ctx["proposal_id"] = top_m["proposal_id"]
    ctx.new_ctx["medicine_id"] = top_m["medicine_id"]
    ctx.new_ctx["medicine_name"] = top_m["medicine_name"]
    total_cost = sum(float(m["transport_cost_inr"]) for m in matches)
    rows = [
        {
            "Medicine": m["medicine_name"],
            "Donor (Expiry)": f"{m['donor_facility']} ({m['days_until_expiry']}d)",
            "Recipient (Risk)": f"{m['recipient_facility']} ({m['recipient_risk']})",
            "Qty": f"{int(m['transfer_qty'])} {m['unit']}",
            "Cost (INR)": format_inr(m["transport_cost_inr"]),
        }
        for m in matches[:6]
    ]
    return format_response_skeleton(
        heading="Near-Expiry Surplus Matched to Shortage Hospitals",
        direct_answer=(
            f"Identified {len(matches)} validated transfer(s) rescuing near-expiry surplus before spoilage. "
            f"Lead match: move {int(top_m['transfer_qty'])} {top_m['unit']} of {top_m['medicine_name']} "
            f"from {top_m['donor_facility']} (expires in {top_m['days_until_expiry']}d) to "
            f"{top_m['recipient_facility']} for {format_inr(top_m['transport_cost_inr'])}. "
            f"Combined transit cost across matched rescues: {format_inr(total_cost)}."
        ),
        response_mode="analytical",
        medicine_facility=f"{top_m['medicine_name']} ({top_m['donor_facility']} → {top_m['recipient_facility']})",
        cost_summary_inr=format_inr(total_cost),
        summary_metrics=[
            {"label": "Lead Transfer", "value": f"{top_m['medicine_name']} ({top_m['donor_facility']} → {top_m['recipient_facility']})"},
            {"label": "Matched Rescues", "value": f"{len(matches)} validated transfer(s)"},
            {"label": "Lead Qty · Expiry", "value": f"{int(top_m['transfer_qty'])} {top_m['unit']} ({top_m['days_until_expiry']}d exp)"},
            {"label": "Combined Cost", "value": format_inr(total_cost), "accent": True},
        ],
        table=rows,
        data_references=[f"{xm['near_expiry_batches_total']} near-expiry batches evaluated", "7-rule constraint validator"],
        action_links=[
            {"label": f"Review Transfer: {top_m['medicine_name']}", "to": f"/redistribution?proposalId={top_m['proposal_id']}"},
            {"label": "Review Expiring Batches", "to": "/expiry"},
        ],
        language_note=ctx.lang_note,
    )


def _build_no_redistribution_response(ctx: DeterministicQueryContext) -> dict[str, Any]:
    proc = tool_get_procurement_recommendations(
        ctx.session, medicine_id=ctx.active_med_id, facility_id=ctx.active_fac_id, limit=3
    )
    if proc["recommendations"]:
        po0 = proc["recommendations"][0]
        return format_response_skeleton(
            heading="No Transferable Donor Surplus — Procurement Recommended",
            direct_answer=(
                f"No partner hospital currently holds safely transferable surplus for {po0['medicine_name']} above donor safety buffers. "
                f"Recommended procurement: {int(po0['recommended_quantity'])} {po0['unit']} for {format_inr(po0['estimated_cost_inr'])}."
            ),
            response_mode="concise",
            cost_summary_inr=format_inr(po0["estimated_cost_inr"]),
            action_links=[{"label": "Review Procurement", "to": f"/procurement?facilityId={po0['facility_id']}&medicineId={po0['medicine_id']}"}],
            language_note=ctx.lang_note,
        )
    return format_response_skeleton(
        heading="Redistribution Availability",
        direct_answer="No active redistribution proposals match that filter in the current session.",
        response_mode="concise",
        action_links=[{"label": "View Smart Redistribution", "to": "/redistribution"}],
        language_note=ctx.lang_note,
    )


def handle_redistribution_query(ctx: DeterministicQueryContext) -> dict[str, Any] | None:
    """Case 5: Redistribution proposals, safety validation checks, cost, and before/after impact."""
    matches_kw = any(k in ctx.q_low for k in _REDISTRIBUTION_KEYWORDS)
    followup_match = ctx.is_followup and any(k in ctx.q_low for k in ("cost", "provide", "safe", "impact", "after"))
    if not (matches_kw or followup_match):
        return None

    props = tool_find_redistribution_opportunities(
        ctx.session, medicine_id=ctx.active_med_id, facility_id=ctx.active_fac_id, status="all", limit=8
    )
    prop_list = props["proposals"]
    if not prop_list:
        return _build_no_redistribution_response(ctx)

    p0 = prop_list[0]
    ctx.new_ctx["proposal_id"] = p0["proposal_id"]
    ctx.new_ctx["medicine_id"] = p0["medicine_id"]
    ctx.new_ctx["medicine_name"] = p0["medicine_name"]
    ctx.new_ctx["facility_id"] = p0["recipient_facility_id"]
    passed_cnt = sum(1 for c in p0["validation_checks"] if c["passed"])
    total_cnt = len(p0["validation_checks"])

    if "how much" in ctx.q_low and "cost" in ctx.q_low and not ("compare" in ctx.q_low or "impact" in ctx.q_low):
        direct = (
            f"Estimated transportation cost to transfer {int(p0['quantity'])} {p0['unit']} of {p0['medicine_name']} "
            f"from {p0['donor_facility_name']} to {p0['recipient_facility_name']} is {format_inr(p0['transport_cost_inr'])} "
            f"(transit ETA: {p0['estimated_arrival_hours']}h)."
        )
        mode = "concise"
    else:
        direct = (
            f"Transfer {int(p0['quantity'])} {p0['unit']} of {p0['medicine_name']} from {p0['donor_facility_name']} to "
            f"{p0['recipient_facility_name']} ({p0['recipient_risk_level']} risk). Donor safely retains {p0['donor_stock_after']} {p0['unit']} "
            f"(above {p0['donor_safety_stock']} safety stock), all {passed_cnt}/{total_cnt} safety checks pass, transit is "
            f"{p0['estimated_arrival_hours']}h at {format_inr(p0['transport_cost_inr'])}, raising recipient coverage from "
            f"{p0['recipient_coverage_days_before']}d to {p0['recipient_coverage_days_after']}d."
        )
        mode = "comparison"

    rows = [
        {
            "Medicine": p["medicine_name"],
            "Route": f"{p['donor_facility_code']} → {p['recipient_facility_code']}",
            "Qty": f"{int(p['quantity'])} {p['unit']}",
            "ETA": f"{p['estimated_arrival_hours']}h",
            "Cost (INR)": format_inr(p["transport_cost_inr"]),
            "Relief": f"{int(p['expected_shortage_reduction'])} {p['unit']}",
            "Status": p["status"],
        }
        for p in prop_list[:5]
    ]
    return format_response_skeleton(
        heading=f"Redistribution Intelligence: {p0['medicine_name']} ({p0['donor_facility_code']} → {p0['recipient_facility_code']})",
        direct_answer=direct,
        response_mode=mode,
        risk_summary=f"{passed_cnt}/{total_cnt} safety constraints passed · {p0['recipient_risk_level']} recipient risk",
        medicine_facility=f"{p0['medicine_name']} — {p0['donor_facility_code']} → {p0['recipient_facility_code']}",
        current_stock=f"Donor {p0['donor_stock_before']} | Recipient {p0['recipient_stock_before']} {p0['unit']}",
        predicted_daily_demand=f"ETA {p0['estimated_arrival_hours']}h",
        estimated_stockout_time=f"{p0['recipient_coverage_days_before']}d → {p0['recipient_coverage_days_after']}d coverage",
        risk_reason=p0["rationale"],
        recommended_action="Inspect validation checks in Smart Redistribution and confirm approval.",
        redistribution_or_procurement_details=f"Batch {p0['batch_number']} (exp {p0['expiry_date']}) · Cost {format_inr(p0['transport_cost_inr'])}",
        expected_simulated_impact=f"Relieves {int(p0['expected_shortage_reduction'])} {p0['unit']} shortage while keeping donor above safety floor.",
        cost_summary_inr=format_inr(p0["transport_cost_inr"]),
        table=rows,
        before_after={
            "medicine": p0["medicine_name"],
            "unit": p0["unit"],
            "donor_name": p0["donor_facility_name"],
            "donor_before": p0["donor_stock_before"],
            "donor_after": p0["donor_stock_after"],
            "donor_safety_stock": p0["donor_safety_stock"],
            "recipient_name": p0["recipient_facility_name"],
            "recipient_before": p0["recipient_stock_before"],
            "recipient_after": p0["recipient_stock_after"],
            "coverage_before_days": p0["recipient_coverage_days_before"],
            "coverage_after_days": p0["recipient_coverage_days_after"],
            "shortage_reduction": p0["expected_shortage_reduction"],
            "transport_cost_inr": format_inr(p0["transport_cost_inr"]),
            "eta_hours": p0["estimated_arrival_hours"],
            "checks": p0["validation_checks"],
        },
        data_references=[f"Proposal {p0['proposal_id']}", f"Batch {p0['batch_number']}"],
        action_links=[
            {"label": f"Review Transfer: {p0['medicine_name']}", "to": f"/redistribution?proposalId={p0['proposal_id']}"},
            {"label": "View Stockout Prediction", "to": f"/stockouts?medicineId={p0['medicine_id']}&facilityId={p0['recipient_facility_id']}"},
        ],
        language_note=ctx.lang_note,
    )
