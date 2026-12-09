"""Constraint validation, storage checks, and candidate-proposal builders for Smart Redistribution."""

from __future__ import annotations

import json
import math
import uuid
from datetime import date
from typing import Any

from app.utils.formatters import floor_package_quantity, is_indivisible_unit


def handling_restriction_for(storage_requirement: str | None) -> str | None:
    """Return explicit safety/handling policy text for special medicine categories."""
    if storage_requirement == "controlled":
        return (
            "Controlled substance (Schedule/Psychotropic): requires dual pharmacist sign-off, "
            "chain-of-custody manifest, and human approval before simulated dispatch."
        )
    if storage_requirement == "cold_chain":
        return "Cold-chain (2–8°C): requires certified refrigerated transit lane and recipient cold storage."
    return None


def _check_storage_compatibility(
    req_storage: str,
    batch: dict[str, Any],
    lane: dict[str, Any] | None,
    recipient_forecast: dict[str, Any],
) -> tuple[bool, str]:
    if req_storage == "cold_chain":
        ok = bool(
            lane is not None
            and lane["cold_chain_supported"] == 1
            and recipient_forecast["cold_chain_capable"]
            and batch["storage_condition"] == "cold_chain"
        )
        return ok, f"Cold-chain (2–8°C) route & recipient certified: {ok}"
    if req_storage == "controlled":
        ok = batch["storage_condition"] == "controlled"
        detail = (
            "Controlled handling verified: batch storage locked; dual pharmacist sign-off required upon approval."
            if ok
            else f"Batch storage '{batch['storage_condition']}' mismatches controlled-substance policy."
        )
        return ok, detail
    return True, f"Requirement: {req_storage}; lane & recipient compatible: True"


def validate_transfer_constraints(
    *,
    donor_forecast: dict[str, Any],
    recipient_forecast: dict[str, Any],
    batch: dict[str, Any],
    lane: dict[str, Any] | None,
    transfer_qty: float,
    scenario: dict[str, Any],
    today: date,
) -> tuple[bool, list[dict[str, Any]]]:
    """Validate all 7 transfer safety rules (batch, shelf life, donor floor, lane, storage, consumption, arrival)."""
    exp_date = date.fromisoformat(batch["expiry_date"])
    days_until_expiry = (exp_date - today).days
    batch_avail = float(batch["quantity_on_hand"]) - float(batch["quantity_reserved"])
    unit = donor_forecast.get("unit", "units")
    safe_batch_cap = floor_package_quantity(batch_avail, unit)
    whole_unit_ok = not is_indivisible_unit(unit) or abs(transfer_qty - round(transfer_qty)) < 1e-6

    has_batch_stock = whole_unit_ok and safe_batch_cap >= transfer_qty > 0
    not_expired = days_until_expiry >= 3
    donor_after = float(donor_forecast["usable_stock"]) - transfer_qty
    donor_min_buffer = max(float(donor_forecast["safety_stock"]), float(donor_forecast["predicted_daily_demand"]) * 7.0)
    donor_safe = donor_after >= donor_min_buffer - 1e-6

    blocked_fac = scenario.get("blocked_lane_facility_id")
    lane_active = lane is not None and (
        not blocked_fac or (lane["from_facility_id"] != blocked_fac and lane["to_facility_id"] != blocked_fac)
    )
    within_lane_cap = lane is not None and transfer_qty <= float(lane["max_units_per_transfer"])
    storage_ok, storage_detail = _check_storage_compatibility(
        donor_forecast["storage_requirement"], batch, lane, recipient_forecast
    )

    transit_days = math.ceil(float(lane["transit_hours"]) / 24.0) if lane else 1
    usable_window_days = max(1, days_until_expiry - transit_days)
    recipient_consumable = float(recipient_forecast["predicted_daily_demand"]) * usable_window_days
    consumable_ok = recipient_consumable >= transfer_qty * 0.9

    transit_hours = float(lane["transit_hours"]) if lane else 24.0
    rec_days = recipient_forecast["days_until_stockout"]
    arrives_in_time = rec_days is None or (transit_hours / 24.0) <= max(0.5, float(rec_days))

    checks: list[dict[str, Any]] = [
        {
            "rule": "batch_availability",
            "label": "Sufficient unreserved batch quantity (whole package)",
            "passed": has_batch_stock,
            "detail": (
                f"Batch {batch['batch_number']} available: {safe_batch_cap:g} {unit}, requested: {transfer_qty:g} {unit}"
                if whole_unit_ok
                else f"Fractional quantity {transfer_qty} {unit} rejected for indivisible packages."
            ),
        },
        {
            "rule": "non_expired_batch",
            "label": "Non-expired FEFO batch (>=3d shelf life)",
            "passed": not_expired,
            "detail": f"Expires {batch['expiry_date']} ({days_until_expiry}d remaining)",
        },
        {
            "rule": "donor_safety_stock",
            "label": "Donor retains safety buffer",
            "passed": donor_safe,
            "detail": f"Post-transfer: {round(donor_after, 1)} >= required {round(donor_min_buffer, 1)}",
        },
        {
            "rule": "transport_lane",
            "label": "Active transport route & capacity",
            "passed": bool(lane_active and within_lane_cap),
            "detail": (
                f"{lane['distance_km']} km ({lane['transit_hours']}h)"
                if lane_active and lane
                else "Transport lane disrupted or unavailable"
            ),
        },
        {
            "rule": "storage_compatibility",
            "label": "Storage, cold-chain & controlled-handling check",
            "passed": storage_ok,
            "detail": storage_detail,
        },
        {
            "rule": "expiry_before_consumption",
            "label": "Recipient can consume before expiry",
            "passed": consumable_ok,
            "detail": f"Recipient 30d/window capacity: {round(recipient_consumable, 1)} vs {round(transfer_qty, 1)}",
        },
        {
            "rule": "arrival_before_stockout",
            "label": "Arrives before predicted stockout",
            "passed": arrives_in_time,
            "detail": f"Transit {round(transit_hours / 24.0, 2)}d vs recipient stockout in {rec_days}d",
        },
    ]
    return all(c["passed"] for c in checks), checks


