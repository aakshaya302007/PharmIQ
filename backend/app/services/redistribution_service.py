"""Smart Resource Redistribution engine and simulated transfer workflow."""

from __future__ import annotations

import json
import math
import uuid
from datetime import UTC, date, datetime
from typing import Any

from fastapi import HTTPException

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.inventory_service import _pair_usable_balance, _record_movement_and_audit
from app.services.session_service import invalidate_session_cache
from app.utils.formatters import floor_package_quantity, format_inr, is_indivisible_unit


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


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _validate_transfer_constraints(
    *,
    donor_forecast: dict[str, Any],
    recipient_forecast: dict[str, Any],
    batch: dict[str, Any],
    lane: dict[str, Any] | None,
    transfer_qty: float,
    scenario: dict[str, Any],
    today: date,
) -> tuple[bool, list[dict[str, Any]]]:
    checks: list[dict[str, Any]] = []

    exp_date = date.fromisoformat(batch["expiry_date"])
    days_until_expiry = (exp_date - today).days
    batch_avail = float(batch["quantity_on_hand"]) - float(batch["quantity_reserved"])
    unit = donor_forecast.get("unit", "units")
    safe_batch_cap = floor_package_quantity(batch_avail, unit)
    whole_unit_ok = not is_indivisible_unit(unit) or abs(transfer_qty - round(transfer_qty)) < 1e-6

    # 1. Batch availability & whole-package integrity
    has_batch_stock = whole_unit_ok and safe_batch_cap >= transfer_qty > 0
    checks.append(
        {
            "rule": "batch_availability",
            "label": "Sufficient unreserved batch quantity (whole package)",
            "passed": has_batch_stock,
            "detail": (
                f"Batch {batch['batch_number']} available: {safe_batch_cap:g} {unit}, requested: {transfer_qty:g} {unit}"
                if whole_unit_ok
                else f"Fractional quantity {transfer_qty} {unit} rejected for indivisible packages."
            ),
        }
    )

    # 2. Not expired & minimum remaining shelf life
    not_expired = days_until_expiry >= 3
    checks.append(
        {
            "rule": "non_expired_batch",
            "label": "Non-expired FEFO batch (>=3d shelf life)",
            "passed": not_expired,
            "detail": f"Expires {batch['expiry_date']} ({days_until_expiry}d remaining)",
        }
    )

    # 3. Donor safety stock preserved
    donor_after = float(donor_forecast["usable_stock"]) - transfer_qty
    donor_min_buffer = max(float(donor_forecast["safety_stock"]), float(donor_forecast["predicted_daily_demand"]) * 7.0)
    donor_safe = donor_after >= donor_min_buffer - 1e-6
    checks.append(
        {
            "rule": "donor_safety_stock",
            "label": "Donor retains safety buffer",
            "passed": donor_safe,
            "detail": f"Post-transfer: {round(donor_after, 1)} >= required {round(donor_min_buffer, 1)}",
        }
    )

    # 4. Lane availability & disruption check
    blocked_fac = scenario.get("blocked_lane_facility_id")
    lane_active = lane is not None and (
        not blocked_fac
        or (
            lane["from_facility_id"] != blocked_fac
            and lane["to_facility_id"] != blocked_fac
        )
    )
    within_lane_cap = lane is not None and transfer_qty <= float(lane["max_units_per_transfer"])
    checks.append(
        {
            "rule": "transport_lane",
            "label": "Active transport route & capacity",
            "passed": bool(lane_active and within_lane_cap),
            "detail": (
                f"{lane['distance_km']} km ({lane['transit_hours']}h)"
                if lane_active and lane
                else "Transport lane disrupted or unavailable"
            ),
        }
    )

    # 5. Cold-chain, storage & controlled handling compatibility
    req_storage = donor_forecast["storage_requirement"]
    if req_storage == "cold_chain":
        storage_ok = bool(
            lane is not None
            and lane["cold_chain_supported"] == 1
            and recipient_forecast["cold_chain_capable"]
            and batch["storage_condition"] == "cold_chain"
        )
        storage_detail = f"Cold-chain (2–8°C) route & recipient certified: {storage_ok}"
    elif req_storage == "controlled":
        storage_ok = batch["storage_condition"] == "controlled"
        storage_detail = (
            "Controlled handling verified: batch storage locked; dual pharmacist sign-off required upon approval."
            if storage_ok
            else f"Batch storage '{batch['storage_condition']}' mismatches controlled-substance policy."
        )
    else:
        storage_ok = True
        storage_detail = f"Requirement: {req_storage}; lane & recipient compatible: True"
    checks.append(
        {
            "rule": "storage_compatibility",
            "label": "Storage, cold-chain & controlled-handling check",
            "passed": storage_ok,
            "detail": storage_detail,
        }
    )

    # 6. Recipient consumes before expiry
    transit_days = math.ceil(float(lane["transit_hours"]) / 24.0) if lane else 1
    usable_window_days = max(1, days_until_expiry - transit_days)
    recipient_consumable = float(recipient_forecast["predicted_daily_demand"]) * usable_window_days
    consumable_ok = recipient_consumable >= transfer_qty * 0.9
    checks.append(
        {
            "rule": "expiry_before_consumption",
            "label": "Recipient can consume before expiry",
            "passed": consumable_ok,
            "detail": f"Recipient 30d/window capacity: {round(recipient_consumable, 1)} vs {round(transfer_qty, 1)}",
        }
    )

    # 7. Arrival before predicted stockout
    transit_hours = float(lane["transit_hours"]) if lane else 24.0
    rec_days = recipient_forecast["days_until_stockout"]
    arrives_in_time = rec_days is None or (transit_hours / 24.0) <= max(0.5, float(rec_days))
    checks.append(
        {
            "rule": "arrival_before_stockout",
            "label": "Arrives before predicted stockout",
            "passed": arrives_in_time,
            "detail": f"Transit {round(transit_hours / 24.0, 2)}d vs recipient stockout in {rec_days}d",
        }
    )

    all_passed = all(c["passed"] for c in checks)
    return all_passed, checks


