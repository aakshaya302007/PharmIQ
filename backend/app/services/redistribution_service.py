"""Smart Resource Redistribution engine, proposal sync, and eligibility assessment."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from typing import Any

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.redistribution_eligibility import (
    assess_batch_redistribution_eligibility_with_proposals,
    evaluate_batch_against_network,
)
from app.services.redistribution_transitions import execute_proposal_transition
from app.services.redistribution_validation import (
    evaluate_and_build_candidate_proposal,
    handling_restriction_for,
    validate_transfer_constraints,
)
from app.utils.formatters import floor_package_quantity, format_inr

_validate_transfer_constraints = validate_transfer_constraints

__all__ = [
    "assess_batch_redistribution_eligibility",
    "compute_projected_relief_summary",
    "evaluate_batch_against_network",
    "filter_redistribution_proposals",
    "handling_restriction_for",
    "list_redistribution_proposals",
    "sync_redistribution_proposals",
    "transition_proposal",
]


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _fetch_sync_inputs(
    session_id: str, dataset_mode: str, today_iso: str
) -> tuple[list[dict[str, Any]], dict[tuple[str, str], dict[str, Any]], dict[tuple[str, str], list[dict[str, Any]]], set[tuple[str, str, str]], dict[tuple[str, str], float]]:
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
        cur.execute("SELECT * FROM transportation_constraints WHERE dataset_mode = ?", (dataset_mode,))
        lane_rows = cur.fetchall()
        cur.execute(
            """
            SELECT * FROM redistribution_proposals
            WHERE session_id = ? AND status IN ('approved_reserved', 'in_transit', 'completed', 'rejected', 'cancelled')
            """,
            (session_id,),
        )
        locked_proposals = cur.fetchall()

    lanes_map = {(lane["from_facility_id"], lane["to_facility_id"]): lane for lane in lane_rows}
    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for b in batch_rows:
        batches_by_pair.setdefault((b["facility_id"], b["medicine_id"]), []).append(b)

    active_or_rejected_keys = {
        (p["medicine_id"], p["donor_facility_id"], p["recipient_facility_id"])
        for p in locked_proposals
        if p["status"] in ("approved_reserved", "in_transit", "rejected")
    }
    inbound_reserved: dict[tuple[str, str], float] = {}
    for p in locked_proposals:
        if p["status"] in ("approved_reserved", "in_transit"):
            key = (p["recipient_facility_id"], p["medicine_id"])
            inbound_reserved[key] = inbound_reserved.get(key, 0.0) + float(p["quantity"])

    return batch_rows, lanes_map, batches_by_pair, active_or_rejected_keys, inbound_reserved


def _select_best_shortage_donor(
    *,
    session_id: str,
    med_id: str,
    rec: dict[str, Any],
    needed_qty: float,
    donors: list[dict[str, Any]],
    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]],
    lanes_map: dict[tuple[str, str], dict[str, Any]],
    active_or_rejected_keys: set[tuple[str, str, str]],
    donor_allocated: dict[tuple[str, str], float],
    batch_allocated: dict[str, float],
    scenario: dict[str, Any],
    today: date,
    now_iso: str,
) -> dict[str, Any] | None:
    best_candidate: dict[str, Any] | None = None
    urgency_bonus = 40.0 if rec["risk_level"] == "Critical" else (25.0 if rec["risk_level"] == "High" else 10.0)
    shortage_ref = max(rec["projected_shortage_qty"], needed_qty)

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
        for batch in batches_by_pair.get(don_key, []):
            b_used = batch_allocated.get(batch["id"], 0.0)
            b_avail = float(batch["quantity_on_hand"]) - float(batch["quantity_reserved"]) - b_used
            if b_avail < 1.0:
                continue
            exp_days = (date.fromisoformat(batch["expiry_date"]) - today).days
            if exp_days < 3:
                continue

            max_rec_cons = floor_package_quantity(rec["predicted_daily_demand"] * max(1, exp_days - 1), rec["unit"])
            qty = floor_package_quantity(min(needed_qty, donor_surplus, b_avail, max_rec_cons), rec["unit"])
            shortage_reduction = round(min(qty, shortage_ref), 2)
            transit_penalty = float(lane["transit_hours"]) * 1.5 if lane else 20.0
            score = round(urgency_bonus + max(0.0, (45 - exp_days) * 0.8) + min(30.0, shortage_reduction * 0.2) - transit_penalty, 2)
            cand = evaluate_and_build_candidate_proposal(
                session_id=session_id,
                medicine_id=med_id,
                donor_forecast=don,
                recipient_forecast=rec,
                batch=batch,
                lane=lane,
                qty=qty,
                used_so_far=used_so_far,
                b_used=b_used,
                scenario=scenario,
                today=today,
                now_iso=now_iso,
                shortage_reduction=shortage_reduction,
                priority_score=score,
                rationale=(
                    f"Transfer {int(qty)} {rec['unit']} of {rec['medicine_name']} from "
                    f"{don['facility_name']} (surplus: {int(donor_surplus)} {rec['unit']}, "
                    f"batch exp {batch['expiry_date']}) to {rec['facility_name']} "
                    f"({rec['risk_level']} risk, {rec['days_until_stockout']}d stock remaining)."
                ),
            )
            if cand is not None:
                if best_candidate is None or cand["priority_score"] > best_candidate["priority_score"]:
                    best_candidate = cand
                break  # FEFO first valid batch from this donor
    return best_candidate


def _generate_shortage_proposals(
    *,
    session_id: str,
    horizon_days: int,
    by_med: dict[str, list[dict[str, Any]]],
    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]],
    lanes_map: dict[tuple[str, str], dict[str, Any]],
    active_or_rejected_keys: set[tuple[str, str, str]],
    inbound_reserved: dict[tuple[str, str], float],
    donor_allocated: dict[tuple[str, str], float],
    batch_allocated: dict[str, float],
    scenario: dict[str, Any],
    today: date,
    now_iso: str,
) -> list[dict[str, Any]]:
    generated: list[dict[str, Any]] = []
    risk_order = {"Critical": 0, "High": 1, "Moderate": 2, "Low": 3}

    for med_id, med_forecasts in by_med.items():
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
                risk_order.get(r["risk_level"], 9),
                r["days_until_stockout"] if r["days_until_stockout"] is not None else 9999.0,
            )
        )
        donors = [
            f
            for f in med_forecasts
            if f["usable_stock"] > max(f["safety_stock"], f["predicted_daily_demand"] * 7.0) + 1.0
        ]

        for rec in recipients:
            already_inbound = inbound_reserved.get((rec["facility_id"], med_id), 0.0)
            target_stock = max(rec["predicted_daily_demand"] * horizon_days + rec["safety_stock"], rec["reorder_point"] * 1.2)
            needed_qty = round(max(0.0, target_stock - rec["usable_stock"] - already_inbound), 0)
            if needed_qty < 1.0:
                continue

            best = _select_best_shortage_donor(
                session_id=session_id,
                med_id=med_id,
                rec=rec,
                needed_qty=needed_qty,
                donors=donors,
                batches_by_pair=batches_by_pair,
                lanes_map=lanes_map,
                active_or_rejected_keys=active_or_rejected_keys,
                donor_allocated=donor_allocated,
                batch_allocated=batch_allocated,
                scenario=scenario,
                today=today,
                now_iso=now_iso,
            )
            if best is not None:
                don_key = (best["donor_facility_id"], med_id)
                donor_allocated[don_key] = donor_allocated.get(don_key, 0.0) + best["quantity"]
                batch_allocated[best["batch_id"]] = batch_allocated.get(best["batch_id"], 0.0) + best["quantity"]
                generated.append(best)
    return generated


def _select_best_rescue_recipient(
    *,
    session_id: str,
    fid: str,
    mid: str,
    don: dict[str, Any],
    batch: dict[str, Any],
    exp_days: int,
    unused_qty: float,
    donor_surplus: float,
    used_so_far: float,
    b_used: float,
    b_avail: float,
    unit: str,
    rec_candidates: list[dict[str, Any]],
    lanes_map: dict[tuple[str, str], dict[str, Any]],
    excluded_keys: set[tuple[str, str, str]],
    scenario: dict[str, Any],
    today: date,
    now_iso: str,
) -> dict[str, Any] | None:
    best_rescue: dict[str, Any] | None = None
    ctrl_note = " Controlled-substance dual approval applies." if don["storage_requirement"] == "controlled" else ""

    for rec in rec_candidates:
        rec_fid = rec["facility_id"]
        if rec_fid == fid or rec["predicted_daily_demand"] < 0.5 or (mid, fid, rec_fid) in excluded_keys:
            continue
        lane = lanes_map.get((fid, rec_fid))
        max_rec_cons = floor_package_quantity(rec["predicted_daily_demand"] * max(1, exp_days - 1), unit)
        qty = floor_package_quantity(min(unused_qty, donor_surplus, b_avail, max_rec_cons), unit)
        wastage_inr = round(qty * float(batch["unit_cost"]), 2)
        transit_h = float(lane["transit_hours"]) if lane else 4.0
        score = round(35.0 + max(0.0, (45 - exp_days) * 0.8) + min(25.0, wastage_inr / 200.0) - transit_h * 1.5, 2)
        cand = evaluate_and_build_candidate_proposal(
            session_id=session_id,
            medicine_id=mid,
            donor_forecast=don,
            recipient_forecast=rec,
            batch=batch,
            lane=lane,
            qty=qty,
            used_so_far=used_so_far,
            b_used=b_used,
            scenario=scenario,
            today=today,
            now_iso=now_iso,
            shortage_reduction=round(min(qty, float(rec["projected_shortage_qty"])), 2),
            priority_score=score,
            rationale=(
                f"Expiry-driven rescue: transfer {int(qty)} {unit} of {rec['medicine_name']} "
                f"(batch {batch['batch_number']}, exp {batch['expiry_date']} in {exp_days}d; "
                f"~{round(unused_qty, 1)} {unit} unused at {don['facility_name']}) to {rec['facility_name']} "
                f"({rec['predicted_daily_demand']} {unit}/day demand), preventing {format_inr(wastage_inr)} wastage.{ctrl_note}"
            ),
        )
        if cand is not None and (best_rescue is None or cand["priority_score"] > best_rescue["priority_score"]):
            best_rescue = cand
    return best_rescue


def _effective_expiry_days(
    batch: dict[str, Any],
    idx: int,
    fid: str,
    mid: str,
    today: date,
    scenario: dict[str, Any],
) -> int:
    exp_days = (date.fromisoformat(batch["expiry_date"]) - today).days
    near_exp_ov = scenario.get("near_expiry_days_override")
    if near_exp_ov is None or idx != 0 or exp_days <= int(near_exp_ov):
        return exp_days
    target_fac_ov = scenario.get("facility_id")
    target_med_ov = scenario.get("medicine_id")
    if (not target_fac_ov or target_fac_ov == fid) and (not target_med_ov or target_med_ov == mid):
        return int(near_exp_ov)
    return exp_days


def _generate_expiry_rescue_proposals(
    *,
    session_id: str,
    forecasts: list[dict[str, Any]],
    by_med: dict[str, list[dict[str, Any]]],
    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]],
    lanes_map: dict[tuple[str, str], dict[str, Any]],
    active_or_rejected_keys: set[tuple[str, str, str]],
    donor_allocated: dict[tuple[str, str], float],
    batch_allocated: dict[str, float],
    generated: list[dict[str, Any]],
    scenario: dict[str, Any],
    today: date,
    now_iso: str,
) -> None:
    generated_keys = {(p["medicine_id"], p["donor_facility_id"], p["recipient_facility_id"]) for p in generated}
    med_meta = {f["medicine_id"]: f for f in forecasts}
    fac_lookup = {(f["facility_id"], f["medicine_id"]): f for f in forecasts}

    for (fid, mid), pair_batches in batches_by_pair.items():
        don = fac_lookup.get((fid, mid))
        if not don:
            continue
        consumed_cursor = 0.0
        don_daily = float(don["predicted_daily_demand"])
        for idx, batch in enumerate(sorted(pair_batches, key=lambda x: x["expiry_date"])):
            exp_days = _effective_expiry_days(batch, idx, fid, mid, today, scenario)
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

            best_rescue = _select_best_rescue_recipient(
                session_id=session_id,
                fid=fid,
                mid=mid,
                don=don,
                batch=batch,
                exp_days=exp_days,
                unused_qty=unused_qty,
                donor_surplus=donor_surplus,
                used_so_far=used_so_far,
                b_used=b_used,
                b_avail=b_avail,
                unit=med_meta[mid]["unit"],
                rec_candidates=by_med.get(mid, []),
                lanes_map=lanes_map,
                excluded_keys=active_or_rejected_keys | generated_keys,
                scenario=scenario,
                today=today,
                now_iso=now_iso,
            )
            if best_rescue is not None:
                generated_keys.add((mid, fid, best_rescue["recipient_facility_id"]))
                donor_allocated[(fid, mid)] = donor_allocated.get((fid, mid), 0.0) + best_rescue["quantity"]
                batch_allocated[batch["id"]] = batch_allocated.get(batch["id"], 0.0) + best_rescue["quantity"]
                generated.append(best_rescue)


def _persist_proposed_transfers(session_id: str, generated: list[dict[str, Any]]) -> None:
    with db.write_transaction() as cur:
        cur.execute("DELETE FROM redistribution_proposals WHERE session_id = ? AND status = 'proposed'", (session_id,))
        if not generated:
            return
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


def sync_redistribution_proposals(session: dict[str, Any], horizon_days: int = 14) -> list[dict[str, Any]]:
    """Compute constraint-validated proposals and reconcile with persisted workflow states."""
    session_id = session["id"]
    scenario = session.get("active_scenario") or {}
    today = date.today()
    now_iso = _utc_now_iso()

    forecasts = compute_session_forecasts(session, horizon_days=horizon_days)
    _, lanes_map, batches_by_pair, active_or_rejected_keys, inbound_reserved = _fetch_sync_inputs(
        session_id, session["dataset_mode"], today.isoformat()
    )
    by_med: dict[str, list[dict[str, Any]]] = {}
    for f in forecasts:
        by_med.setdefault(f["medicine_id"], []).append(f)

    donor_allocated: dict[tuple[str, str], float] = {}
    batch_allocated: dict[str, float] = {}
    generated = _generate_shortage_proposals(
        session_id=session_id,
        horizon_days=horizon_days,
        by_med=by_med,
        batches_by_pair=batches_by_pair,
        lanes_map=lanes_map,
        active_or_rejected_keys=active_or_rejected_keys,
        inbound_reserved=inbound_reserved,
        donor_allocated=donor_allocated,
        batch_allocated=batch_allocated,
        scenario=scenario,
        today=today,
        now_iso=now_iso,
    )
    _generate_expiry_rescue_proposals(
        session_id=session_id,
        forecasts=forecasts,
        by_med=by_med,
        batches_by_pair=batches_by_pair,
        lanes_map=lanes_map,
        active_or_rejected_keys=active_or_rejected_keys,
        donor_allocated=donor_allocated,
        batch_allocated=batch_allocated,
        generated=generated,
        scenario=scenario,
        today=today,
        now_iso=now_iso,
    )
    _persist_proposed_transfers(session_id, generated)
    return list_redistribution_proposals(session, auto_generate=False)


def _enrich_proposal_row(
    r: dict[str, Any],
    f_map: dict[tuple[str, str], dict[str, Any]],
    batch_alloc_map: dict[str, dict[str, float]],
    today: date,
) -> dict[str, Any]:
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
    return {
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
        "batch_unreserved_qty": round(max(0.0, b_on_hand - b_reserved), 2),
        "batch_approved_reserved_qty": round(ba.get("approved_reserved", 0.0), 2),
        "batch_in_transit_qty": round(ba.get("in_transit", 0.0), 2),
        "batch_completed_qty": round(ba.get("completed", 0.0), 2),
        "proposal_reason_type": reason_type,
        "estimated_wastage_saved_units": wastage_saved_units,
        "estimated_wastage_saved_inr": wastage_saved_inr,
        "handling_restriction": handling_restriction_for(r.get("storage_requirement")),
    }


def list_redistribution_proposals(
    session: dict[str, Any],
    status_filter: str | None = None,
    auto_generate: bool = True,
) -> list[dict[str, Any]]:
    session_id = session["id"]
    with db.read_cursor() as cur:
        cur.execute("SELECT COUNT(*) AS cnt FROM redistribution_proposals WHERE session_id = ?", (session_id,))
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

    return [_enrich_proposal_row(r, f_map, batch_alloc_map, today) for r in rows]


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
    all_props = list_redistribution_proposals(session, auto_generate=True)
    return assess_batch_redistribution_eligibility_with_proposals(
        session,
        all_proposals=all_props,
        batch_id=batch_id,
        medicine_id=medicine_id,
        donor_facility_id=donor_facility_id,
    )


def _matches_proposal_search(p: dict[str, Any], search_low: str) -> bool:
    haystack = (
        f"{p['id']} {p['medicine_id']} {p['medicine_name']} {p['medicine_code']} "
        f"{p['formulation']} {p['strength']} {p['batch_id']} {p['batch_number']} "
        f"{p['donor_facility_name']} {p['donor_facility_code']} "
        f"{p['recipient_facility_name']} {p['recipient_facility_code']} {p.get('rationale', '')}"
    ).lower()
    return search_low in haystack


def _matches_proposal_filters(
    p: dict[str, Any],
    *,
    donor_facility_id: str | None,
    recipient_facility_id: str | None,
    medicine_id: str | None,
    batch_id: str | None,
    priority: str | None,
    reason_type: str | None,
    expiry_window: int | None,
    search_low: str | None,
) -> bool:
    id_checks = (
        (donor_facility_id, "donor_facility_id"),
        (recipient_facility_id, "recipient_facility_id"),
        (medicine_id, "medicine_id"),
    )
    if any(val and val != "all" and p[field] != val for val, field in id_checks):
        return False
    if batch_id and p["batch_id"] != batch_id:
        return False
    if priority and priority != "all" and str(p.get("recipient_risk_level", "")).lower() != priority.lower():
        return False
    if reason_type in ("expiry", "shortage") and p.get("proposal_reason_type") not in (reason_type, "both"):
        return False
    if expiry_window is not None and expiry_window > 0 and int(p.get("batch_days_until_expiry", 999)) > expiry_window:
        return False
    return not (search_low and not _matches_proposal_search(p, search_low))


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
    search_low = search.strip().lower() if search and search.strip() else None
    return [
        p
        for p in proposals
        if _matches_proposal_filters(
            p,
            donor_facility_id=donor_facility_id,
            recipient_facility_id=recipient_facility_id,
            medicine_id=medicine_id,
            batch_id=batch_id,
            priority=priority,
            reason_type=reason_type,
            expiry_window=expiry_window,
            search_low=search_low,
        )
    ]


def compute_projected_relief_summary(
    forecasts: list[dict[str, Any]],
    proposals: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute deduplicated projected shortage relief in INR and per-unit totals."""
    pair_shortage = {(f["facility_id"], f["medicine_id"]): float(f["projected_shortage_qty"]) for f in forecasts}
    pair_cost_unit = {(f["facility_id"], f["medicine_id"]): (float(f["unit_cost"]), f["unit"]) for f in forecasts}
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


def transition_proposal(
    session: dict[str, Any],
    proposal_id: str,
    action: str,
    confirm: bool,
    controlled_compliance_ack: bool = False,
    notes: str = "",
) -> dict[str, Any]:
    """Execute state transition with explicit confirmation, controlled-substance attestation, constraint revalidation, and atomic updates."""
    target_status = execute_proposal_transition(
        session=session,
        proposal_id=proposal_id,
        action=action,
        confirm=confirm,
        controlled_compliance_ack=controlled_compliance_ack,
        notes=notes,
        now_iso=_utc_now_iso(),
    )
    updated_list = list_redistribution_proposals(session, auto_generate=False)
    updated = next((p for p in updated_list if p["id"] == proposal_id), None)
    return updated or {"id": proposal_id, "status": target_status}
