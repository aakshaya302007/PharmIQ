"""Atomic state transitions and reservation/dispatch/delivery persistence for Smart Redistribution."""

from __future__ import annotations

import json
import uuid
from datetime import date
from typing import Any

from fastapi import HTTPException

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.inventory_service import _pair_usable_balance, _record_movement_and_audit
from app.services.redistribution_validation import validate_transfer_constraints
from app.services.session_service import invalidate_session_cache

VALID_TRANSITIONS: dict[str, tuple[str, str]] = {
    "approve": ("proposed", "approved_reserved"),
    "dispatch": ("approved_reserved", "in_transit"),
    "complete": ("in_transit", "completed"),
    "reject": ("proposed", "rejected"),
    "cancel": ("approved_reserved", "cancelled"),
}


def load_proposal_for_action(session_id: str, proposal_id: str) -> dict[str, Any]:
    with db.read_cursor() as cur:
        cur.execute(
            "SELECT * FROM redistribution_proposals WHERE id = ? AND session_id = ?",
            (proposal_id, session_id),
        )
        prop = cur.fetchone()
    if not prop:
        raise HTTPException(status_code=404, detail="Redistribution proposal not found in this session.")
    return prop


def _revalidate_before_transition(
    session: dict[str, Any],
    prop: dict[str, Any],
    action: str,
    today: date,
) -> None:
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    scenario = session.get("active_scenario") or {}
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

    eff_batch = dict(batch)
    eff_don = dict(don_f)
    if action in ("dispatch", "complete"):
        eff_batch["quantity_reserved"] = max(0.0, float(batch["quantity_reserved"]) - float(prop["quantity"]))
        eff_don["usable_stock"] = float(don_f["usable_stock"]) + float(prop["quantity"])

    passed, checks = validate_transfer_constraints(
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
        raise HTTPException(status_code=409, detail=f"Constraint revalidation failed: {', '.join(failed)}")


def _apply_approve(cur: Any, session_id: str, proposal_id: str, prop: dict[str, Any], qty: float, now_iso: str) -> None:
    cur.execute(
        "SELECT quantity_on_hand, quantity_reserved FROM medicine_batches WHERE id = ? AND session_id = ?",
        (prop["batch_id"], session_id),
    )
    b = cur.fetchone()
    if not b or (float(b["quantity_on_hand"]) - float(b["quantity_reserved"])) < qty:
        raise HTTPException(status_code=409, detail="Insufficient unreserved batch stock to reserve.")
    cur.execute(
        "UPDATE medicine_batches SET quantity_reserved = quantity_reserved + ? WHERE id = ? AND session_id = ?",
        (qty, prop["batch_id"], session_id),
    )
    cur.execute(
        """
        INSERT INTO transfer_reservations (id, session_id, proposal_id, batch_id, reserved_quantity, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'active', ?)
        """,
        (f"RES-{uuid.uuid4().hex[:10]}", session_id, proposal_id, prop["batch_id"], qty, now_iso),
    )


def _apply_dispatch(cur: Any, session_id: str, proposal_id: str, prop: dict[str, Any], qty: float, now_iso: str) -> None:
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


def _apply_complete(
    cur: Any,
    session_id: str,
    proposal_id: str,
    prop: dict[str, Any],
    qty: float,
    today: date,
    now_iso: str,
) -> None:
    cur.execute(
        "SELECT * FROM medicine_batches WHERE id = ? AND session_id = ?",
        (prop["batch_id"], session_id),
    )
    src_batch = cur.fetchone()
    if not src_batch or float(src_batch["quantity_on_hand"]) < qty:
        raise HTTPException(status_code=409, detail="Insufficient source batch quantity on hand.")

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
        "UPDATE transfer_reservations SET status = 'consumed' WHERE proposal_id = ? AND session_id = ?",
        (proposal_id, session_id),
    )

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


def _apply_cancel(cur: Any, session_id: str, proposal_id: str, prop: dict[str, Any], qty: float) -> None:
    cur.execute(
        """
        UPDATE medicine_batches
        SET quantity_reserved = CASE WHEN quantity_reserved > ? THEN quantity_reserved - ? ELSE 0 END
        WHERE id = ? AND session_id = ?
        """,
        (qty, qty, prop["batch_id"], session_id),
    )
    cur.execute(
        "UPDATE transfer_reservations SET status = 'released' WHERE proposal_id = ? AND session_id = ?",
        (proposal_id, session_id),
    )


def execute_proposal_transition(
    session: dict[str, Any],
    proposal_id: str,
    action: str,
    confirm: bool,
    controlled_compliance_ack: bool,
    notes: str,
    now_iso: str,
) -> str:
    """Validate transition preconditions and execute atomic DB state transition."""
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation (confirm=true) is required for simulated redistribution actions.",
        )

    session_id = session["id"]
    prop = load_proposal_for_action(session_id, proposal_id)
    today = date.today()

    with db.read_cursor() as cur:
        cur.execute("SELECT storage_requirement FROM medicines WHERE id = ?", (prop["medicine_id"],))
        med_meta = cur.fetchone()
    med_storage_req = (med_meta or {}).get("storage_requirement", "ambient")

    if action not in VALID_TRANSITIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported redistribution action: {action}")

    expected_from, target_status = VALID_TRANSITIONS[action]
    if prop["status"] != expected_from:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot perform '{action}' when proposal status is '{prop['status']}' (expected '{expected_from}').",
        )

    if med_storage_req == "controlled" and action in ("approve", "dispatch", "complete") and not controlled_compliance_ack:
        raise HTTPException(
            status_code=400,
            detail=(
                "Controlled-substance compliance attestation (dual pharmacist sign-off and chain-of-custody verification) "
                "is required before approving or dispatching controlled medicines."
            ),
        )

    if action in ("approve", "dispatch", "complete"):
        _revalidate_before_transition(session, prop, action, today)

    qty = float(prop["quantity"])
    with db.write_transaction() as cur:
        cur.execute(
            "SELECT * FROM redistribution_proposals WHERE id = ? AND session_id = ?",
            (proposal_id, session_id),
        )
        locked_prop = cur.fetchone()
        if not locked_prop or locked_prop["status"] != expected_from:
            raise HTTPException(status_code=409, detail="Proposal state changed concurrently.")

        if action == "approve":
            _apply_approve(cur, session_id, proposal_id, prop, qty, now_iso)
        elif action == "dispatch":
            _apply_dispatch(cur, session_id, proposal_id, prop, qty, now_iso)
        elif action == "complete":
            _apply_complete(cur, session_id, proposal_id, prop, qty, today, now_iso)
        elif action == "cancel":
            _apply_cancel(cur, session_id, proposal_id, prop, qty)

        cur.execute(
            "UPDATE redistribution_proposals SET status = ?, updated_at = ? WHERE id = ? AND session_id = ?",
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
                json.dumps(
                    {
                        "action": action,
                        "status": target_status,
                        "quantity": qty,
                        "controlled_compliance_verified": med_storage_req == "controlled",
                    }
                ),
                now_iso,
            ),
        )

    invalidate_session_cache(session_id)
    return target_status
