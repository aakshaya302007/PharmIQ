"""Validated read-only supply-chain tools and dynamic query engine for PharmIQ AI Assistant."""

from __future__ import annotations

import difflib
import math
from datetime import date
from typing import Any

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.analytics_service import compute_analytics_report
from app.services.expiry_service import compute_expiry_intelligence
from app.services.inventory_service import (
    list_facilities,
    list_inventory,
    list_medicine_master,
    list_stock_movements,
    list_suppliers,
)
from app.services.procurement_service import compute_procurement_plan
from app.services.redistribution_service import list_redistribution_proposals
from app.utils.formatters import format_inr

_FACILITY_ALIASES = {
    "mgh": "metro general",
    "hrc": "highland rural",
    "hrtc": "harborview",
    "cph": "crestwood",
    "lcmc": "lakeside",
    "fac a": "facility a",
    "fac b": "facility b",
    "fac c": "facility c",
}

_MEDICINE_ALIASES = {
    "ors": "oral rehydration salts",
    "ns": "normal saline",
    "pcm": "paracetamol",
    "med x": "medicine x",
    "med y": "medicine y",
    "med z": "medicine z",
}


def resolve_entities(
    session: dict[str, Any],
    question: str,
    facility_hint: str | None = None,
    medicine_hint: str | None = None,
) -> dict[str, Any]:
    """Resolve facilities, medicines (with typo tolerance), categories, and storage mentions."""
    q_low = f" {question.lower().strip()} "
    medicines = list_medicine_master(session)
    facilities = list_facilities(session)

    explicit_network_scope = any(
        phrase in q_low
        for phrase in (
            "all facilities",
            "across all facilities",
            "all hospitals",
            "across all hospitals",
            "across facilities",
            "across hospitals",
            "network-wide",
            "network wide",
            "entire network",
            "every facility",
            "every hospital",
        )
    )

    # 1. Explicit hints first (overridden when the user explicitly requests all facilities)
    matched_fac: dict[str, Any] | None = None
    for fac in facilities:
        if (
            fac["name"].lower() in q_low
            or fac["code"].lower() in q_low.split()
            or f"({fac['code'].lower()})" in q_low
        ):
            matched_fac = fac
            break
    if not matched_fac:
        for alias, target in _FACILITY_ALIASES.items():
            if alias in q_low:
                matched_fac = next(
                    (f for f in facilities if target in f["name"].lower()), None
                )
                if matched_fac:
                    break
    if not matched_fac and not explicit_network_scope and facility_hint and facility_hint != "all":
        matched_fac = next((f for f in facilities if f["id"] == facility_hint), None)

    # 2. Match medicines (exact -> generic -> alias -> fuzzy close match for typos)
    matched_meds: list[dict[str, Any]] = []
    if medicine_hint and medicine_hint != "all":
        m = next((x for x in medicines if x["id"] == medicine_hint), None)
        if m:
            matched_meds.append(m)

    if not matched_meds:
        for med in medicines:
            m_name = med["name"].lower()
            m_gen = (med.get("generic_name") or "").lower()
            if (
                (len(m_name) >= 4 and m_name in q_low)
                or (len(m_gen) >= 4 and m_gen in q_low)
                or med["code"].lower() in q_low
            ):
                matched_meds.append(med)

        if not matched_meds:
            for alias, target in _MEDICINE_ALIASES.items():
                if f" {alias} " in q_low:
                    found = next((m for m in medicines if target in m["name"].lower()), None)
                    if found:
                        matched_meds.append(found)
                        break

        # Fuzzy match single words / pairs for misspelled medicine names (e.g. "oxytocn")
        if not matched_meds:
            words = [w.strip("?,.;:!()[]\"'") for w in q_low.split() if len(w.strip("?,.;:!()[]\"'")) >= 5]
            med_names_map = {m["name"].lower(): m for m in medicines}
            first_word_map: dict[str, list[dict[str, Any]]] = {}
            for m in medicines:
                fw = m["name"].lower().split()[0]
                first_word_map.setdefault(fw, []).append(m)

            for w in words:
                close_full = difflib.get_close_matches(w, list(med_names_map.keys()), n=2, cutoff=0.72)
                if close_full:
                    matched_meds.append(med_names_map[close_full[0]])
                    break
                close_fw = difflib.get_close_matches(w, list(first_word_map.keys()), n=2, cutoff=0.74)
                if close_fw:
                    matched_meds.extend(first_word_map[close_fw[0]])
                    break

    # Deduplicate keeping order
    seen_ids: set[str] = set()
    uniq_meds: list[dict[str, Any]] = []
    for m in matched_meds:
        if m["id"] not in seen_ids:
            seen_ids.add(m["id"])
            uniq_meds.append(m)

    categories = sorted({m["category"] for m in medicines})
    matched_category = next((c for c in categories if c.lower() in q_low), None)
    if not matched_category and "antibiotic" in q_low:
        matched_category = next((c for c in categories if "antibiotic" in c.lower()), None)

    storage = None
    if "cold chain" in q_low or "cold-chain" in q_low or "refrigerat" in q_low:
        storage = "cold_chain"
    elif "controlled" in q_low:
        storage = "controlled"

    return {
        "facility": matched_fac,
        "explicit_network_scope": explicit_network_scope and matched_fac is None,
        "medicines": uniq_meds,
        "category": matched_category,
        "storage_requirement": storage,
    }