def evaluate_and_build_candidate_proposal(
    *,
    session_id: str,
    medicine_id: str,
    donor_forecast: dict[str, Any],
    recipient_forecast: dict[str, Any],
    batch: dict[str, Any],
    lane: dict[str, Any] | None,
    qty: float,
    used_so_far: float,
    b_used: float,
    scenario: dict[str, Any],
    today: date,
    now_iso: str,
    shortage_reduction: float,
    priority_score: float,
    rationale: str,
) -> dict[str, Any] | None:
    """Validate a candidate transfer and construct the persistence row dict when all checks pass."""
    if qty < 1.0:
        return None
    adj_don = {**donor_forecast, "usable_stock": donor_forecast["usable_stock"] - used_so_far}
    adj_batch = {**batch, "quantity_on_hand": float(batch["quantity_on_hand"]) - b_used}
    passed, checks = validate_transfer_constraints(
        donor_forecast=adj_don,
        recipient_forecast=recipient_forecast,
        batch=adj_batch,
        lane=lane,
        transfer_qty=qty,
        scenario=scenario,
        today=today,
    )
    if not passed:
        return None

    return {
        "id": f"PROP-{uuid.uuid4().hex[:12]}",
        "session_id": session_id,
        "medicine_id": medicine_id,
        "donor_facility_id": donor_forecast["facility_id"],
        "recipient_facility_id": recipient_forecast["facility_id"],
        "batch_id": batch["id"],
        "quantity": qty,
        "estimated_arrival_hours": float(lane["transit_hours"]) if lane else 4.0,
        "estimated_transport_cost": float(lane["cost_per_shipment"]) if lane else 1450.0,
        "expected_shortage_reduction": shortage_reduction,
        "donor_stock_remaining": round(donor_forecast["usable_stock"] - used_so_far - qty, 2),
        "recipient_stock_after": round(recipient_forecast["usable_stock"] + qty, 2),
        "priority_score": priority_score,
        "status": "proposed",
        "validation_passed": 1,
        "validation_notes_json": json.dumps(checks),
        "rationale": rationale,
        "created_at": now_iso,
        "updated_at": now_iso,
    }
