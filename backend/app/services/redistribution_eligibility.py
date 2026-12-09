"""Batch-level redistribution eligibility assessment and diagnostic explanations."""

from __future__ import annotations

from datetime import date
from typing import Any

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.redistribution_validation import (
    handling_restriction_for,
    validate_transfer_constraints,
)
from app.utils.formatters import floor_package_quantity


def _evaluate_recipient_candidates(
    *,
    batch: dict[str, Any],
    donor_forecast: dict[str, Any],
    med_forecasts: list[dict[str, Any]],
    lanes_map: dict[tuple[str, str], dict[str, Any]],
    scenario: dict[str, Any],
    today: date,
    days_until_expiry: int,
    unused_qty: float,
    transferable_surplus_qty: float,
    available_qty: float,
    unit: str,
    unit_cost: float,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    eligible_recipients: list[dict[str, Any]] = []
    failed_candidates: list[dict[str, Any]] = []
    if unused_qty < 1.0 or transferable_surplus_qty < 1.0:
        return eligible_recipients, failed_candidates

    for rec in med_forecasts:
        if rec["facility_id"] == donor_forecast["facility_id"]:
            continue
        lane = lanes_map.get((donor_forecast["facility_id"], rec["facility_id"]))
        if rec["predicted_daily_demand"] <= 0.0:
            failed_candidates.append({"facility_name": rec["facility_name"], "reason": "No eligible recipient facility (0/day local demand)"})
            continue
        max_rec_cons = floor_package_quantity(rec["predicted_daily_demand"] * max(1, days_until_expiry - 1), unit)
        qty = floor_package_quantity(min(unused_qty, transferable_surplus_qty, available_qty, max_rec_cons), unit)
        if qty < 1.0:
            failed_candidates.append({"facility_name": rec["facility_name"], "reason": "Recipient consumption before expiry is below 1 whole unit"})
            continue

        passed, checks = validate_transfer_constraints(
            donor_forecast=donor_forecast,
            recipient_forecast=rec,
            batch=batch,
            lane=lane,
            transfer_qty=qty,
            scenario=scenario,
            today=today,
        )
        if passed:
            eligible_recipients.append(
                {
                    "facility_id": rec["facility_id"],
                    "facility_code": rec["facility_code"],
                    "facility_name": rec["facility_name"],
                    "recipient_daily_demand": rec["predicted_daily_demand"],
                    "consumable_before_expiry": max_rec_cons,
                    "max_transfer_qty": qty,
                    "transit_hours": float(lane["transit_hours"]) if lane else 4.0,
                    "transport_cost_inr": float(lane["cost_per_shipment"]) if lane else 1450.0,
                    "expected_wastage_saved_inr": round(qty * unit_cost, 2),
                }
            )
        else:
            failed_rules = [c for c in checks if not c["passed"]]
            failed_candidates.append(
                {
                    "facility_name": rec["facility_name"],
                    "reason": "; ".join(f"{c['label']}: {c['detail']}" for c in failed_rules),
                    "rules": [c["rule"] for c in failed_rules],
                }
            )
    eligible_recipients.sort(key=lambda r: (-r["max_transfer_qty"], r["transport_cost_inr"]))
    return eligible_recipients, failed_candidates


def _diagnose_batch_ineligibility(
    *,
    batch: dict[str, Any],
    unit: str,
    on_hand: float,
    available_qty: float,
    unused_qty: float,
    transferable_surplus_qty: float,
    donor_usable: float,
    donor_daily: float,
    donor_min_buffer: float,
    in_transit_qty: float,
    approved_reserved_qty: float,
    handling_restriction: str | None,
    failed_candidates: list[dict[str, Any]],
) -> tuple[str, list[str]]:
    failed_rules_flat = {r for fc in failed_candidates for r in fc.get("rules", [])}
    if in_transit_qty > 0:
        return (
            f"Allocated to In-Transit Transfer ({int(in_transit_qty)} {unit} dispatched)",
            [
                f"{int(in_transit_qty)} {unit} from batch {batch['batch_number']} are already In Transit (reserved out of {int(on_hand)} {unit} on hand).",
                f"Remaining unreserved batch stock ({int(available_qty)} {unit}) has {round(unused_qty, 2)} {unit} predicted unused; 0 additional {unit} remain transferable.",
            ],
        )
    if approved_reserved_qty > 0:
        return (
            f"Reserved for Approved Transfer ({int(approved_reserved_qty)} {unit} reserved)",
            [
                f"{int(approved_reserved_qty)} {unit} from batch {batch['batch_number']} are reserved for an approved simulated transfer.",
                f"Remaining unreserved stock ({int(available_qty)} {unit}) leaves 0 additional transferable {unit}.",
            ],
        )
    if unused_qty < 1.0:
        return (
            "Expected to be consumed before expiry",
            ["Expected to be consumed before expiry", f"Local demand ({donor_daily}/day) absorbs batch before {batch['expiry_date']}."],
        )
    if transferable_surplus_qty < 1.0:
        return (
            "Insufficient donor surplus",
            [
                "Insufficient donor surplus",
                f"Usable stock ({donor_usable:g} {unit}) is within the required donor safety buffer ({donor_min_buffer:g} {unit}).",
            ],
        )
    if "storage_compatibility" in failed_rules_flat:
        return (
            "Storage or handling restriction",
            ["Storage or handling restriction"]
            + ([handling_restriction] if handling_restriction else ["No certified storage-compatible route available."]),
        )
    if "transport_lane" in failed_rules_flat or "arrival_before_stockout" in failed_rules_flat:
        return (
            "Transportation constraint failed",
            ["Transportation constraint failed", "Required transport lane is disrupted, capped, or misses arrival window."],
        )
    return (
        "No eligible recipient facility",
        ["No eligible recipient facility", "No partner site can safely absorb additional stock before expiry."],
    )


def evaluate_batch_against_network(
    *,
    batch: dict[str, Any],
    donor_forecast: dict[str, Any],
    med_forecasts: list[dict[str, Any]],
    lanes_map: dict[tuple[str, str], dict[str, Any]],
    scenario: dict[str, Any],
    today: date,
    days_until_expiry: int,
    expected_consumed: float,
    unused_qty: float,
    matching_proposal_ids: list[str] | None = None,
    batch_allocation: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Evaluate real backend redistribution eligibility and detailed constraint reasons for one batch."""
    unit = donor_forecast["unit"]
    storage_req = donor_forecast.get("storage_requirement") or batch.get("storage_condition") or "ambient"
    handling_restriction = handling_restriction_for(storage_req)
    unit_cost = float(batch["unit_cost"])

    on_hand = float(batch["quantity_on_hand"])
    reserved = float(batch.get("quantity_reserved") or 0.0)
    available_qty = 0.0 if days_until_expiry < 0 else max(0.0, on_hand - reserved)

    alloc = batch_allocation or {}
    in_transit_qty = float(alloc.get("in_transit", 0.0))
    approved_reserved_qty = float(alloc.get("approved_reserved", 0.0))

    donor_usable = float(donor_forecast["usable_stock"])
    donor_daily = float(donor_forecast["predicted_daily_demand"])
    donor_safety = float(donor_forecast["safety_stock"])
    donor_min_buffer = round(max(donor_safety, donor_daily * 7.0), 2)
    transferable_surplus_qty = floor_package_quantity(min(available_qty, max(0.0, donor_usable - donor_min_buffer)), unit)

    base = {
        "batch_id": batch["id"] if "id" in batch else batch["batch_id"],
        "batch_number": batch["batch_number"],
        "medicine_id": donor_forecast["medicine_id"],
        "medicine_name": donor_forecast["medicine_name"],
        "strength": donor_forecast["strength"],
        "unit": unit,
        "facility_id": donor_forecast["facility_id"],
        "facility_code": donor_forecast["facility_code"],
        "facility_name": donor_forecast["facility_name"],
        "expiry_date": batch["expiry_date"],
        "days_until_expiry": days_until_expiry,
        "remaining_quantity": round(on_hand, 2),
        "available_quantity": round(available_qty, 2),
        "batch_on_hand_qty": round(on_hand, 2),
        "batch_reserved_qty": round(reserved, 2),
        "batch_unreserved_qty": round(available_qty, 2),
        "batch_approved_reserved_qty": round(approved_reserved_qty, 2),
        "batch_in_transit_qty": round(in_transit_qty, 2),
        "batch_proposed_qty": round(float(alloc.get("proposed", 0.0)), 2),
        "batch_completed_qty": round(float(alloc.get("completed", 0.0)), 2),
        "expected_consumption_before_expiry": round(expected_consumed, 2),
        "estimated_unused_quantity": round(on_hand if days_until_expiry < 0 else unused_qty, 2),
        "potential_wastage_value": round((on_hand if days_until_expiry < 0 else unused_qty) * unit_cost, 2),
        "donor_usable_stock": round(donor_usable, 2),
        "donor_safety_stock": round(donor_safety, 2),
        "donor_min_buffer": donor_min_buffer,
        "donor_daily_demand": round(donor_daily, 2),
        "transferable_surplus_qty": transferable_surplus_qty,
        "storage_requirement": storage_req,
        "handling_restriction": handling_restriction,
        "matching_proposal_ids": matching_proposal_ids or [],
    }

    if days_until_expiry < 0:
        return {
            **base,
            "redistribution_eligible": False,
            "eligible_redistribution_qty": 0.0,
            "eligible_wastage_savings_inr": 0.0,
            "best_recipient_name": None,
            "eligible_recipients": [],
            "failed_candidates": [],
            "eligibility_status": "Batch already expired",
            "eligibility_reasons": [
                "Batch already expired",
                "Expired stock is quarantined and excluded from usable inventory and transfers.",
            ],
            "alternative_actions": [
                "Quarantine and log safe disposal in Medicine Inventory.",
                "Review replenishment or redistribution if replacement stock is needed.",
            ],
        }

    if days_until_expiry < 3:
        return {
            **base,
            "redistribution_eligible": False,
            "eligible_redistribution_qty": 0.0,
            "eligible_wastage_savings_inr": 0.0,
            "best_recipient_name": None,
            "eligible_recipients": [],
            "failed_candidates": [],
            "eligibility_status": "Insufficient remaining shelf life",
            "eligibility_reasons": [
                "Insufficient remaining shelf life",
                f"Only {days_until_expiry} day(s) remain before expiry (minimum 3 days required for safe transit and dispensing).",
            ],
            "alternative_actions": [f"Prioritize immediate local FEFO dispensing at {donor_forecast['facility_name']}."],
        }

    eligible_recipients, failed_candidates = _evaluate_recipient_candidates(
        batch=batch,
        donor_forecast=donor_forecast,
        med_forecasts=med_forecasts,
        lanes_map=lanes_map,
        scenario=scenario,
        today=today,
        days_until_expiry=days_until_expiry,
        unused_qty=unused_qty,
        transferable_surplus_qty=transferable_surplus_qty,
        available_qty=available_qty,
        unit=unit,
        unit_cost=unit_cost,
    )
    if eligible_recipients:
        best = eligible_recipients[0]
        elig_reasons = ["Eligible redistribution opportunity"]
        if handling_restriction:
            elig_reasons.append(handling_restriction)
        return {
            **base,
            "redistribution_eligible": True,
            "eligible_redistribution_qty": best["max_transfer_qty"],
            "eligible_wastage_savings_inr": best["expected_wastage_saved_inr"],
            "best_recipient_name": best["facility_name"],
            "eligible_recipients": eligible_recipients,
            "failed_candidates": failed_candidates[:3],
            "eligibility_status": "Eligible redistribution opportunity",
            "eligibility_reasons": elig_reasons,
            "alternative_actions": [],
        }

    status, reasons = _diagnose_batch_ineligibility(
        batch=batch,
        unit=unit,
        on_hand=on_hand,
        available_qty=available_qty,
        unused_qty=unused_qty,
        transferable_surplus_qty=transferable_surplus_qty,
        donor_usable=donor_usable,
        donor_daily=donor_daily,
        donor_min_buffer=donor_min_buffer,
        in_transit_qty=in_transit_qty,
        approved_reserved_qty=approved_reserved_qty,
        handling_restriction=handling_restriction,
        failed_candidates=failed_candidates,
    )
    return {
        **base,
        "redistribution_eligible": False,
        "eligible_redistribution_qty": 0.0,
        "eligible_wastage_savings_inr": 0.0,
        "best_recipient_name": None,
        "eligible_recipients": [],
        "failed_candidates": failed_candidates[:4],
        "eligibility_status": status,
        "eligibility_reasons": reasons,
        "alternative_actions": [
            f"Prioritize local FEFO dispensing at {donor_forecast['facility_name']}.",
            "Review active Scenario Simulator lane blocks or adjust batch inventory if needed.",
        ],
    }


def compute_target_batch_fefo(
    pair_batches: list[dict[str, Any]],
    target: dict[str, Any],
    daily: float,
    today: date,
    scenario: dict[str, Any],
) -> tuple[int, float, float]:
    """Simulate FEFO local consumption up to the target batch."""
    consumed_cursor = 0.0
    exp_days = (date.fromisoformat(target["expiry_date"]) - today).days
    near_exp_override = scenario.get("near_expiry_days_override")

    for idx, b in enumerate(pair_batches):
        d_left = (date.fromisoformat(b["expiry_date"]) - today).days
        if near_exp_override is not None and idx == 0 and d_left > int(near_exp_override):
            d_left = int(near_exp_override)
        if d_left < 0:
            if b["id"] == target["id"]:
                return d_left, 0.0, 0.0
            continue
        avail = max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
        eff_days = max(0.0, float(d_left) - consumed_cursor)
        local_cons = min(avail, daily * eff_days)
        if daily > 0:
            consumed_cursor += avail / daily
        if b["id"] == target["id"]:
            return d_left, local_cons, max(0.0, avail - local_cons)
    return exp_days, 0.0, 0.0


def assess_batch_redistribution_eligibility_with_proposals(
    session: dict[str, Any],
    *,
    all_proposals: list[dict[str, Any]],
    batch_id: str | None = None,
    medicine_id: str | None = None,
    donor_facility_id: str | None = None,
) -> dict[str, Any] | None:
    """Assess single batch or medicine-facility redistribution eligibility against live DB constraints."""
    if not batch_id and not (medicine_id and donor_facility_id):
        return None
    session_id = session["id"]
    scenario = session.get("active_scenario") or {}
    today = date.today()
    forecasts = compute_session_forecasts(session, horizon_days=30)
    f_map = {(f["facility_id"], f["medicine_id"]): f for f in forecasts}
    by_med: dict[str, list[dict[str, Any]]] = {}
    for f in forecasts:
        by_med.setdefault(f["medicine_id"], []).append(f)

    with db.read_cursor() as cur:
        if batch_id:
            cur.execute("SELECT * FROM medicine_batches WHERE id = ? AND session_id = ?", (batch_id, session_id))
            target = cur.fetchone()
        else:
            cur.execute(
                """
                SELECT * FROM medicine_batches
                WHERE session_id = ? AND facility_id = ? AND medicine_id = ? AND quantity_on_hand > 0
                ORDER BY expiry_date ASC LIMIT 1
                """,
                (session_id, donor_facility_id, medicine_id),
            )
            target = cur.fetchone()
        if not target:
            return {
                "found": False,
                "eligibility_status": "Invalid or missing batch identifier",
                "eligibility_reasons": ["Specified batch or facility-medicine record does not exist in this session."],
                "redistribution_eligible": False,
                "eligible_redistribution_qty": 0.0,
                "eligible_recipients": [],
                "alternative_actions": ["Return to Expiry Intelligence or Medicine Inventory to select an active batch."],
            }

        cur.execute(
            """
            SELECT * FROM medicine_batches
            WHERE session_id = ? AND facility_id = ? AND medicine_id = ? AND quantity_on_hand > 0
            ORDER BY expiry_date ASC
            """,
            (session_id, target["facility_id"], target["medicine_id"]),
        )
        pair_batches = cur.fetchall()
        cur.execute("SELECT * FROM transportation_constraints WHERE dataset_mode = ?", (session["dataset_mode"],))
        lanes_map = {(lane["from_facility_id"], lane["to_facility_id"]): lane for lane in cur.fetchall()}

    don_f = f_map.get((target["facility_id"], target["medicine_id"]))
    if not don_f:
        return None

    exp_days, exp_cons, unused = compute_target_batch_fefo(
        pair_batches, target, float(don_f["predicted_daily_demand"]), today, scenario
    )
    matching_ids = [
        p["id"]
        for p in all_proposals
        if p["batch_id"] == target["id"] and p["status"] in ("proposed", "approved_reserved", "in_transit")
    ]
    alloc_summary = {"proposed": 0.0, "approved_reserved": 0.0, "in_transit": 0.0, "completed": 0.0}
    for p in all_proposals:
        if p["batch_id"] == target["id"] and p["status"] in alloc_summary:
            alloc_summary[p["status"]] += float(p["quantity"])

    res = evaluate_batch_against_network(
        batch=target,
        donor_forecast=don_f,
        med_forecasts=by_med.get(target["medicine_id"], []),
        lanes_map=lanes_map,
        scenario=scenario,
        today=today,
        days_until_expiry=exp_days,
        expected_consumed=exp_cons,
        unused_qty=unused,
        matching_proposal_ids=matching_ids,
        batch_allocation=alloc_summary,
    )
    res["found"] = True
    return res