def tool_query_inventory(
    session: dict[str, Any],
    search: str | None = None,
    facility_id: str | None = None,
    medicine_id: str | None = None,
    category: str | None = None,
    stock_status: str | None = None,
    storage_requirement: str | None = None,
    below_safety_stock: bool = False,
    min_quantity: float | None = None,
    max_quantity: float | None = None,
    expiring_within_days: int | None = None,
    sort_by: str = "usable_quantity",
    sort_dir: str = "asc",
    limit: int = 12,
    agg: str = "list",
) -> dict[str, Any]:
    """Parameterized, session-scoped inventory query supporting filters, sorts, and aggregations."""
    safe_limit = max(1, min(int(limit), 25))
    inv = list_inventory(
        session=session,
        facility_id=facility_id,
        category=category,
        status_filter=stock_status,
        search=search,
        expiry_filter=None,
        sort_by=sort_by if sort_by in {"medicine_name", "facility_name", "usable_quantity", "days_until_stockout"} else "usable_quantity",
        sort_dir=sort_dir,
        page=1,
        page_size=250,
    )
    items = inv["items"]
    if medicine_id:
        items = [i for i in items if i["medicine_id"] == medicine_id]
    if storage_requirement:
        items = [i for i in items if i["storage_requirement"] == storage_requirement]
    if below_safety_stock:
        items = [i for i in items if float(i["usable_quantity"]) < float(i["safety_stock"])]
    if min_quantity is not None:
        items = [i for i in items if float(i["usable_quantity"]) >= float(min_quantity)]
    if max_quantity is not None:
        items = [i for i in items if float(i["usable_quantity"]) <= float(max_quantity)]
    if expiring_within_days is not None:
        items = [
            i
            for i in items
            if i["days_to_earliest_expiry"] is not None
            and int(i["days_to_earliest_expiry"]) <= int(expiring_within_days)
        ]

    # Additional safe sort columns
    if sort_by == "valuation_inr":
        items = sorted(items, key=lambda x: float(x["valuation_inr"]), reverse=(sort_dir == "desc"))
    elif sort_by == "days_to_earliest_expiry":
        items = sorted(
            items,
            key=lambda x: x["days_to_earliest_expiry"] if x["days_to_earliest_expiry"] is not None else 9999,
            reverse=(sort_dir == "desc"),
        )

    total_matches = len(items)
    units_set = {i["unit"] for i in items}
    compatible_units = len(units_set) == 1
    total_units = round(sum(float(i["usable_quantity"]) for i in items), 2) if compatible_units else None
    total_reserved_units = round(sum(float(i["reserved_quantity"]) for i in items), 2) if compatible_units else None
    total_expired_units = round(sum(float(i["expired_quantity"]) for i in items), 2) if compatible_units else None
    total_on_hand_units = (
        round(sum(float(i["usable_quantity"]) + float(i["reserved_quantity"]) for i in items), 2)
        if compatible_units
        else None
    )
    total_gross_units = (
        round(
            sum(
                float(i["usable_quantity"]) + float(i["reserved_quantity"]) + float(i["expired_quantity"])
                for i in items
            ),
            2,
        )
        if compatible_units
        else None
    )
    total_valuation = round(sum(float(i["valuation_inr"]) for i in items), 2)
    avg_qty = round(sum(float(i["usable_quantity"]) for i in items) / total_matches, 2) if (total_matches and compatible_units) else None
    min_item = min(items, key=lambda x: float(x["usable_quantity"])) if items else None
    max_item = max(items, key=lambda x: float(x["usable_quantity"])) if items else None

    formulation_groups: dict[tuple[str, str, str, str], dict[str, Any]] = {}
    for i in items:
        key = (i["medicine_name"], i["formulation"], i["strength"], i["unit"])
        grp = formulation_groups.setdefault(
            key,
            {
                "medicine_name": i["medicine_name"],
                "formulation": i["formulation"],
                "strength": i["strength"],
                "unit": i["unit"],
                "facilities_count": 0,
                "usable_stock": 0.0,
                "reserved_stock": 0.0,
                "expired_stock": 0.0,
                "on_hand_stock": 0.0,
                "valuation_inr": 0.0,
            },
        )
        grp["facilities_count"] += 1
        grp["usable_stock"] = round(grp["usable_stock"] + float(i["usable_quantity"]), 2)
        grp["reserved_stock"] = round(grp["reserved_stock"] + float(i["reserved_quantity"]), 2)
        grp["expired_stock"] = round(grp["expired_stock"] + float(i["expired_quantity"]), 2)
        grp["on_hand_stock"] = round(grp["usable_stock"] + grp["reserved_stock"], 2)
        grp["valuation_inr"] = round(grp["valuation_inr"] + float(i["valuation_inr"]), 2)

    return {
        "agg": agg,
        "total_matches": total_matches,
        "compatible_units": compatible_units,
        "common_unit": next(iter(units_set)) if compatible_units else None,
        "total_usable_units": total_units,
        "total_reserved_units": total_reserved_units,
        "total_expired_units": total_expired_units,
        "total_on_hand_units": total_on_hand_units,
        "total_gross_units": total_gross_units,
        "total_valuation_inr": total_valuation,
        "average_usable_units": avg_qty,
        "by_formulation": list(formulation_groups.values()),
        "min_item": {
            "medicine": min_item["medicine_name"],
            "facility": min_item["facility_name"],
            "usable_stock": min_item["usable_quantity"],
            "unit": min_item["unit"],
        }
        if min_item
        else None,
        "max_item": {
            "medicine": max_item["medicine_name"],
            "facility": max_item["facility_name"],
            "usable_stock": max_item["usable_quantity"],
            "unit": max_item["unit"],
        }
        if max_item
        else None,
        "network_summary": inv["summary"],
        "items": [
            {
                "medicine_id": i["medicine_id"],
                "medicine_name": i["medicine_name"],
                "formulation": i["formulation"],
                "strength": i["strength"],
                "category": i["category"],
                "storage_requirement": i["storage_requirement"],
                "facility_id": i["facility_id"],
                "facility_name": i["facility_name"],
                "facility_code": i["facility_code"],
                "usable_stock": i["usable_quantity"],
                "reserved_stock": i["reserved_quantity"],
                "expired_stock": i["expired_quantity"],
                "on_hand_stock": round(float(i["usable_quantity"]) + float(i["reserved_quantity"]), 2),
                "total_physical_stock": round(
                    float(i["usable_quantity"]) + float(i["reserved_quantity"]) + float(i["expired_quantity"]),
                    2,
                ),
                "safety_stock": i["safety_stock"],
                "unit": i["unit"],
                "unit_cost_inr": i["unit_cost"],
                "valuation_inr": i["valuation_inr"],
                "days_until_stockout": i["days_until_stockout"],
                "earliest_expiry": i["earliest_expiry"],
                "days_to_earliest_expiry": i["days_to_earliest_expiry"],
                "stock_status": i["stock_status"],
                "data_quality": i["data_quality"],
            }
            for i in items[:safe_limit]
        ],
    }


