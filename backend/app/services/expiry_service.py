"""Medicine Expiry Intelligence service following FEFO principles."""

from __future__ import annotations

import json
from datetime import date
from typing import Any

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.redistribution_service import evaluate_batch_against_network
from app.services.session_service import get_cached_value, set_cached_value
from app.utils.formatters import format_inr


def compute_expiry_intelligence(
    session: dict[str, Any],
    window_days: int = 60,
    facility_id: str | None = None,
) -> dict[str, Any]:
    """Identify near-expiry and expired batches, wastage value, and redistribution eligibility."""
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    scenario_obj = session.get("active_scenario") or {}
    scen_sig = json.dumps(scenario_obj, sort_keys=True) if scenario_obj else "base"
    cache_key = f"expiry:{window_days}:{facility_id or 'all'}:{scen_sig}"
    cached = get_cached_value(session_id, cache_key)
    if cached is not None:
        return cached

    forecasts = compute_session_forecasts(session, horizon_days=30)
    forecast_by_pair: dict[tuple[str, str], dict[str, Any]] = {
        (f["facility_id"], f["medicine_id"]): f for f in forecasts
    }
    by_med: dict[str, list[dict[str, Any]]] = {}
    for f in forecasts:
        by_med.setdefault(f["medicine_id"], []).append(f)

    scenario = session.get("active_scenario") or {}
    near_exp_override = scenario.get("near_expiry_days_override")
    target_fac = scenario.get("facility_id")
    target_med = scenario.get("medicine_id")

    today = date.today()
    with db.read_cursor() as cur:
        batch_select = """
            SELECT
                b.id AS batch_id, b.facility_id, b.medicine_id, b.batch_number,
                b.quantity_on_hand, b.quantity_reserved, b.expiry_date, b.received_date,
                b.storage_condition, b.unit_cost,
                f.name AS facility_name, f.code AS facility_code,
                m.name AS medicine_name, m.code AS medicine_code, m.formulation,
                m.strength, m.unit, m.storage_requirement
            FROM medicine_batches b
            JOIN facilities f ON f.id = b.facility_id
            JOIN medicines m ON m.id = b.medicine_id
        """
        if facility_id:
            cur.execute(
                batch_select + " WHERE b.session_id = ? AND b.quantity_on_hand > 0 AND b.facility_id = ? ORDER BY b.expiry_date ASC",
                (session_id, facility_id),
            )
        else:
            cur.execute(
                batch_select + " WHERE b.session_id = ? AND b.quantity_on_hand > 0 ORDER BY b.expiry_date ASC",
                (session_id,),
            )
        batch_rows = cur.fetchall()

        cur.execute("SELECT * FROM transportation_constraints WHERE dataset_mode = ?", (dataset_mode,))
        lanes_map = {(lane["from_facility_id"], lane["to_facility_id"]): lane for lane in cur.fetchall()}

        cur.execute(
            """
            SELECT id, batch_id, status, quantity FROM redistribution_proposals
            WHERE session_id = ? AND status IN ('proposed', 'approved_reserved', 'in_transit', 'completed')
            """,
            (session_id,),
        )
        prop_by_batch: dict[str, list[str]] = {}
        alloc_by_batch: dict[str, dict[str, float]] = {}
        for pr in cur.fetchall():
            bid = pr["batch_id"]
            if pr["status"] in ("proposed", "approved_reserved", "in_transit"):
                prop_by_batch.setdefault(bid, []).append(pr["id"])
            ab = alloc_by_batch.setdefault(
                bid, {"proposed": 0.0, "approved_reserved": 0.0, "in_transit": 0.0, "completed": 0.0}
            )
            if pr["status"] in ab:
                ab[pr["status"]] += float(pr["quantity"])

    # Track cumulative FEFO consumption across batches of the same (facility, medicine)
    batches_grouped: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for b in batch_rows:
        batches_grouped.setdefault((b["facility_id"], b["medicine_id"]), []).append(b)

    items: list[dict[str, Any]] = []
    near_expiry_count = 0
    expired_count = 0
    total_wastage_value = 0.0
    total_eligible_qty = 0.0
    total_eligible_savings_inr = 0.0
    eligible_by_unit: dict[str, float] = {}

    for pair, pair_batches in batches_grouped.items():
        fid, mid = pair
        don_f = forecast_by_pair.get(pair)
        if not don_f:
            continue
        daily_demand = float(don_f["predicted_daily_demand"])
        consumed_cursor_days = 0.0

        # Sort strictly FEFO
        pair_batches.sort(key=lambda x: x["expiry_date"])

        for idx, b in enumerate(pair_batches):
            exp_date = date.fromisoformat(b["expiry_date"])
            days_until_expiry = (exp_date - today).days

            if (
                near_exp_override is not None
                and idx == 0
                and days_until_expiry > int(near_exp_override)
                and (not target_fac or target_fac == fid)
                and (not target_med or target_med == mid)
            ):
                days_until_expiry = int(near_exp_override)

            on_hand = float(b["quantity_on_hand"])
            reserved = float(b["quantity_reserved"])
            available_qty = max(0.0, on_hand - reserved)

            if days_until_expiry < 0:
                expired_count += 1
                eval_res = evaluate_batch_against_network(
                    batch=b,
                    donor_forecast=don_f,
                    med_forecasts=by_med.get(mid, []),
                    lanes_map=lanes_map,
                    scenario=scenario,
                    today=today,
                    days_until_expiry=days_until_expiry,
                    expected_consumed=0.0,
                    unused_qty=on_hand,
                    matching_proposal_ids=prop_by_batch.get(b["batch_id"], []),
                    batch_allocation=alloc_by_batch.get(b["batch_id"]),
                )
                total_wastage_value += eval_res["potential_wastage_value"]
                items.append(
                    {
                        **eval_res,
                        "unit_cost": float(b["unit_cost"]),
                        "formulation": b["formulation"],
                        "medicine_code": b["medicine_code"],
                        "storage_condition": b["storage_condition"],
                        "expiry_risk": "Expired",
                        "recommended_action": "Quarantine & dispose safely (never transfer expired stock)",
                        "explanation": "Batch has already passed expiry date and is excluded from usable inventory.",
                    }
                )
                continue

            # Compute consumption remaining window after earlier FEFO batches
            effective_days = max(0.0, float(days_until_expiry) - consumed_cursor_days)
            expected_consumed = round(min(available_qty, daily_demand * effective_days), 2)
            if daily_demand > 0:
                consumed_cursor_days += available_qty / daily_demand

            unused_qty = round(max(0.0, available_qty - expected_consumed), 2)
            wastage_val = round(unused_qty * float(b["unit_cost"]), 2)

            if days_until_expiry <= window_days:
                if days_until_expiry <= 14 or (unused_qty > 0 and days_until_expiry <= 30):
                    expiry_risk = "Critical"
                elif days_until_expiry <= 30 or unused_qty > 0:
                    expiry_risk = "Warning"
                else:
                    expiry_risk = "Monitor"

                if days_until_expiry <= 45:
                    near_expiry_count += 1
                total_wastage_value += wastage_val

                eval_res = evaluate_batch_against_network(
                    batch=b,
                    donor_forecast=don_f,
                    med_forecasts=by_med.get(mid, []),
                    lanes_map=lanes_map,
                    scenario=scenario,
                    today=today,
                    days_until_expiry=days_until_expiry,
                    expected_consumed=expected_consumed,
                    unused_qty=unused_qty,
                    matching_proposal_ids=prop_by_batch.get(b["batch_id"], []),
                    batch_allocation=alloc_by_batch.get(b["batch_id"]),
                )

                eligible = eval_res["redistribution_eligible"]
                eligible_qty = eval_res["eligible_redistribution_qty"]
                if eligible:
                    total_eligible_qty += eligible_qty
                    total_eligible_savings_inr += eval_res["eligible_wastage_savings_inr"]
                    eligible_by_unit[b["unit"]] = eligible_by_unit.get(b["unit"], 0.0) + eligible_qty

                action = (
                    f"Redistribute up to {int(eligible_qty)} {b['unit']} via FEFO transfer"
                    if eligible
                    else (
                        f"Not eligible: {eval_res['eligibility_status']}"
                        if unused_qty >= 1.0
                        else "Monitor local FEFO consumption pace"
                    )
                )
                explanation = (
                    f"Expires in {days_until_expiry}d. At {daily_demand} {b['unit']}/day local demand, "
                    f"~{unused_qty} {b['unit']} ({format_inr(wastage_val)}) is predicted unused before expiry."
                )

                items.append(
                    {
                        **eval_res,
                        "unit_cost": float(b["unit_cost"]),
                        "formulation": b["formulation"],
                        "medicine_code": b["medicine_code"],
                        "storage_condition": b["storage_condition"],
                        "expiry_risk": expiry_risk,
                        "recommended_action": action,
                        "explanation": explanation,
                    }
                )

    risk_rank = {"Expired": 0, "Critical": 1, "Warning": 2, "Monitor": 3}
    items.sort(key=lambda x: (risk_rank.get(x["expiry_risk"], 9), x["days_until_expiry"]))

    payload = {
        "summary": {
            "near_expiry_batches": near_expiry_count,
            "expired_batches": expired_count,
            "total_potential_wastage_value": round(total_wastage_value, 2),
            "eligible_redistribution_units": round(total_eligible_qty, 0),
            "eligible_wastage_savings_inr": round(total_eligible_savings_inr, 2),
            "eligible_by_unit": [
                {"unit": u, "qty": round(q, 0)} for u, q in sorted(eligible_by_unit.items())
            ],
            "window_days": window_days,
        },
        "batches": items,
    }
    set_cached_value(session_id, cache_key, payload)
    return payload