def sync_redistribution_proposals(session: dict[str, Any], horizon_days: int = 14) -> list[dict[str, Any]]:
    """Compute constraint-validated proposals and reconcile with persisted workflow states."""
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    scenario = session.get("active_scenario") or {}
    today = date.today()
    today_iso = today.isoformat()
    now_iso = _utc_now_iso()

    forecasts = compute_session_forecasts(session, horizon_days=horizon_days)

    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT * FROM medicine_batches
            WHERE session_id = ? AND expiry_date >= ? AND (quantity_on_hand - quantity_reserved) > 0
            ORDER BY expiry_date ASC
            """,
            (session_id, today_iso),
        )
        batch_rows = cur.fetchall()

        cur.execute(
            """
            SELECT * FROM transportation_constraints
            WHERE dataset_mode = ?
            """,
            (dataset_mode,),
        )
        lane_rows = cur.fetchall()

        cur.execute(
            """
            SELECT * FROM redistribution_proposals
            WHERE session_id = ? AND status IN ('approved_reserved', 'in_transit', 'completed', 'rejected', 'cancelled')
            """,
            (session_id,),
        )
        locked_proposals = cur.fetchall()

    lanes_map: dict[tuple[str, str], dict[str, Any]] = {
        (lane["from_facility_id"], lane["to_facility_id"]): lane for lane in lane_rows
    }
    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for b in batch_rows:
        batches_by_pair.setdefault((b["facility_id"], b["medicine_id"]), []).append(b)

    # Track pairs already handled by active/rejected proposals so we don't duplicate
    active_or_rejected_keys = {
        (p["medicine_id"], p["donor_facility_id"], p["recipient_facility_id"])
        for p in locked_proposals
        if p["status"] in ("approved_reserved", "in_transit", "rejected")
    }
    inbound_reserved_by_pair: dict[tuple[str, str], float] = {}
    for p in locked_proposals:
        if p["status"] in ("approved_reserved", "in_transit"):
            key = (p["recipient_facility_id"], p["medicine_id"])
            inbound_reserved_by_pair[key] = inbound_reserved_by_pair.get(key, 0.0) + float(p["quantity"])

    # Group forecasts by medicine_id
    by_med: dict[str, list[dict[str, Any]]] = {}
    for f in forecasts:
        by_med.setdefault(f["medicine_id"], []).append(f)

    generated: list[dict[str, Any]] = []
    # Track remaining donor surplus per (donor_id, med_id) across multiple recipients
    donor_allocated: dict[tuple[str, str], float] = {}
    batch_allocated: dict[str, float] = {}

    for med_id, med_forecasts in by_med.items():
        # Recipients: facilities in Critical/High/Moderate risk or shortage > 0
        recipients = [
            f
            for f in med_forecasts
            if f["predicted_daily_demand"] > 0
            and (
                f["risk_level"] in ("Critical", "High", "Moderate")
                or f["projected_shortage_qty"] > 0
                or f["usable_stock"] < f["safety_stock"]
            )
        ]
        recipients.sort(
            key=lambda r: (
                {"Critical": 0, "High": 1, "Moderate": 2, "Low": 3}.get(r["risk_level"], 9),
                r["days_until_stockout"] if r["days_until_stockout"] is not None else 9999.0,
            )
        )

        # Potential donors: usable stock well above safety stock + 7d demand
        donors = [
            f
            for f in med_forecasts
            if f["usable_stock"] > max(f["safety_stock"], f["predicted_daily_demand"] * 7.0) + 1.0
        ]

        for rec in recipients:
            rec_key = (rec["facility_id"], med_id)
            already_inbound = inbound_reserved_by_pair.get(rec_key, 0.0)
            target_stock = max(
                rec["predicted_daily_demand"] * horizon_days + rec["safety_stock"],
                rec["reorder_point"] * 1.2,
            )
            needed_qty = round(max(0.0, target_stock - rec["usable_stock"] - already_inbound), 0)
            if needed_qty < 1.0:
                continue

            # Rank candidate donors
            best_candidate: dict[str, Any] | None = None
            for don in donors:
                if don["facility_id"] == rec["facility_id"]:
                    continue
                if (med_id, don["facility_id"], rec["facility_id"]) in active_or_rejected_keys:
                    continue

                don_key = (don["facility_id"], med_id)
                used_so_far = donor_allocated.get(don_key, 0.0)
                don_min_keep = max(don["safety_stock"], don["predicted_daily_demand"] * 7.0)
                donor_surplus = max(0.0, don["usable_stock"] - used_so_far - don_min_keep)
                if donor_surplus < 1.0:
                    continue

                lane = lanes_map.get((don["facility_id"], rec["facility_id"]))
                # Pick best FEFO batch from donor
                for batch in batches_by_pair.get(don_key, []):
                    b_used = batch_allocated.get(batch["id"], 0.0)
                    b_avail = float(batch["quantity_on_hand"]) - float(batch["quantity_reserved"]) - b_used
                    if b_avail < 1.0:
                        continue

                    exp_days = (date.fromisoformat(batch["expiry_date"]) - today).days
                    if exp_days < 3:
                        continue

                    max_rec_consumable = floor_package_quantity(
                        rec["predicted_daily_demand"] * max(1, exp_days - 1), rec["unit"]
                    )
                    raw_cap = min(needed_qty, donor_surplus, b_avail, max_rec_consumable)
                    qty = floor_package_quantity(raw_cap, rec["unit"])
                    if qty < 1.0:
                        continue

                    # Adjust copy of donor forecast for remaining usable stock check
                    adj_don = {**don, "usable_stock": don["usable_stock"] - used_so_far}
                    adj_batch = {**batch, "quantity_on_hand": float(batch["quantity_on_hand"]) - b_used}

                    passed, checks = _validate_transfer_constraints(
                        donor_forecast=adj_don,
                        recipient_forecast=rec,
                        batch=adj_batch,
                        lane=lane,
                        transfer_qty=qty,
                        scenario=scenario,
                        today=today,
                    )
                    if not passed:
                        continue

                    shortage_ref = max(rec["projected_shortage_qty"], needed_qty)
                    shortage_reduction = round(min(qty, shortage_ref), 2)
                    # Prioritize near-expiry rescue + high-risk shortage relief + lower transit time
                    urgency_bonus = 40.0 if rec["risk_level"] == "Critical" else (25.0 if rec["risk_level"] == "High" else 10.0)
                    expiry_bonus = max(0.0, (45 - exp_days) * 0.8)
                    transit_penalty = float(lane["transit_hours"]) * 1.5 if lane else 20.0
                    score = round(urgency_bonus + expiry_bonus + min(30.0, shortage_reduction * 0.2) - transit_penalty, 2)

                    if best_candidate is None or score > best_candidate["priority_score"]:
                        best_candidate = {
                            "id": f"PROP-{uuid.uuid4().hex[:12]}",
                            "session_id": session_id,
                            "medicine_id": med_id,
                            "donor_facility_id": don["facility_id"],
                            "recipient_facility_id": rec["facility_id"],
                            "batch_id": batch["id"],
                            "quantity": qty,
                            "estimated_arrival_hours": float(lane["transit_hours"]) if lane else 4.0,
                            "estimated_transport_cost": float(lane["cost_per_shipment"]) if lane else 1450.0,
                            "expected_shortage_reduction": shortage_reduction,
                            "donor_stock_remaining": round(don["usable_stock"] - used_so_far - qty, 2),
                            "recipient_stock_after": round(rec["usable_stock"] + qty, 2),
                            "priority_score": score,
                            "status": "proposed",
                            "validation_passed": 1,
                            "validation_notes_json": json.dumps(checks),
                            "rationale": (
                                f"Transfer {int(qty)} {rec['unit']} of {rec['medicine_name']} from "
                                f"{don['facility_name']} (surplus: {int(donor_surplus)} {rec['unit']}, "
                                f"batch exp {batch['expiry_date']}) to {rec['facility_name']} "
                                f"({rec['risk_level']} risk, {rec['days_until_stockout']}d stock remaining)."
                            ),
                            "created_at": now_iso,
                            "updated_at": now_iso,
                        }
                    break  # FEFO first valid batch from this donor

            if best_candidate is not None:
                don_key = (best_candidate["donor_facility_id"], med_id)
                donor_allocated[don_key] = donor_allocated.get(don_key, 0.0) + best_candidate["quantity"]
                batch_allocated[best_candidate["batch_id"]] = (
                    batch_allocated.get(best_candidate["batch_id"], 0.0) + best_candidate["quantity"]
                )
                generated.append(best_candidate)

    # Pass 2: Expiry-Driven FEFO Rescue Proposals (for near-expiry batches with safely transferable surplus)
    generated_keys = {
        (p["medicine_id"], p["donor_facility_id"], p["recipient_facility_id"]) for p in generated
    }
    med_meta = {f["medicine_id"]: f for f in forecasts}
    fac_lookup = {(f["facility_id"], f["medicine_id"]): f for f in forecasts}
    near_exp_override = scenario.get("near_expiry_days_override")
    target_fac_ov = scenario.get("facility_id")
    target_med_ov = scenario.get("medicine_id")

    for (fid, mid), pair_batches in batches_by_pair.items():
        don = fac_lookup.get((fid, mid))
        if not don:
            continue
        pair_batches_sorted = sorted(pair_batches, key=lambda x: x["expiry_date"])
        consumed_cursor = 0.0
        don_daily = float(don["predicted_daily_demand"])
        for idx, batch in enumerate(pair_batches_sorted):
            exp_days = (date.fromisoformat(batch["expiry_date"]) - today).days
            if (
                near_exp_override is not None
                and idx == 0
                and exp_days > int(near_exp_override)
                and (not target_fac_ov or target_fac_ov == fid)
                and (not target_med_ov or target_med_ov == mid)
            ):
                exp_days = int(near_exp_override)

            b_used = batch_allocated.get(batch["id"], 0.0)
            b_avail = max(0.0, float(batch["quantity_on_hand"]) - float(batch["quantity_reserved"]) - b_used)
            eff_days = max(0.0, float(exp_days) - consumed_cursor)
            expected_local = min(b_avail, don_daily * eff_days)
            if don_daily > 0:
                consumed_cursor += b_avail / don_daily
            unused_qty = max(0.0, b_avail - expected_local)

            if exp_days < 3 or exp_days > 45 or unused_qty < 1.0:
                continue

            used_so_far = donor_allocated.get((fid, mid), 0.0)
            don_min_keep = max(float(don["safety_stock"]), don_daily * 7.0)
            donor_surplus = max(0.0, float(don["usable_stock"]) - used_so_far - don_min_keep)
            if donor_surplus < 1.0:
                continue

            # Evaluate partner facilities that consume this medicine locally before expiry
            best_rescue: dict[str, Any] | None = None
            unit = med_meta[mid]["unit"]
            for rec in by_med.get(mid, []):
                rec_fid = rec["facility_id"]
                if rec_fid == fid or rec["predicted_daily_demand"] < 0.5:
                    continue
                if (mid, fid, rec_fid) in active_or_rejected_keys or (mid, fid, rec_fid) in generated_keys:
                    continue
                lane = lanes_map.get((fid, rec_fid))
                max_rec_cons = floor_package_quantity(rec["predicted_daily_demand"] * max(1, exp_days - 1), unit)
                qty = floor_package_quantity(min(unused_qty, donor_surplus, b_avail, max_rec_cons), unit)
                if qty < 1.0:
                    continue

                adj_don = {**don, "usable_stock": don["usable_stock"] - used_so_far}
                adj_batch = {**batch, "quantity_on_hand": float(batch["quantity_on_hand"]) - b_used}
                passed, checks = _validate_transfer_constraints(
                    donor_forecast=adj_don,
                    recipient_forecast=rec,
                    batch=adj_batch,
                    lane=lane,
                    transfer_qty=qty,
                    scenario=scenario,
                    today=today,
                )
                if not passed:
                    continue

                wastage_inr = round(qty * float(batch["unit_cost"]), 2)
                transit_h = float(lane["transit_hours"]) if lane else 4.0
                score = round(35.0 + max(0.0, (45 - exp_days) * 0.8) + min(25.0, wastage_inr / 200.0) - transit_h * 1.5, 2)
                if best_rescue is None or score > best_rescue["priority_score"]:
                    ctrl_note = " Controlled-substance dual approval applies." if don["storage_requirement"] == "controlled" else ""
                    best_rescue = {
                        "id": f"PROP-{uuid.uuid4().hex[:12]}",
                        "session_id": session_id,
                        "medicine_id": mid,
                        "donor_facility_id": fid,
                        "recipient_facility_id": rec_fid,
                        "batch_id": batch["id"],
                        "quantity": qty,
                        "estimated_arrival_hours": transit_h,
                        "estimated_transport_cost": float(lane["cost_per_shipment"]) if lane else 1450.0,
                        "expected_shortage_reduction": round(min(qty, float(rec["projected_shortage_qty"])), 2),
                        "donor_stock_remaining": round(don["usable_stock"] - used_so_far - qty, 2),
                        "recipient_stock_after": round(rec["usable_stock"] + qty, 2),
                        "priority_score": score,
                        "status": "proposed",
                        "validation_passed": 1,
                        "validation_notes_json": json.dumps(checks),
                        "rationale": (
                            f"Expiry-driven rescue: transfer {int(qty)} {unit} of {rec['medicine_name']} "
                            f"(batch {batch['batch_number']}, exp {batch['expiry_date']} in {exp_days}d; "
                            f"~{round(unused_qty, 1)} {unit} unused at {don['facility_name']}) to {rec['facility_name']} "
                            f"({rec['predicted_daily_demand']} {unit}/day demand), preventing {format_inr(wastage_inr)} wastage.{ctrl_note}"
                        ),
                        "created_at": now_iso,
                        "updated_at": now_iso,
                    }

            if best_rescue is not None:
                generated_keys.add((mid, fid, best_rescue["recipient_facility_id"]))
                donor_allocated[(fid, mid)] = donor_allocated.get((fid, mid), 0.0) + best_rescue["quantity"]
                batch_allocated[batch["id"]] = batch_allocated.get(batch["id"], 0.0) + best_rescue["quantity"]
                generated.append(best_rescue)

    # Replace stale 'proposed' rows atomically while keeping all user-acted rows untouched
    with db.write_transaction() as cur:
        cur.execute(
            "DELETE FROM redistribution_proposals WHERE session_id = ? AND status = 'proposed'",
            (session_id,),
        )
        if generated:
            cur.executemany(
                """
                INSERT INTO redistribution_proposals (
                    id, session_id, medicine_id, donor_facility_id, recipient_facility_id,
                    batch_id, quantity, estimated_arrival_hours, estimated_transport_cost,
                    expected_shortage_reduction, donor_stock_remaining, recipient_stock_after,
                    priority_score, status, validation_passed, validation_notes_json,
                    rationale, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        p["id"],
                        p["session_id"],
                        p["medicine_id"],
                        p["donor_facility_id"],
                        p["recipient_facility_id"],
                        p["batch_id"],
                        p["quantity"],
                        p["estimated_arrival_hours"],
                        p["estimated_transport_cost"],
                        p["expected_shortage_reduction"],
                        p["donor_stock_remaining"],
                        p["recipient_stock_after"],
                        p["priority_score"],
                        p["status"],
                        p["validation_passed"],
                        p["validation_notes_json"],
                        p["rationale"],
                        p["created_at"],
                        p["updated_at"],
                    )
                    for p in generated
                ],
            )

    return list_redistribution_proposals(session, auto_generate=False)