def tool_get_stockout_risks(
    session: dict[str, Any],
    horizon_days: int = 14,
    facility_id: str | None = None,
    medicine_id: str | None = None,
    risk_level: str | None = None,
    sort_by: str = "risk",
    limit: int = 10,
) -> dict[str, Any]:
    """Identify stockout risks across 7/14/30-day horizons using Ridge & moving-average models."""
    h = horizon_days if horizon_days in (7, 14, 30) else 14
    forecasts = compute_session_forecasts(session, horizon_days=h, facility_id=facility_id)
    if medicine_id:
        forecasts = [f for f in forecasts if f["medicine_id"] == medicine_id]
    if risk_level:
        forecasts = [f for f in forecasts if f["risk_level"].lower() == risk_level.lower()]
    if sort_by == "shortage":
        forecasts = sorted(forecasts, key=lambda r: -r["projected_shortage_qty"])
    elif sort_by == "demand":
        forecasts = sorted(forecasts, key=lambda r: -r["predicted_daily_demand"])
    elif sort_by == "days_left":
        forecasts = sorted(
            forecasts,
            key=lambda r: r["days_until_stockout"] if r["days_until_stockout"] is not None else 9999.0,
        )

    safe_limit = max(1, min(int(limit), 20))
    return {
        "horizon_days": h,
        "total_evaluated": len(forecasts),
        "critical_count": sum(1 for f in forecasts if f["risk_level"] == "Critical"),
        "high_count": sum(1 for f in forecasts if f["risk_level"] == "High"),
        "moderate_count": sum(1 for f in forecasts if f["risk_level"] == "Moderate"),
        "items": [
            {
                "medicine_id": f["medicine_id"],
                "medicine_name": f["medicine_name"],
                "strength": f["strength"],
                "facility_id": f["facility_id"],
                "facility_name": f["facility_name"],
                "facility_code": f["facility_code"],
                "usable_stock": f["usable_stock"],
                "safety_stock": f["safety_stock"],
                "unit": f["unit"],
                "predicted_daily_demand": f["predicted_daily_demand"],
                "daily_demand_lower": f["daily_demand_lower"],
                "daily_demand_upper": f["daily_demand_upper"],
                "days_until_stockout": f["days_until_stockout"],
                "predicted_stockout_date": f["predicted_stockout_date"],
                "projected_shortage_qty": f["projected_shortage_qty"],
                "actionable_shortage_units": f["actionable_shortage_units"],
                "risk_level": f["risk_level"],
                "model_used": f["model_used"],
                "validation_mae": f["validation_mae"],
                "data_quality": f["data_quality"],
                "delayed_po_count": f["delayed_po_count"],
                "recommended_action": f["recommended_action"],
            }
            for f in forecasts[:safe_limit]
        ],
    }


def tool_explain_forecast(
    session: dict[str, Any],
    medicine_id: str | None = None,
    facility_id: str | None = None,
    horizon_days: int = 14,
) -> dict[str, Any]:
    """Return authoritative mathematical formula, inputs, thresholds, MAE, and series for a SKU."""
    h = horizon_days if horizon_days in (7, 14, 30) else 14
    forecasts = compute_session_forecasts(session, horizon_days=h, facility_id=facility_id)
    if medicine_id:
        forecasts = [f for f in forecasts if f["medicine_id"] == medicine_id]
    if not forecasts:
        return {"found": False, "reason": "No matching forecast record exists in this session."}

    f = forecasts[0]
    usable = float(f["usable_stock"])
    daily = float(f["predicted_daily_demand"])
    safety = float(f["safety_stock"])
    horizon_need = round(daily * h + safety, 2)
    raw_gap = round(max(0.0, horizon_need - usable), 2)
    whole_shortfall = int(math.ceil(raw_gap)) if raw_gap > 0 else 0

    return {
        "found": True,
        "medicine_id": f["medicine_id"],
        "medicine_name": f["medicine_name"],
        "strength": f["strength"],
        "facility_id": f["facility_id"],
        "facility_name": f["facility_name"],
        "facility_code": f["facility_code"],
        "unit": f["unit"],
        "horizon_days": h,
        "usable_stock": usable,
        "safety_stock": safety,
        "predicted_daily_demand": daily,
        "days_until_stockout": f["days_until_stockout"],
        "actionable_shortage_units": whole_shortfall,
        "risk_level": f["risk_level"],
        "model_used": f["model_used"],
        "validation_mae": f["validation_mae"],
        "uncertainty_80_pct": f"{f['daily_demand_lower']}–{f['daily_demand_upper']} {f['unit']}/day",
        "data_quality": f["data_quality"],
        "methodology": {
            "formula_days_remaining": "usable_stock / predicted_daily_demand",
            "formula_shortfall": f"ceil(max(0, (predicted_daily_demand * {h}) + safety_stock - usable_stock))",
            "actual_calculation": (
                f"{usable} / {daily} = {f['days_until_stockout']} days remaining; "
                f"({daily} × {h} + {safety}) − {usable} = {raw_gap} → {whole_shortfall} whole {f['unit']} shortfall"
                if daily > 0
                else f"Zero predicted daily demand against {usable} {f['unit']} usable stock."
            ),
            "model_selection": "Strictly time-ordered 80/20 holdout comparing scikit-learn Ridge(alpha=2.0) vs. 14-day trailing moving average.",
            "risk_thresholds": "Critical: ≤ 3.0 days | High: ≤ 7.0 days | Moderate: ≤ 14.0 days | Low: > 14.0 days or zero demand.",
            "assumptions": "Assumes consumption continuity over the horizon plus safety stock preservation; decimals permitted in demand rate while physical transfers/POs use whole units.",
            "limitations": f"Based on 120-day simulated consumption data (data_quality={f['data_quality']}).",
        },
        "chart_series": f["chart_series"][-21:],
    }


def tool_get_expiry_risks(
    session: dict[str, Any],
    window_days: int = 45,
    facility_id: str | None = None,
    medicine_id: str | None = None,
    only_redistribution_eligible: bool = False,
    only_expired: bool = False,
    limit: int = 12,
) -> dict[str, Any]:
    """Retrieve FEFO expiry risks, quarantined expired batches, and redistribution-eligible stock."""
    w = window_days if window_days in (30, 45, 60, 90) else 45
    exp = compute_expiry_intelligence(session, window_days=w, facility_id=facility_id)
    batches = exp["batches"]
    if medicine_id:
        batches = [b for b in batches if b["medicine_id"] == medicine_id]
    if only_redistribution_eligible:
        batches = [
            b
            for b in batches
            if b["redistribution_eligible"] and b["expiry_risk"] != "Expired"
        ]
    if only_expired:
        batches = [b for b in batches if b["expiry_risk"] == "Expired"]

    safe_limit = max(1, min(int(limit), 20))
    return {
        "window_days": w,
        "summary": exp["summary"],
        "matched_count": len(batches),
        "batches": [
            {
                "batch_id": b["batch_id"],
                "batch_number": b["batch_number"],
                "medicine_id": b["medicine_id"],
                "medicine_name": b["medicine_name"],
                "facility_id": b["facility_id"],
                "facility_name": b["facility_name"],
                "facility_code": b["facility_code"],
                "expiry_date": b["expiry_date"],
                "days_until_expiry": b["days_until_expiry"],
                "remaining_quantity": b["remaining_quantity"],
                "estimated_unused_quantity": b["estimated_unused_quantity"],
                "unit": b["unit"],
                "potential_wastage_value_inr": b["potential_wastage_value"],
                "eligible_redistribution_qty": b["eligible_redistribution_qty"],
                "redistribution_eligible": b["redistribution_eligible"],
                "transferable_surplus_qty": b.get("transferable_surplus_qty", 0.0),
                "donor_usable_stock": b.get("donor_usable_stock", 0.0),
                "donor_safety_stock": b.get("donor_safety_stock", 0.0),
                "donor_min_buffer": b.get("donor_min_buffer", 0.0),
                "expected_consumption_before_expiry": b.get("expected_consumption_before_expiry", 0.0),
                "eligibility_status": b.get("eligibility_status", ""),
                "eligibility_reasons": b.get("eligibility_reasons", []),
                "handling_restriction": b.get("handling_restriction"),
                "best_recipient_name": b.get("best_recipient_name"),
                "eligible_wastage_savings_inr": b.get("eligible_wastage_savings_inr", 0.0),
                "matching_proposal_ids": b.get("matching_proposal_ids", []),
                "is_expired": b["expiry_risk"] == "Expired",
                "expiry_risk": b["expiry_risk"],
                "recommended_action": b["recommended_action"],
            }
            for b in batches[:safe_limit]
        ],
    }