def list_redistribution_proposals(
    session: dict[str, Any],
    status_filter: str | None = None,
    auto_generate: bool = True,
) -> list[dict[str, Any]]:
    session_id = session["id"]
    with db.read_cursor() as cur:
        cur.execute(
            "SELECT COUNT(*) AS cnt FROM redistribution_proposals WHERE session_id = ?",
            (session_id,),
        )
        cnt_row = cur.fetchone()
    if auto_generate and (not cnt_row or int(cnt_row["cnt"]) == 0):
        return sync_redistribution_proposals(session)

    forecasts = compute_session_forecasts(session, horizon_days=14)
    f_map = {(f["facility_id"], f["medicine_id"]): f for f in forecasts}

    with db.read_cursor() as cur:
        sql = """
            SELECT
                p.*,
                m.name AS medicine_name, m.code AS medicine_code, m.formulation, m.strength,
                m.unit, m.storage_requirement, m.unit_cost,
                df.name AS donor_facility_name, df.code AS donor_facility_code,
                rf.name AS recipient_facility_name, rf.code AS recipient_facility_code,
                b.batch_number, b.expiry_date, b.quantity_on_hand AS batch_on_hand,
                b.quantity_reserved AS batch_reserved
            FROM redistribution_proposals p
            JOIN medicines m ON m.id = p.medicine_id
            JOIN facilities df ON df.id = p.donor_facility_id
            JOIN facilities rf ON rf.id = p.recipient_facility_id
            JOIN medicine_batches b ON b.id = p.batch_id
            WHERE p.session_id = ?
        """
        params: list[Any] = [session_id]
        if status_filter and status_filter != "all":
            sql += " AND p.status = ?"
            params.append(status_filter)
        sql += " ORDER BY CASE p.status WHEN 'proposed' THEN 0 WHEN 'approved_reserved' THEN 1 WHEN 'in_transit' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END, p.priority_score DESC"
        cur.execute(sql, tuple(params))
        rows = cur.fetchall()

    today = date.today()
    batch_alloc_map: dict[str, dict[str, float]] = {}
    for r in rows:
        ba = batch_alloc_map.setdefault(
            r["batch_id"],
            {"proposed": 0.0, "approved_reserved": 0.0, "in_transit": 0.0, "completed": 0.0},
        )
        st = r["status"]
        if st in ba:
            ba[st] += float(r["quantity"])

    enriched: list[dict[str, Any]] = []
    for r in rows:
        don_f = f_map.get((r["donor_facility_id"], r["medicine_id"]), {})
        rec_f = f_map.get((r["recipient_facility_id"], r["medicine_id"]), {})
        try:
            checks = json.loads(r.get("validation_notes_json") or "[]")
        except json.JSONDecodeError:
            checks = []
        exp_days = (date.fromisoformat(r["expiry_date"]) - today).days
        don_daily = float(don_f.get("predicted_daily_demand", 0.0))
        don_safety = float(don_f.get("safety_stock", 0.0))
        don_min_buf = round(max(don_safety, don_daily * 7.0), 2)
        rationale_str = str(r.get("rationale") or "")
        is_exp_driven = rationale_str.startswith("Expiry-driven rescue:") or exp_days <= 45
        has_shortage = float(r.get("expected_shortage_reduction") or 0.0) > 0.0
        reason_type = "both" if (is_exp_driven and has_shortage) else ("expiry" if is_exp_driven else "shortage")
        wastage_saved_units = round(float(r["quantity"]), 2) if exp_days <= 60 else 0.0
        wastage_saved_inr = round(wastage_saved_units * float(r["unit_cost"]), 2)
        ba = batch_alloc_map.get(r["batch_id"], {})
        b_on_hand = round(float(r.get("batch_on_hand") or 0.0), 2)
        b_reserved = round(float(r.get("batch_reserved") or 0.0), 2)
        b_unreserved = round(max(0.0, b_on_hand - b_reserved), 2)
        enriched.append(
            {
                **r,
                "validation_passed": bool(r["validation_passed"]),
                "validation_checks": checks,
                "donor_current_usable": don_f.get("usable_stock", 0.0),
                "donor_safety_stock": don_safety,
                "donor_min_buffer": don_min_buf,
                "donor_daily_demand": don_daily,
                "recipient_current_usable": rec_f.get("usable_stock", 0.0),
                "recipient_daily_demand": float(rec_f.get("predicted_daily_demand", 0.0)),
                "recipient_risk_level": rec_f.get("risk_level", "Moderate"),
                "recipient_days_until_stockout": rec_f.get("days_until_stockout"),
                "batch_days_until_expiry": exp_days,
                "batch_on_hand_qty": b_on_hand,
                "batch_reserved_qty": b_reserved,
                "batch_unreserved_qty": b_unreserved,
                "batch_approved_reserved_qty": round(ba.get("approved_reserved", 0.0), 2),
                "batch_in_transit_qty": round(ba.get("in_transit", 0.0), 2),
                "batch_completed_qty": round(ba.get("completed", 0.0), 2),
                "proposal_reason_type": reason_type,
                "estimated_wastage_saved_units": wastage_saved_units,
                "estimated_wastage_saved_inr": wastage_saved_inr,
                "handling_restriction": handling_restriction_for(r.get("storage_requirement")),
            }
        )
    return enriched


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
    proposed_qty = float(alloc.get("proposed", 0.0))
    completed_qty = float(alloc.get("completed", 0.0))

    donor_usable = float(donor_forecast["usable_stock"])
    donor_daily = float(donor_forecast["predicted_daily_demand"])
    donor_safety = float(donor_forecast["safety_stock"])
    donor_min_buffer = round(max(donor_safety, donor_daily * 7.0), 2)
    donor_surplus_exact = max(0.0, donor_usable - donor_min_buffer)
    transferable_surplus_qty = floor_package_quantity(min(available_qty, donor_surplus_exact), unit)
    wastage_val = round((on_hand if days_until_expiry < 0 else unused_qty) * unit_cost, 2)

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
        "batch_proposed_qty": round(proposed_qty, 2),
        "batch_completed_qty": round(completed_qty, 2),
        "expected_consumption_before_expiry": round(expected_consumed, 2),
        "estimated_unused_quantity": round(on_hand if days_until_expiry < 0 else unused_qty, 2),
        "potential_wastage_value": wastage_val,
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
            "alternative_actions": [
                f"Prioritize immediate local FEFO dispensing at {donor_forecast['facility_name']}.",
            ],
        }

    reasons: list[str] = []
    if unused_qty < 1.0:
        reasons.append("Expected to be consumed before expiry")
    if transferable_surplus_qty < 1.0:
        reasons.append("Insufficient donor surplus")

    eligible_recipients: list[dict[str, Any]] = []
    failed_candidates: list[dict[str, Any]] = []

    if unused_qty >= 1.0 and transferable_surplus_qty >= 1.0:
        for rec in med_forecasts:
            if rec["facility_id"] == donor_forecast["facility_id"]:
                continue
            lane = lanes_map.get((donor_forecast["facility_id"], rec["facility_id"]))
            if rec["predicted_daily_demand"] <= 0.0:
                failed_candidates.append(
                    {
                        "facility_name": rec["facility_name"],
                        "reason": "No eligible recipient facility (0/day local demand)",
                    }
                )
                continue

            max_rec_cons = floor_package_quantity(
                rec["predicted_daily_demand"] * max(1, days_until_expiry - 1), unit
            )
            qty = floor_package_quantity(
                min(unused_qty, transferable_surplus_qty, available_qty, max_rec_cons), unit
            )
            if qty < 1.0:
                failed_candidates.append(
                    {
                        "facility_name": rec["facility_name"],
                        "reason": "Recipient consumption before expiry is below 1 whole unit",
                    }
                )
                continue

            passed, checks = _validate_transfer_constraints(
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

    # Derive precise failure diagnosis when ineligible from REMAINING unreserved stock
    failed_rules_flat = {r for fc in failed_candidates for r in fc.get("rules", [])}
    if in_transit_qty > 0:
        status = f"Allocated to In-Transit Transfer ({int(in_transit_qty)} {unit} dispatched)"
        reasons = [
            f"{int(in_transit_qty)} {unit} from batch {batch['batch_number']} are already In Transit (reserved out of {int(on_hand)} {unit} on hand).",
            f"Remaining unreserved batch stock ({int(available_qty)} {unit}) has {round(unused_qty, 2)} {unit} predicted unused; 0 additional {unit} remain transferable.",
        ]
    elif approved_reserved_qty > 0:
        status = f"Reserved for Approved Transfer ({int(approved_reserved_qty)} {unit} reserved)"
        reasons = [
            f"{int(approved_reserved_qty)} {unit} from batch {batch['batch_number']} are reserved for an approved simulated transfer.",
            f"Remaining unreserved stock ({int(available_qty)} {unit}) leaves 0 additional transferable {unit}.",
        ]
    elif unused_qty < 1.0:
        status = "Expected to be consumed before expiry"
        reasons = [
            "Expected to be consumed before expiry",
            f"Local demand ({donor_daily}/day) absorbs batch before {batch['expiry_date']}.",
        ]
    elif transferable_surplus_qty < 1.0:
        status = "Insufficient donor surplus"
        reasons = [
            "Insufficient donor surplus",
            f"Usable stock ({donor_usable:g} {unit}) is within the required donor safety buffer ({donor_min_buffer:g} {unit}).",
        ]
    elif "storage_compatibility" in failed_rules_flat:
        status = "Storage or handling restriction"
        reasons = ["Storage or handling restriction"] + (
            [handling_restriction] if handling_restriction else ["No certified storage-compatible route available."]
        )
    elif "transport_lane" in failed_rules_flat or "arrival_before_stockout" in failed_rules_flat:
        status = "Transportation constraint failed"
        reasons = ["Transportation constraint failed", "Required transport lane is disrupted, capped, or misses arrival window."]
    else:
        status = "No eligible recipient facility"
        reasons = ["No eligible recipient facility", "No partner site can safely absorb additional stock before expiry."]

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


def assess_batch_redistribution_eligibility(
    session: dict[str, Any],
    *,
    batch_id: str | None = None,
    medicine_id: str | None = None,
    donor_facility_id: str | None = None,
) -> dict[str, Any] | None:
    """Assess single batch or medicine-facility redistribution eligibility against live DB constraints."""
    if not batch_id and not (medicine_id and donor_facility_id):
        return None
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    scenario = session.get("active_scenario") or {}
    today = date.today()
    forecasts = compute_session_forecasts(session, horizon_days=30)
    f_map = {(f["facility_id"], f["medicine_id"]): f for f in forecasts}
    by_med: dict[str, list[dict[str, Any]]] = {}
    for f in forecasts:
        by_med.setdefault(f["medicine_id"], []).append(f)

    with db.read_cursor() as cur:
        if batch_id:
            cur.execute(
                "SELECT * FROM medicine_batches WHERE id = ? AND session_id = ?",
                (batch_id, session_id),
            )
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
        cur.execute("SELECT * FROM transportation_constraints WHERE dataset_mode = ?", (dataset_mode,))
        lanes_map = {(lane["from_facility_id"], lane["to_facility_id"]): lane for lane in cur.fetchall()}

    don_f = f_map.get((target["facility_id"], target["medicine_id"]))
    if not don_f:
        return None

    consumed_cursor = 0.0
    daily = float(don_f["predicted_daily_demand"])
    exp_cons = 0.0
    unused = 0.0
    exp_days = (date.fromisoformat(target["expiry_date"]) - today).days
    near_exp_override = scenario.get("near_expiry_days_override")
    for idx, b in enumerate(pair_batches):
        d_left = (date.fromisoformat(b["expiry_date"]) - today).days
        if near_exp_override is not None and idx == 0 and d_left > int(near_exp_override):
            d_left = int(near_exp_override)
        if d_left < 0:
            if b["id"] == target["id"]:
                exp_days = d_left
                break
            continue
        avail = max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
        eff_days = max(0.0, float(d_left) - consumed_cursor)
        local_cons = min(avail, daily * eff_days)
        if daily > 0:
            consumed_cursor += avail / daily
        if b["id"] == target["id"]:
            exp_days = d_left
            exp_cons = local_cons
            unused = max(0.0, avail - local_cons)
            break

    all_props = list_redistribution_proposals(session, auto_generate=True)
    matching_ids = [
        p["id"]
        for p in all_props
        if p["batch_id"] == target["id"] and p["status"] in ("proposed", "approved_reserved", "in_transit")
    ]
    alloc_summary = {"proposed": 0.0, "approved_reserved": 0.0, "in_transit": 0.0, "completed": 0.0}
    for p in all_props:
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


def filter_redistribution_proposals(
    proposals: list[dict[str, Any]],
    *,
    search: str | None = None,
    donor_facility_id: str | None = None,
    recipient_facility_id: str | None = None,
    medicine_id: str | None = None,
    batch_id: str | None = None,
    priority: str | None = None,
    reason_type: str | None = None,
    expiry_window: int | None = None,
) -> list[dict[str, Any]]:
    """Apply multi-criteria search & filters cleanly."""
    out = proposals
    if donor_facility_id and donor_facility_id != "all":
        out = [p for p in out if p["donor_facility_id"] == donor_facility_id]
    if recipient_facility_id and recipient_facility_id != "all":
        out = [p for p in out if p["recipient_facility_id"] == recipient_facility_id]
    if medicine_id and medicine_id != "all":
        out = [p for p in out if p["medicine_id"] == medicine_id]
    if batch_id:
        out = [p for p in out if p["batch_id"] == batch_id]
    if priority and priority != "all":
        out = [p for p in out if str(p.get("recipient_risk_level", "")).lower() == priority.lower()]
    if reason_type and reason_type != "all":
        if reason_type == "expiry":
            out = [p for p in out if p.get("proposal_reason_type") in ("expiry", "both")]
        elif reason_type == "shortage":
            out = [p for p in out if p.get("proposal_reason_type") in ("shortage", "both")]
    if expiry_window is not None and expiry_window > 0:
        out = [p for p in out if int(p.get("batch_days_until_expiry", 999)) <= expiry_window]
    if search and search.strip():
        q = search.strip().lower()
        out = [
            p
            for p in out
            if q
            in (
                f"{p['id']} {p['medicine_id']} {p['medicine_name']} {p['medicine_code']} "
                f"{p['formulation']} {p['strength']} {p['batch_id']} {p['batch_number']} "
                f"{p['donor_facility_name']} {p['donor_facility_code']} "
                f"{p['recipient_facility_name']} {p['recipient_facility_code']} {p.get('rationale', '')}"
            ).lower()
        ]
    return out


def compute_projected_relief_summary(
    forecasts: list[dict[str, Any]],
    proposals: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute deduplicated projected shortage relief in INR and per-unit totals."""
    pair_shortage = {
        (f["facility_id"], f["medicine_id"]): float(f["projected_shortage_qty"])
        for f in forecasts
    }
    pair_cost_unit = {
        (f["facility_id"], f["medicine_id"]): (float(f["unit_cost"]), f["unit"])
        for f in forecasts
    }
    active_by_pair: dict[tuple[str, str], float] = {}
    for p in proposals:
        if p["status"] in ("proposed", "approved_reserved", "in_transit"):
            key = (p["recipient_facility_id"], p["medicine_id"])
            active_by_pair[key] = active_by_pair.get(key, 0.0) + float(p["expected_shortage_reduction"])

    by_unit: dict[str, float] = {}
    value_inr = 0.0
    total_units = 0.0
    for key, raw_sum in active_by_pair.items():
        cap = max(0.0, pair_shortage.get(key, raw_sum))
        effective_relief = min(raw_sum, cap) if cap > 0 else raw_sum
        total_units += effective_relief
        ucost, unit = pair_cost_unit.get(key, (0.0, "units"))
        value_inr += effective_relief * ucost
        if effective_relief > 0:
            by_unit[unit] = by_unit.get(unit, 0.0) + effective_relief

    return {
        "projected_shortage_reduction_units": round(total_units, 0),
        "projected_relief_value_inr": round(value_inr, 2),
        "relief_by_unit": [{"unit": u, "qty": round(q, 0)} for u, q in sorted(by_unit.items())],
    }


def _load_proposal_for_action(session_id: str, proposal_id: str) -> dict[str, Any]:
    with db.read_cursor() as cur:
        cur.execute(
            "SELECT * FROM redistribution_proposals WHERE id = ? AND session_id = ?",
            (proposal_id, session_id),
        )
        prop = cur.fetchone()
    if not prop:
        raise HTTPException(status_code=404, detail="Redistribution proposal not found in this session.")
    return prop


def transition_proposal(
    session: dict[str, Any],
    proposal_id: str,
    action: str,
    confirm: bool,
    controlled_compliance_ack: bool = False,
    notes: str = "",
) -> dict[str, Any]:
    """Execute state transition with explicit confirmation, controlled-substance attestation, constraint revalidation, and atomic updates."""
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation (confirm=true) is required for simulated redistribution actions.",
        )

    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    scenario = session.get("active_scenario") or {}
    prop = _load_proposal_for_action(session_id, proposal_id)
    now_iso = _utc_now_iso()
    today = date.today()

    with db.read_cursor() as cur:
        cur.execute("SELECT storage_requirement FROM medicines WHERE id = ?", (prop["medicine_id"],))
        med_meta = cur.fetchone()
    med_storage_req = (med_meta or {}).get("storage_requirement", "ambient")

    valid_transitions = {
        "approve": ("proposed", "approved_reserved"),
        "dispatch": ("approved_reserved", "in_transit"),
        "complete": ("in_transit", "completed"),
        "reject": ("proposed", "rejected"),
        "cancel": ("approved_reserved", "cancelled"),
    }
    if action not in valid_transitions:
        raise HTTPException(status_code=400, detail=f"Unsupported redistribution action: {action}")

    expected_from, target_status = valid_transitions[action]
    if prop["status"] != expected_from:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot perform '{action}' when proposal status is '{prop['status']}' (expected '{expected_from}').",
        )

    if med_storage_req == "controlled" and action in ("approve", "dispatch", "complete") and not controlled_compliance_ack:
        raise HTTPException(
            status_code=400,
            detail="Controlled-substance compliance attestation (dual pharmacist sign-off and chain-of-custody verification) is required before approving or dispatching controlled medicines.",
        )

    # Revalidate constraints before approval or completion
    if action in ("approve", "dispatch", "complete"):
        forecasts = compute_session_forecasts(session, horizon_days=14)
        f_map = {(f["facility_id"], f["medicine_id"]): f for f in forecasts}
        don_f = f_map[(prop["donor_facility_id"], prop["medicine_id"])]
        rec_f = f_map[(prop["recipient_facility_id"], prop["medicine_id"])]

        with db.read_cursor() as cur:
            cur.execute(
                "SELECT * FROM medicine_batches WHERE id = ? AND session_id = ?",
                (prop["batch_id"], session_id),
            )
            batch = cur.fetchone()
            cur.execute(
                """
                SELECT * FROM transportation_constraints
                WHERE dataset_mode = ? AND from_facility_id = ? AND to_facility_id = ?
                """,
                (dataset_mode, prop["donor_facility_id"], prop["recipient_facility_id"]),
            )
            lane = cur.fetchone()

        if not batch:
            raise HTTPException(status_code=404, detail="Source batch no longer exists.")

        # On dispatch/complete, quantity is already reserved on this batch, so add it back for availability check
        eff_batch = dict(batch)
        eff_don = dict(don_f)
        if action in ("dispatch", "complete"):
            eff_batch["quantity_reserved"] = max(0.0, float(batch["quantity_reserved"]) - float(prop["quantity"]))
            eff_don["usable_stock"] = float(don_f["usable_stock"]) + float(prop["quantity"])

        passed, checks = _validate_transfer_constraints(
            donor_forecast=eff_don,
            recipient_forecast=rec_f,
            batch=eff_batch,
            lane=lane,
            transfer_qty=float(prop["quantity"]),
            scenario=scenario,
            today=today,
        )
        if not passed:
            failed = [c["label"] for c in checks if not c["passed"]]
            raise HTTPException(
                status_code=409,
                detail=f"Constraint revalidation failed: {', '.join(failed)}",
            )

    qty = float(prop["quantity"])

    with db.write_transaction() as cur:
        # Re-read inside write lock to prevent race conditions / double allocation
        cur.execute(
            "SELECT * FROM redistribution_proposals WHERE id = ? AND session_id = ?",
            (proposal_id, session_id),
        )
        locked_prop = cur.fetchone()
        if not locked_prop or locked_prop["status"] != expected_from:
            raise HTTPException(status_code=409, detail="Proposal state changed concurrently.")

        if action == "approve":
            cur.execute(
                "SELECT quantity_on_hand, quantity_reserved FROM medicine_batches WHERE id = ? AND session_id = ?",
                (prop["batch_id"], session_id),
            )
            b = cur.fetchone()
            if not b or (float(b["quantity_on_hand"]) - float(b["quantity_reserved"])) < qty:
                raise HTTPException(status_code=409, detail="Insufficient unreserved batch stock to reserve.")

            cur.execute(
                """
                UPDATE medicine_batches
                SET quantity_reserved = quantity_reserved + ?
                WHERE id = ? AND session_id = ?
                """,
                (qty, prop["batch_id"], session_id),
            )
            cur.execute(
                """
                INSERT INTO transfer_reservations (id, session_id, proposal_id, batch_id, reserved_quantity, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'active', ?)
                """,
                (f"RES-{uuid.uuid4().hex[:10]}", session_id, proposal_id, prop["batch_id"], qty, now_iso),
            )

        elif action == "dispatch":
            cur.execute(
                """
                INSERT INTO simulated_transfers (
                    id, session_id, proposal_id, medicine_id, donor_facility_id,
                    recipient_facility_id, source_batch_id, destination_batch_id,
                    quantity, transport_cost, shortage_prevented_units,
                    wastage_prevented_units, wastage_prevented_value, status, dispatched_at, completed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 0, 0, 0, 'in_transit', ?, NULL)
                """,
                (
                    f"TRF-{uuid.uuid4().hex[:10]}",
                    session_id,
                    proposal_id,
                    prop["medicine_id"],
                    prop["donor_facility_id"],
                    prop["recipient_facility_id"],
                    prop["batch_id"],
                    qty,
                    float(prop["estimated_transport_cost"]),
                    now_iso,
                ),
            )

        elif action == "complete":
            cur.execute(
                "SELECT * FROM medicine_batches WHERE id = ? AND session_id = ?",
                (prop["batch_id"], session_id),
            )
            src_batch = cur.fetchone()
            if not src_batch or float(src_batch["quantity_on_hand"]) < qty:
                raise HTTPException(status_code=409, detail="Insufficient source batch quantity on hand.")

            # Deduct from donor batch and consume reservation (SQLite & PostgreSQL compatible)
            cur.execute(
                """
                UPDATE medicine_batches
                SET quantity_on_hand = quantity_on_hand - ?,
                    quantity_reserved = CASE WHEN quantity_reserved > ? THEN quantity_reserved - ? ELSE 0 END
                WHERE id = ? AND session_id = ?
                """,
                (qty, qty, qty, prop["batch_id"], session_id),
            )
            cur.execute(
                """
                UPDATE transfer_reservations
                SET status = 'consumed'
                WHERE proposal_id = ? AND session_id = ?
                """,
                (proposal_id, session_id),
            )

            # Create destination batch preserving original expiry & storage condition
            dest_batch_id = f"BAT-{uuid.uuid4().hex[:12]}"
            cur.execute(
                """
                INSERT INTO medicine_batches (
                    id, session_id, facility_id, medicine_id, batch_number,
                    quantity_on_hand, quantity_reserved, expiry_date, received_date,
                    storage_condition, unit_cost
                )
                VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
                """,
                (
                    dest_batch_id,
                    session_id,
                    prop["recipient_facility_id"],
                    prop["medicine_id"],
                    f"{src_batch['batch_number']}-TRF",
                    qty,
                    src_batch["expiry_date"],
                    today.isoformat(),
                    src_batch["storage_condition"],
                    float(src_batch["unit_cost"]),
                ),
            )

            # Calculate simulated wastage & shortage prevented
            exp_days = (date.fromisoformat(src_batch["expiry_date"]) - today).days
            wastage_saved_units = round(qty, 2) if exp_days <= 45 else 0.0
            wastage_saved_val = round(wastage_saved_units * float(src_batch["unit_cost"]), 2)
            cur.execute(
                """
                UPDATE simulated_transfers
                SET status = 'completed',
                    destination_batch_id = ?,
                    shortage_prevented_units = ?,
                    wastage_prevented_units = ?,
                    wastage_prevented_value = ?,
                    completed_at = ?
                WHERE proposal_id = ? AND session_id = ?
                """,
                (
                    dest_batch_id,
                    float(prop["expected_shortage_reduction"]),
                    wastage_saved_units,
                    wastage_saved_val,
                    now_iso,
                    proposal_id,
                    session_id,
                ),
            )

            donor_bal = _pair_usable_balance(cur, session_id, prop["donor_facility_id"], prop["medicine_id"])
            rec_bal = _pair_usable_balance(cur, session_id, prop["recipient_facility_id"], prop["medicine_id"])
            _record_movement_and_audit(
                cur,
                session_id=session_id,
                facility_id=prop["donor_facility_id"],
                medicine_id=prop["medicine_id"],
                batch_id=prop["batch_id"],
                movement_type="transfer_out",
                quantity_delta=-qty,
                balance_after=donor_bal,
                reason=f"Simulated redistribution transfer out to {prop['recipient_facility_id']}",
                reference_id=proposal_id,
                now_iso=now_iso,
            )
            _record_movement_and_audit(
                cur,
                session_id=session_id,
                facility_id=prop["recipient_facility_id"],
                medicine_id=prop["medicine_id"],
                batch_id=dest_batch_id,
                movement_type="transfer_in",
                quantity_delta=qty,
                balance_after=rec_bal,
                reason=f"Simulated redistribution received from {prop['donor_facility_id']}",
                reference_id=proposal_id,
                now_iso=now_iso,
            )

        elif action == "cancel":
            # Release reservation from donor batch (SQLite & PostgreSQL compatible)
            cur.execute(
                """
                UPDATE medicine_batches
                SET quantity_reserved = CASE WHEN quantity_reserved > ? THEN quantity_reserved - ? ELSE 0 END
                WHERE id = ? AND session_id = ?
                """,
                (qty, qty, prop["batch_id"], session_id),
            )
            cur.execute(
                """
                UPDATE transfer_reservations
                SET status = 'released'
                WHERE proposal_id = ? AND session_id = ?
                """,
                (proposal_id, session_id),
            )

        cur.execute(
            """
            UPDATE redistribution_proposals
            SET status = ?, updated_at = ?
            WHERE id = ? AND session_id = ?
            """,
            (target_status, now_iso, proposal_id, session_id),
        )
        cur.execute(
            """
            INSERT INTO audit_events (id, session_id, event_type, entity_type, entity_id, summary, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                session_id,
                f"redistribution_{action}",
                "redistribution_proposal",
                proposal_id,
                f"Simulated redistribution {action} -> {target_status} ({int(qty)} units). {notes}".strip(),
                json.dumps({
                    "action": action,
                    "status": target_status,
                    "quantity": qty,
                    "controlled_compliance_verified": med_storage_req == "controlled",
                }),
                now_iso,
            ),
        )

    invalidate_session_cache(session_id)
    updated_list = list_redistribution_proposals(session, auto_generate=False)
    updated = next((p for p in updated_list if p["id"] == proposal_id), None)
    return updated or {"id": proposal_id, "status": target_status}