def tool_find_redistribution_opportunities(
    session: dict[str, Any],
    medicine_id: str | None = None,
    facility_id: str | None = None,
    status: str = "all",
    limit: int = 10,
) -> dict[str, Any]:
    """Retrieve prioritized, 7-constraint-validated redistribution proposals & before/after impact."""
    status_arg = None if not status or status == "all" else status
    proposals = list_redistribution_proposals(session, status_filter=status_arg, auto_generate=True)
    forecasts = compute_session_forecasts(session, horizon_days=14)
    f_map = {(f["facility_id"], f["medicine_id"]): f for f in forecasts}

    if medicine_id:
        proposals = [p for p in proposals if p["medicine_id"] == medicine_id]
    if facility_id:
        proposals = [
            p
            for p in proposals
            if p["donor_facility_id"] == facility_id or p["recipient_facility_id"] == facility_id
        ]

    safe_limit = max(1, min(int(limit), 15))
    enriched_items: list[dict[str, Any]] = []
    for p in proposals[:safe_limit]:
        rec_f = f_map.get((p["recipient_facility_id"], p["medicine_id"]), {})
        rec_demand = float(rec_f.get("predicted_daily_demand", 0.0))
        cov_before = round(float(p["recipient_current_usable"]) / rec_demand, 1) if rec_demand > 0 else None
        cov_after = round(float(p["recipient_stock_after"]) / rec_demand, 1) if rec_demand > 0 else None
        enriched_items.append(
            {
                "proposal_id": p["id"],
                "medicine_id": p["medicine_id"],
                "medicine_name": p["medicine_name"],
                "strength": p["strength"],
                "unit": p["unit"],
                "donor_facility_id": p["donor_facility_id"],
                "donor_facility_name": p["donor_facility_name"],
                "donor_facility_code": p["donor_facility_code"],
                "recipient_facility_id": p["recipient_facility_id"],
                "recipient_facility_name": p["recipient_facility_name"],
                "recipient_facility_code": p["recipient_facility_code"],
                "quantity": p["quantity"],
                "batch_number": p["batch_number"],
                "expiry_date": p["expiry_date"],
                "estimated_arrival_hours": p["estimated_arrival_hours"],
                "transport_cost_inr": p["estimated_transport_cost"],
                "expected_shortage_reduction": p["expected_shortage_reduction"],
                "donor_stock_before": p["donor_current_usable"],
                "donor_stock_after": p["donor_stock_remaining"],
                "donor_safety_stock": p["donor_safety_stock"],
                "recipient_stock_before": p["recipient_current_usable"],
                "recipient_stock_after": p["recipient_stock_after"],
                "recipient_coverage_days_before": cov_before,
                "recipient_coverage_days_after": cov_after,
                "recipient_risk_level": p["recipient_risk_level"],
                "status": p["status"],
                "validation_passed": p["validation_passed"],
                "validation_checks": p["validation_checks"],
                "rationale": p["rationale"],
            }
        )

    return {
        "total_matching": len(proposals),
        "proposals": enriched_items,
    }


def tool_cross_match_expiry_and_shortage(
    session: dict[str, Any],
    limit: int = 8,
) -> dict[str, Any]:
    """Multi-step reasoning: match near-expiry surplus batches to critical/high shortage facilities."""
    exp = compute_expiry_intelligence(session, window_days=45)
    proposals = list_redistribution_proposals(session, status_filter=None, auto_generate=True)
    exp_by_pair = {
        (b["facility_id"], b["medicine_id"]): b
        for b in exp["batches"]
        if b["redistribution_eligible"] and b["expiry_risk"] != "Expired"
    }

    matches: list[dict[str, Any]] = []
    for p in proposals:
        exp_batch = exp_by_pair.get((p["donor_facility_id"], p["medicine_id"]))
        if exp_batch:
            matches.append(
                {
                    "proposal_id": p["id"],
                    "medicine_id": p["medicine_id"],
                    "medicine_name": p["medicine_name"],
                    "unit": p["unit"],
                    "donor_facility": p["donor_facility_name"],
                    "donor_expiry_date": exp_batch["expiry_date"],
                    "days_until_expiry": exp_batch["days_until_expiry"],
                    "wastage_at_risk_inr": exp_batch["potential_wastage_value"],
                    "recipient_facility": p["recipient_facility_name"],
                    "recipient_risk": p["recipient_risk_level"],
                    "transfer_qty": p["quantity"],
                    "transport_cost_inr": p["estimated_transport_cost"],
                    "arrival_hours": p["estimated_arrival_hours"],
                    "status": p["status"],
                }
            )

    return {
        "near_expiry_batches_total": exp["summary"]["near_expiry_batches"],
        "total_wastage_value_inr": exp["summary"]["total_potential_wastage_value"],
        "matched_rescue_transfers": matches[: max(1, min(int(limit), 12))],
    }


def tool_compare_facilities(
    session: dict[str, Any],
    medicine_id: str | None = None,
) -> dict[str, Any]:
    """Compare healthcare facilities either network-wide or for a single medicine SKU."""
    forecasts = compute_session_forecasts(session, horizon_days=14)
    inv = list_inventory(session, page=1, page_size=250)["items"]

    if medicine_id:
        med_rows = [f for f in forecasts if f["medicine_id"] == medicine_id]
        med_rows = sorted(med_rows, key=lambda r: -float(r["usable_stock"]))
        return {
            "comparison_mode": "by_medicine",
            "medicine_id": medicine_id,
            "medicine_name": med_rows[0]["medicine_name"] if med_rows else medicine_id,
            "unit": med_rows[0]["unit"] if med_rows else "units",
            "facilities": [
                {
                    "facility_id": r["facility_id"],
                    "facility_name": r["facility_name"],
                    "facility_code": r["facility_code"],
                    "usable_stock": r["usable_stock"],
                    "safety_stock": r["safety_stock"],
                    "daily_demand": r["predicted_daily_demand"],
                    "days_until_stockout": r["days_until_stockout"],
                    "risk_level": r["risk_level"],
                }
                for r in med_rows
            ],
        }

    from app.services.analytics_service import compute_analytics_report

    report = compute_analytics_report(session)
    rows: list[dict[str, Any]] = []
    for fh in report["facility_inventory_health"]:
        fid = fh["facility_id"]
        fac_inv = [i for i in inv if i["facility_id"] == fid]
        rows.append(
            {
                "facility_id": fid,
                "facility_name": fh["facility_name"],
                "facility_code": fh["facility_code"],
                "skus_monitored": fh["total_items"],
                "stockout_safe_count": fh["stockout_safe_count"],
                "critical_risks": fh["Critical"],
                "high_risks": fh["High"],
                "healthy_pct": fh["healthy_pct"],
                "expiry_health_pct": fh["expiry_health_pct"],
                "overall_safety_pct": fh["overall_safety_pct"],
                "near_expiry_batches": fh["near_expiry_batches"],
                "expired_batches": fh["expired_batches"],
                "inventory_valuation_inr": round(sum(float(i["valuation_inr"]) for i in fac_inv), 2),
                "expiry_wastage_risk_inr": fh["wastage_risk_inr"],
                "risk_medicines": fh["risk_medicines"][:8],
            }
        )

    rows.sort(key=lambda x: (-x["critical_risks"], -x["high_risks"], x["healthy_pct"]))
    return {"comparison_mode": "network_facilities", "facilities": rows}


def tool_get_procurement_recommendations(
    session: dict[str, Any],
    facility_id: str | None = None,
    medicine_id: str | None = None,
    urgency: str | None = None,
    limit: int = 10,
) -> dict[str, Any]:
    """Retrieve 30-day procurement recommendations (already offset by redistribution) + suppliers."""
    plan = compute_procurement_plan(session, facility_id=facility_id, urgency_filter=urgency)
    recs = plan["recommendations"]
    if medicine_id:
        recs = [r for r in recs if r["medicine_id"] == medicine_id]

    safe_limit = max(1, min(int(limit), 15))
    return {
        "summary": plan["summary"],
        "recommendations": [
            {
                "facility_id": r["facility_id"],
                "facility_name": r["facility_name"],
                "medicine_id": r["medicine_id"],
                "medicine_name": r["medicine_name"],
                "recommended_quantity": r["recommended_quantity"],
                "unit": r["unit"],
                "estimated_cost_inr": r["estimated_cost"],
                "urgency": r["urgency"],
                "supplier_name": r["supplier_name"],
                "lead_time_days": r["supplier_lead_time_days"],
                "suggested_order_date": r["suggested_order_date"],
                "redistribution_offset_qty": r["redistribution_offset_quantity"],
                "rationale": r["rationale"],
            }
            for r in recs[:safe_limit]
        ],
        "active_purchase_orders": plan["purchase_orders"][:6],
        "suppliers": list_suppliers()[:6],
    }


def tool_get_movements_and_batches(
    session: dict[str, Any],
    facility_id: str | None = None,
    medicine_id: str | None = None,
    limit: int = 12,
) -> dict[str, Any]:
    """Retrieve recent stock movements (additions, adjustments, consumption, transfers)."""
    movs = list_stock_movements(session, facility_id=facility_id, medicine_id=medicine_id, limit=limit)
    return {
        "count": len(movs),
        "movements": [
            {
                "medicine_name": m["medicine_name"],
                "facility_name": m["facility_name"],
                "movement_type": m["movement_type"],
                "quantity_delta": m["quantity_delta"],
                "balance_after": m["balance_after"],
                "reason": m["reason"],
                "created_at": m["created_at"],
            }
            for m in movs
        ],
    }


def tool_analyze_scenario_or_whatif(
    session: dict[str, Any],
    demand_multiplier: float | None = None,
    supplier_delay_days: int | None = None,
    inventory_reduction_pct: float | None = None,
    facility_id: str | None = None,
) -> dict[str, Any]:
    """Analyze active simulated scenario OR run read-only hypothetical what-if impact analysis."""
    active_scenario = session.get("active_scenario") or {}
    is_hypothetical = (
        demand_multiplier is not None
        or supplier_delay_days is not None
        or inventory_reduction_pct is not None
    )

    baseline_session = {**session, "active_scenario": {}}
    base_forecasts = compute_session_forecasts(baseline_session, horizon_days=14, facility_id=facility_id)
    base_exp = compute_expiry_intelligence(baseline_session, window_days=45, facility_id=facility_id)
    base_proc = compute_procurement_plan(baseline_session, facility_id=facility_id)

    if is_hypothetical:
        mult = max(0.5, min(float(demand_multiplier or 1.0), 5.0))
        delay = max(0, min(int(supplier_delay_days or 0), 30))
        red = max(0.0, min(float(inventory_reduction_pct or 0.0), 90.0))
        test_scenario = {
            "scenario_type": "hypothetical_what_if",
            "demand_multiplier": mult,
            "supplier_delay_days": delay,
            "inventory_reduction_pct": red,
            "facility_id": facility_id,
        }
        sim_session = {**session, "active_scenario": test_scenario}
        mode = "hypothetical_readonly"
        params = test_scenario
    elif active_scenario:
        sim_session = session
        mode = "active_scenario"
        params = active_scenario
    else:
        return {
            "mode": "baseline_only",
            "active_scenario": False,
            "message": "No simulation scenario is currently active in this session. Baseline metrics are shown.",
            "baseline": {
                "critical_risks": sum(1 for f in base_forecasts if f["risk_level"] == "Critical"),
                "high_risks": sum(1 for f in base_forecasts if f["risk_level"] == "High"),
                "procurement_cost_inr": base_proc["summary"]["total_estimated_cost"],
                "potential_wastage_inr": base_exp["summary"]["total_potential_wastage_value"],
            },
        }

    sim_forecasts = compute_session_forecasts(sim_session, horizon_days=14, facility_id=facility_id)
    sim_exp = compute_expiry_intelligence(sim_session, window_days=45, facility_id=facility_id)
    sim_proc = compute_procurement_plan(sim_session, facility_id=facility_id)

    base_map = {(f["facility_id"], f["medicine_id"]): f for f in base_forecasts}
    newly_critical = [
        {
            "medicine": f["medicine_name"],
            "facility": f["facility_name"],
            "baseline_risk": base_map.get((f["facility_id"], f["medicine_id"]), {}).get("risk_level", "N/A"),
            "simulated_risk": f["risk_level"],
            "days_left_after": f["days_until_stockout"],
            "shortfall_after": f["actionable_shortage_units"],
            "unit": f["unit"],
        }
        for f in sim_forecasts
        if f["risk_level"] in ("Critical", "High")
        and base_map.get((f["facility_id"], f["medicine_id"]), {}).get("risk_level") != f["risk_level"]
    ][:6]

    return {
        "mode": mode,
        "active_scenario": bool(active_scenario),
        "parameters": params,
        "baseline": {
            "critical_risks": sum(1 for f in base_forecasts if f["risk_level"] == "Critical"),
            "high_risks": sum(1 for f in base_forecasts if f["risk_level"] == "High"),
            "total_shortage_units": round(sum(f["projected_shortage_qty"] for f in base_forecasts), 0),
            "procurement_orders": base_proc["summary"]["total_recommendations"],
            "procurement_cost_inr": base_proc["summary"]["total_estimated_cost"],
            "near_expiry_batches": base_exp["summary"]["near_expiry_batches"],
            "potential_wastage_inr": base_exp["summary"]["total_potential_wastage_value"],
        },
        "simulated": {
            "critical_risks": sum(1 for f in sim_forecasts if f["risk_level"] == "Critical"),
            "high_risks": sum(1 for f in sim_forecasts if f["risk_level"] == "High"),
            "total_shortage_units": round(sum(f["projected_shortage_qty"] for f in sim_forecasts), 0),
            "procurement_orders": sim_proc["summary"]["total_recommendations"],
            "procurement_cost_inr": sim_proc["summary"]["total_estimated_cost"],
            "near_expiry_batches": sim_exp["summary"]["near_expiry_batches"],
            "potential_wastage_inr": sim_exp["summary"]["total_potential_wastage_value"],
        },
        "newly_escalated_items": newly_critical,
    }


def tool_get_analytics_summary(session: dict[str, Any]) -> dict[str, Any]:
    """Retrieve completed simulated outcomes, wastage savings, and INR category valuations."""
    report = compute_analytics_report(session)
    inv_items = list_inventory(session, page=1, page_size=250)["items"]
    by_cat: dict[str, float] = {}
    for i in inv_items:
        by_cat[i["category"]] = round(by_cat.get(i["category"], 0.0) + float(i["valuation_inr"]), 2)

    return {
        "total_inventory_valuation_inr": round(sum(by_cat.values()), 2),
        "valuation_by_category": [
            {"category": k, "valuation_inr": v}
            for k, v in sorted(by_cat.items(), key=lambda x: -x[1])
        ],
        "redistribution_opportunities": report["redistribution_opportunities"],
        "completed_simulated_outcomes": report["completed_simulated_outcomes"],
        "procurement_summary": report["procurement_summary"],
        "expiry_summary": report["expiry_summary"],
    }


def build_proactive_insights_and_suggestions(
    session: dict[str, Any],
    facility_id: str | None = None,
) -> dict[str, Any]:
    """Compute live proactive insight cards and context-aware suggested questions without calling Gemini."""
    fac_arg = None if not facility_id or facility_id == "all" else facility_id
    stk = tool_get_stockout_risks(session, horizon_days=14, facility_id=fac_arg, limit=5)
    exp = tool_get_expiry_risks(session, window_days=45, facility_id=fac_arg, limit=5)
    red = tool_find_redistribution_opportunities(session, facility_id=fac_arg, status="proposed", limit=5)
    proc = tool_get_procurement_recommendations(session, facility_id=fac_arg, limit=5)
    movs = tool_get_movements_and_batches(session, facility_id=fac_arg, limit=5)
    active_scenario = session.get("active_scenario") or {}

    alerts: list[dict[str, Any]] = []
    suggestions: list[str] = []

    top_stk = stk["items"][0] if stk["items"] else None
    if top_stk:
        alerts.append(
            {
                "id": "insight-stockout",
                "type": "stockout",
                "severity": top_stk["risk_level"],
                "title": f"{stk['critical_count']} Critical Stockout Risk(s)",
                "summary": (
                    f"{top_stk['medicine_name']} at {top_stk['facility_name']} has "
                    f"{top_stk['usable_stock']} {top_stk['unit']} ({top_stk['days_until_stockout']}d left)."
                ),
                "action_label": "View Stockout Prediction",
                "to": f"/stockouts?medicineId={top_stk['medicine_id']}&facilityId={top_stk['facility_id']}",
                "ask_prompt": f"Why is {top_stk['medicine_name']} at {top_stk['facility_name']} predicted to run out?",
            }
        )
        suggestions.append("Which medicine is most critical right now?")
        suggestions.append(f"Why is {top_stk['medicine_name']} at {top_stk['facility_name']} predicted to run out?")

    top_exp = next((b for b in exp["batches"] if not b["is_expired"]), exp["batches"][0] if exp["batches"] else None)
    if top_exp:
        alerts.append(
            {
                "id": "insight-expiry",
                "type": "expiry",
                "severity": "Warning",
                "title": f"{exp['summary']['near_expiry_batches']} Near-Expiry Batch(es)",
                "summary": (
                    f"{format_inr(exp['summary']['total_potential_wastage_value'])} potential wastage. "
                    f"Earliest active: {top_exp['medicine_name']} ({top_exp['days_until_expiry']}d left)."
                ),
                "action_label": "Review Expiring Batch",
                "to": f"/expiry?batchId={top_exp['batch_id']}&facilityId={top_exp['facility_id']}",
                "ask_prompt": "Which medicines are nearing expiry at one hospital but facing shortages at another, and how much would redistribution cost?",
            }
        )
        suggestions.append("Which medicines may expire before consumption?")

    top_red = red["proposals"][0] if red["proposals"] else None
    if top_red:
        alerts.append(
            {
                "id": "insight-redistribution",
                "type": "redistribution",
                "severity": "Action",
                "title": f"{red['total_matching']} Pending Redistribution Transfer(s)",
                "summary": (
                    f"Move {int(top_red['quantity'])} {top_red['unit']} of {top_red['medicine_name']} "
                    f"({top_red['donor_facility_code']} → {top_red['recipient_facility_code']}, {format_inr(top_red['transport_cost_inr'])})."
                ),
                "action_label": "Review Transfer",
                "to": f"/redistribution?proposalId={top_red['proposal_id']}",
                "ask_prompt": f"Is transferring {top_red['medicine_name']} from {top_red['donor_facility_code']} to {top_red['recipient_facility_code']} safe and how much does it cost?",
            }
        )
        suggestions.append("Which facility has safely transferable surplus right now?")
        suggestions.append(f"How much would transferring {top_red['medicine_name']} cost and what impact will it produce?")

    if proc["recommendations"]:
        top_po = proc["recommendations"][0]
        alerts.append(
            {
                "id": "insight-procurement",
                "type": "procurement",
                "severity": top_po["urgency"],
                "title": f"{proc['summary']['total_recommendations']} Procurement Recommendation(s)",
                "summary": (
                    f"Total {format_inr(proc['summary']['total_estimated_cost'])} after "
                    f"{int(proc['summary']['redistribution_savings_units'])} units offset by redistribution."
                ),
                "action_label": "Review Procurement",
                "to": f"/procurement?facilityId={top_po['facility_id']}&medicineId={top_po['medicine_id']}",
                "ask_prompt": "What medicines should we procure this week after redistribution offsets?",
            }
        )
        suggestions.append("What medicines should we procure this week?")

    # Include any newly added medicine dynamically in suggestions!
    with db.read_cursor() as cur:
        cur.execute(
            "SELECT name FROM medicines WHERE session_id = ? AND is_archived = 0 ORDER BY id DESC LIMIT 1",
            (session["id"],),
        )
        custom_med = cur.fetchone()
    if custom_med:
        suggestions.append(f"What is the current stock status and forecast for {custom_med['name']}?")

    if active_scenario:
        suggestions.append("What changed under the active scenario simulation?")
    else:
        suggestions.append("What happens if medicine demand doubles?")

    if movs["movements"]:
        suggestions.append("What were the most recent stock adjustments or movements?")
    else:
        suggestions.append("Which hospital is facing the highest shortage risk?")

    # Keep concise distinct suggestions (up to 7)
    dedup_sug = list(dict.fromkeys(suggestions))[:7]

    return {
        "active_scenario": active_scenario,
        "alerts": alerts,
        "suggested_questions": dedup_sug,
        "last_checked": date.today().isoformat(),
    }
