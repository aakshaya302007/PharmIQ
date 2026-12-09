"""Inventory mutations, medicine creation, batch additions, stock adjustments, and FEFO consumption."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from typing import Any

from fastapi import HTTPException

from app.database.connection import db
from app.services.inventory_queries import (
    list_facilities,
    list_inventory,
    list_medicine_master,
    list_stock_movements,
    list_suppliers,
)
from app.services.session_service import invalidate_session_cache
from app.utils.formatters import validate_package_quantity

__all__ = [
    "add_inventory_batch",
    "adjust_inventory_stock",
    "archive_medicine_record",
    "create_medicine_with_stock",
    "edit_medicine_metadata",
    "list_facilities",
    "list_inventory",
    "list_medicine_master",
    "list_stock_movements",
    "list_suppliers",
    "record_medicine_consumption",
]


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _validate_iso_date(date_str: str, allow_past: bool = False) -> date:
    try:
        parsed = date.fromisoformat(date_str)
    except ValueError as exc:
        raise HTTPException(
            status_code=422, detail=f"Invalid date format '{date_str}'. Use YYYY-MM-DD."
        ) from exc
    if not allow_past and parsed < date.today():
        raise HTTPException(
            status_code=422,
            detail="Expiry date cannot be in the past when adding active stock.",
        )
    return parsed


def _record_movement_and_audit(
    cur: Any,
    *,
    session_id: str,
    facility_id: str,
    medicine_id: str,
    batch_id: str | None,
    movement_type: str,
    quantity_delta: float,
    balance_after: float,
    reason: str,
    reference_id: str | None,
    now_iso: str,
) -> None:
    cur.execute(
        """
        INSERT INTO stock_movements (
            id, session_id, facility_id, medicine_id, batch_id,
            movement_type, quantity_delta, balance_after, reason, reference_id, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            f"MOV-{uuid.uuid4().hex[:12]}",
            session_id,
            facility_id,
            medicine_id,
            batch_id,
            movement_type,
            round(quantity_delta, 2),
            round(balance_after, 2),
            reason,
            reference_id,
            now_iso,
        ),
    )
    cur.execute(
        """
        INSERT INTO audit_events (
            id, session_id, event_type, entity_type, entity_id, summary, metadata_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            str(uuid.uuid4()),
            session_id,
            f"inventory_{movement_type}",
            "inventory",
            f"{facility_id}:{medicine_id}",
            reason,
            "{}",
            now_iso,
        ),
    )


def _pair_usable_balance(cur: Any, session_id: str, facility_id: str, medicine_id: str) -> float:
    today_iso = date.today().isoformat()
    cur.execute(
        """
        SELECT COALESCE(SUM(quantity_on_hand - quantity_reserved), 0) AS usable
        FROM medicine_batches
        WHERE session_id = ? AND facility_id = ? AND medicine_id = ? AND expiry_date >= ?
        """,
        (session_id, facility_id, medicine_id, today_iso),
    )
    row = cur.fetchone()
    return round(float(row["usable"]) if row and row["usable"] is not None else 0.0, 2)


def _insert_batch_and_log_movement(
    cur: Any,
    *,
    session_id: str,
    facility_id: str,
    medicine_id: str,
    batch_number: str,
    qty: float,
    expiry_date: str,
    today_iso: str,
    storage_condition: str,
    unit_cost: float,
    movement_type: str,
    reason: str,
    now_iso: str,
    balance_after: float | None = None,
) -> tuple[str, float]:
    """Create a batch record and log its initial/batch-added movement & audit trail."""
    batch_id = f"BAT-{uuid.uuid4().hex[:12]}"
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
            batch_id,
            session_id,
            facility_id,
            medicine_id,
            batch_number,
            qty,
            expiry_date,
            today_iso,
            storage_condition,
            unit_cost,
        ),
    )
    resolved_balance = balance_after if balance_after is not None else _pair_usable_balance(cur, session_id, facility_id, medicine_id)
    _record_movement_and_audit(
        cur,
        session_id=session_id,
        facility_id=facility_id,
        medicine_id=medicine_id,
        batch_id=batch_id,
        movement_type=movement_type,
        quantity_delta=qty,
        balance_after=resolved_balance,
        reason=reason,
        reference_id=batch_id,
        now_iso=now_iso,
    )
    return batch_id, resolved_balance


def _fetch_active_pair_batches(cur: Any, session_id: str, facility_id: str, medicine_id: str, today_iso: str) -> list[dict[str, Any]]:
    cur.execute(
        """
        SELECT * FROM medicine_batches
        WHERE session_id = ? AND facility_id = ? AND medicine_id = ? AND expiry_date >= ?
        ORDER BY expiry_date ASC
        """,
        (session_id, facility_id, medicine_id, today_iso),
    )
    return cur.fetchall()


def _deduct_fefo_stock(
    cur: Any,
    batches: list[dict[str, Any]],
    qty_needed: float,
    *,
    insufficient_detail_fn: Any,
    target_batch_id: str | None = None,
) -> str | None:
    """Deduct stock across FEFO-ordered active batches while blocking negative unreserved balances."""
    total_avail = sum(max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"])) for b in batches)
    if total_avail < qty_needed:
        raise HTTPException(status_code=409, detail=insufficient_detail_fn(total_avail))

    ordered = [b for b in batches if b["id"] == target_batch_id] if target_batch_id else batches
    if target_batch_id and not ordered:
        raise HTTPException(status_code=404, detail="Specified batch not found.")

    remaining = qty_needed
    last_batch_id: str | None = None
    for b in ordered:
        avail = max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
        if avail <= 0:
            continue
        deduct = min(avail, remaining)
        cur.execute("UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand - ? WHERE id = ?", (deduct, b["id"]))
        last_batch_id = b["id"]
        remaining -= deduct
        if remaining <= 1e-6:
            break

    if remaining > 1e-6:
        raise HTTPException(
            status_code=409,
            detail="Selected batch has insufficient unreserved stock for negative adjustment.",
        )
    return last_batch_id


def create_medicine_with_stock(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Create a new medicine master record (isolated to session) + initial facility inventory & batch."""
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    _validate_iso_date(payload["expiry_date"], allow_past=False)
    today_iso = date.today().isoformat()
    now_iso = _utc_now_iso()

    storage_req = "cold_chain" if payload.get("cold_chain_required") else payload["storage_requirement"]
    name_clean = payload["name"].strip()
    form_clean = payload["formulation"].strip()
    strength_clean = payload["strength"].strip()
    batch_num_clean = payload["batch_number"].strip()

    with db.write_transaction() as cur:
        cur.execute(
            "SELECT id, cold_chain_capable, name FROM facilities WHERE id = ? AND dataset_mode = ?",
            (payload["facility_id"], dataset_mode),
        )
        fac = cur.fetchone()
        if not fac:
            raise HTTPException(status_code=404, detail="Selected healthcare facility not found.")
        if storage_req == "cold_chain" and not fac["cold_chain_capable"]:
            raise HTTPException(status_code=400, detail=f"{fac['name']} does not support cold-chain storage.")

        cur.execute(
            """
            SELECT id FROM medicines
            WHERE dataset_mode = ? AND (session_id IS NULL OR session_id = ?)
              AND LOWER(TRIM(name)) = LOWER(?)
              AND LOWER(TRIM(formulation)) = LOWER(?)
              AND LOWER(TRIM(strength)) = LOWER(?)
              AND is_archived = 0
            """,
            (dataset_mode, session_id, name_clean, form_clean, strength_clean),
        )
        if cur.fetchone():
            raise HTTPException(
                status_code=409,
                detail=f"Medicine '{name_clean} ({form_clean}, {strength_clean})' already exists. Use 'Add Stock / Batch' instead.",
            )

        med_id = f"MED-USR-{uuid.uuid4().hex[:8].upper()}"
        med_code = f"{name_clean[:4].upper()}-{uuid.uuid4().hex[:4].upper()}"
        init_demand = payload.get("initial_daily_demand")
        unit_clean = payload["unit"].strip()
        qty = validate_package_quantity(payload["initial_quantity"], unit_clean, "Initial quantity")
        safety_stock = validate_package_quantity(payload["safety_stock"], unit_clean, "Safety stock")

        cur.execute(
            """
            INSERT INTO medicines (
                id, dataset_mode, session_id, code, name, generic_name, category,
                formulation, strength, unit, storage_requirement, unit_cost,
                is_essential, criticality_tier, is_archived, initial_daily_demand
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?)
            """,
            (
                med_id,
                dataset_mode,
                session_id,
                med_code,
                name_clean,
                (payload.get("generic_name") or name_clean).strip(),
                payload["category"].strip(),
                form_clean,
                strength_clean,
                unit_clean,
                storage_req,
                float(payload["unit_cost"]),
                payload.get("criticality_tier", "essential"),
                init_demand,
            ),
        )

        inv_id = f"INV-{session_id}-{payload['facility_id']}-{med_id}"
        cur.execute(
            """
            INSERT INTO inventory (
                id, session_id, facility_id, medicine_id,
                safety_stock, reorder_point, max_stock_level, primary_supplier_id,
                is_archived, initial_daily_demand, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                inv_id,
                session_id,
                payload["facility_id"],
                med_id,
                safety_stock,
                round(safety_stock * 1.6, 2),
                round(max(safety_stock * 4.0, float(payload["initial_quantity"]) * 2.0), 2),
                payload.get("supplier_id") or "SUP-01",
                init_demand,
                now_iso,
            ),
        )

        batch_id, _ = _insert_batch_and_log_movement(
            cur,
            session_id=session_id,
            facility_id=payload["facility_id"],
            medicine_id=med_id,
            batch_number=batch_num_clean,
            qty=qty,
            expiry_date=payload["expiry_date"],
            today_iso=today_iso,
            storage_condition=storage_req,
            unit_cost=float(payload["unit_cost"]),
            movement_type="initial_stock",
            reason=f"Added new medicine {name_clean} ({strength_clean}) batch {batch_num_clean}",
            now_iso=now_iso,
            balance_after=qty,
        )

    invalidate_session_cache(session_id)
    return {"medicine_id": med_id, "facility_id": payload["facility_id"], "batch_id": batch_id, "usable_quantity": qty}


def add_inventory_batch(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Add a new batch for an existing medicine at a facility (creating inventory row if needed)."""
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    _validate_iso_date(payload["expiry_date"], allow_past=False)
    now_iso = _utc_now_iso()
    today_iso = date.today().isoformat()
    batch_num_clean = payload["batch_number"].strip()

    with db.write_transaction() as cur:
        cur.execute(
            "SELECT id, cold_chain_capable, name FROM facilities WHERE id = ? AND dataset_mode = ?",
            (payload["facility_id"], dataset_mode),
        )
        fac = cur.fetchone()
        if not fac:
            raise HTTPException(status_code=404, detail="Facility not found.")

        cur.execute(
            "SELECT * FROM medicines WHERE id = ? AND dataset_mode = ? AND (session_id IS NULL OR session_id = ?)",
            (payload["medicine_id"], dataset_mode, session_id),
        )
        med = cur.fetchone()
        if not med:
            raise HTTPException(status_code=404, detail="Medicine formulation not found.")
        if med["storage_requirement"] == "cold_chain" and not fac["cold_chain_capable"]:
            raise HTTPException(status_code=400, detail=f"{fac['name']} is not cold-chain capable for {med['name']}.")

        cur.execute(
            "SELECT * FROM inventory WHERE session_id = ? AND facility_id = ? AND medicine_id = ?",
            (session_id, payload["facility_id"], payload["medicine_id"]),
        )
        inv = cur.fetchone()
        unit_cost = float(payload["unit_cost"] if payload.get("unit_cost") is not None else med["unit_cost"])
        qty = validate_package_quantity(payload["quantity"], med["unit"], "Batch quantity")

        if not inv:
            safety = float(payload["safety_stock"] if payload.get("safety_stock") is not None else 20.0)
            cur.execute(
                """
                INSERT INTO inventory (
                    id, session_id, facility_id, medicine_id,
                    safety_stock, reorder_point, max_stock_level, primary_supplier_id,
                    is_archived, initial_daily_demand, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (
                    f"INV-{session_id}-{payload['facility_id']}-{payload['medicine_id']}",
                    session_id,
                    payload["facility_id"],
                    payload["medicine_id"],
                    safety,
                    round(safety * 1.6, 2),
                    round(max(safety * 4.0, qty * 2.0), 2),
                    payload.get("supplier_id") or "SUP-01",
                    payload.get("initial_daily_demand"),
                    now_iso,
                ),
            )
        elif inv["is_archived"]:
            cur.execute("UPDATE inventory SET is_archived = 0, updated_at = ? WHERE id = ?", (now_iso, inv["id"]))

        batch_id, new_balance = _insert_batch_and_log_movement(
            cur,
            session_id=session_id,
            facility_id=payload["facility_id"],
            medicine_id=payload["medicine_id"],
            batch_number=batch_num_clean,
            qty=qty,
            expiry_date=payload["expiry_date"],
            today_iso=today_iso,
            storage_condition=med["storage_requirement"],
            unit_cost=unit_cost,
            movement_type="batch_added",
            reason=f"Added batch {batch_num_clean} (+{qty} {med['unit']}, exp {payload['expiry_date']})",
            now_iso=now_iso,
        )

    invalidate_session_cache(session_id)
    return {"batch_id": batch_id, "usable_quantity": new_balance}


def adjust_inventory_stock(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Perform a validated positive or negative stock adjustment without allowing negative inventory."""
    if not payload.get("confirm"):
        raise HTTPException(status_code=400, detail="Explicit confirmation (confirm=true) is required.")
    session_id = session["id"]
    delta = float(payload["quantity_delta"])
    today_iso = date.today().isoformat()
    now_iso = _utc_now_iso()

    with db.write_transaction() as cur:
        cur.execute("SELECT unit FROM medicines WHERE id = ?", (payload["medicine_id"],))
        med_row = cur.fetchone()
        med_unit = med_row["unit"] if med_row else "units"
        signed_mag = validate_package_quantity(abs(delta), med_unit, "Adjustment delta")
        delta = signed_mag if delta > 0 else -signed_mag

        batches = _fetch_active_pair_batches(cur, session_id, payload["facility_id"], payload["medicine_id"], today_iso)
        if not batches:
            raise HTTPException(status_code=404, detail="No active non-expired batches found for this medicine.")

        target_batch_id: str | None = payload.get("batch_id")
        if delta < 0:
            _deduct_fefo_stock(
                cur,
                batches,
                abs(delta),
                insufficient_detail_fn=lambda total_avail: f"Adjustment rejected: usable stock ({total_avail}) cannot become negative.",
                target_batch_id=target_batch_id,
            )
        else:
            target = next((b for b in batches if b["id"] == target_batch_id), None) if target_batch_id else batches[-1]
            if not target:
                raise HTTPException(status_code=404, detail="Target batch not found.")
            target_batch_id = target["id"]
            cur.execute("UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand + ? WHERE id = ?", (delta, target["id"]))

        new_balance = _pair_usable_balance(cur, session_id, payload["facility_id"], payload["medicine_id"])
        _record_movement_and_audit(
            cur,
            session_id=session_id,
            facility_id=payload["facility_id"],
            medicine_id=payload["medicine_id"],
            batch_id=target_batch_id,
            movement_type="adjustment",
            quantity_delta=delta,
            balance_after=new_balance,
            reason=f"Stock adjustment ({delta:+}): {payload['reason'].strip()}",
            reference_id=target_batch_id,
            now_iso=now_iso,
        )

    invalidate_session_cache(session_id)
    return {"usable_quantity": new_balance, "delta": delta}


def record_medicine_consumption(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Deduct FEFO stock and log real consumption for the session."""
    if not payload.get("confirm"):
        raise HTTPException(status_code=400, detail="Explicit confirmation (confirm=true) is required.")
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    qty = float(payload["quantity"])
    c_date = (
        _validate_iso_date(payload["consumption_date"], allow_past=True).isoformat()
        if payload.get("consumption_date")
        else date.today().isoformat()
    )
    today_iso = date.today().isoformat()
    now_iso = _utc_now_iso()

    with db.write_transaction() as cur:
        cur.execute("SELECT unit FROM medicines WHERE id = ?", (payload["medicine_id"],))
        med_row = cur.fetchone()
        med_unit = med_row["unit"] if med_row else "units"
        qty = validate_package_quantity(qty, med_unit, "Dispensed quantity")

        batches = _fetch_active_pair_batches(cur, session_id, payload["facility_id"], payload["medicine_id"], today_iso)
        last_batch_id = _deduct_fefo_stock(
            cur,
            batches,
            qty,
            insufficient_detail_fn=lambda total_avail: f"Cannot record {qty} units consumed: only {total_avail} usable units available.",
        )

        cur.execute(
            """
            SELECT id FROM historical_consumption
            WHERE dataset_mode = ? AND session_id = ? AND facility_id = ? AND medicine_id = ? AND consumption_date = ?
            """,
            (dataset_mode, session_id, payload["facility_id"], payload["medicine_id"], c_date),
        )
        existing_hist = cur.fetchone()
        if existing_hist:
            cur.execute("UPDATE historical_consumption SET quantity_consumed = quantity_consumed + ? WHERE id = ?", (qty, existing_hist["id"]))
        else:
            cur.execute(
                """
                INSERT INTO historical_consumption (
                    id, dataset_mode, session_id, facility_id, medicine_id, consumption_date, quantity_consumed
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (f"HIST-{uuid.uuid4().hex[:12]}", dataset_mode, session_id, payload["facility_id"], payload["medicine_id"], c_date, qty),
            )

        new_balance = _pair_usable_balance(cur, session_id, payload["facility_id"], payload["medicine_id"])
        _record_movement_and_audit(
            cur,
            session_id=session_id,
            facility_id=payload["facility_id"],
            medicine_id=payload["medicine_id"],
            batch_id=last_batch_id,
            movement_type="consumption",
            quantity_delta=-qty,
            balance_after=new_balance,
            reason=f"Recorded consumption ({qty} units on {c_date}): {payload.get('notes', '')}",
            reference_id=last_batch_id,
            now_iso=now_iso,
        )

    invalidate_session_cache(session_id)
    return {"usable_quantity": new_balance, "consumed": qty, "consumption_date": c_date}


def edit_medicine_metadata(session: dict[str, Any], medicine_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Edit permitted medicine & facility-inventory metadata (safety stock, demand estimate, cost)."""
    if not payload.get("confirm"):
        raise HTTPException(status_code=400, detail="Explicit confirmation (confirm=true) is required.")
    session_id = session["id"]
    now_iso = _utc_now_iso()

    with db.write_transaction() as cur:
        cur.execute(
            "SELECT * FROM inventory WHERE session_id = ? AND facility_id = ? AND medicine_id = ?",
            (session_id, payload["facility_id"], medicine_id),
        )
        inv = cur.fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Inventory record not found.")

        cur.execute("SELECT * FROM medicines WHERE id = ?", (medicine_id,))
        med = cur.fetchone()
        if not med:
            raise HTTPException(status_code=404, detail="Medicine not found.")

        if med["session_id"] == session_id:
            new_cat = payload.get("category") or med["category"]
            new_cost = float(payload["unit_cost"]) if payload.get("unit_cost") is not None else float(med["unit_cost"])
            new_stor = payload.get("storage_requirement") or med["storage_requirement"]
            cur.execute(
                "UPDATE medicines SET category = ?, unit_cost = ?, storage_requirement = ? WHERE id = ? AND session_id = ?",
                (new_cat, new_cost, new_stor, medicine_id, session_id),
            )
            if payload.get("unit_cost") is not None:
                cur.execute(
                    "UPDATE medicine_batches SET unit_cost = ? WHERE session_id = ? AND medicine_id = ?",
                    (new_cost, session_id, medicine_id),
                )

        new_safety = float(payload["safety_stock"]) if payload.get("safety_stock") is not None else float(inv["safety_stock"])
        new_demand = float(payload["initial_daily_demand"]) if payload.get("initial_daily_demand") is not None else inv["initial_daily_demand"]
        cur.execute(
            """
            UPDATE inventory
            SET safety_stock = ?, reorder_point = ?, initial_daily_demand = ?, updated_at = ?
            WHERE id = ? AND session_id = ?
            """,
            (new_safety, round(new_safety * 1.6, 2), new_demand, now_iso, inv["id"], session_id),
        )
        cur.execute(
            """
            INSERT INTO audit_events (id, session_id, event_type, entity_type, entity_id, summary, metadata_json, created_at)
            VALUES (?, ?, 'medicine_metadata_updated', 'inventory', ?, ?, '{}', ?)
            """,
            (
                str(uuid.uuid4()),
                session_id,
                f"{payload['facility_id']}:{medicine_id}",
                f"Updated metadata for {med['name']} (safety_stock={new_safety})",
                now_iso,
            ),
        )

    invalidate_session_cache(session_id)
    return {"medicine_id": medicine_id, "facility_id": payload["facility_id"], "updated": True}


def archive_medicine_record(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Archive or restore a facility-medicine record without deleting audit/batch history."""
    if not payload.get("confirm"):
        raise HTTPException(status_code=400, detail="Explicit confirmation (confirm=true) is required.")
    session_id = session["id"]
    now_iso = _utc_now_iso()
    archived_flag = 1 if payload.get("archived", True) else 0
    mov_type = "archive" if archived_flag == 1 else "restore"

    with db.write_transaction() as cur:
        cur.execute(
            "SELECT * FROM inventory WHERE session_id = ? AND facility_id = ? AND medicine_id = ?",
            (session_id, payload["facility_id"], payload["medicine_id"]),
        )
        inv = cur.fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Inventory record not found.")

        cur.execute("UPDATE inventory SET is_archived = ?, updated_at = ? WHERE id = ?", (archived_flag, now_iso, inv["id"]))
        bal = _pair_usable_balance(cur, session_id, payload["facility_id"], payload["medicine_id"])
        _record_movement_and_audit(
            cur,
            session_id=session_id,
            facility_id=payload["facility_id"],
            medicine_id=payload["medicine_id"],
            batch_id=None,
            movement_type=mov_type,
            quantity_delta=0.0,
            balance_after=bal,
            reason=f"{'Archived' if archived_flag else 'Restored'} record: {payload.get('reason', '')}",
            reference_id=inv["id"],
            now_iso=now_iso,
        )

    invalidate_session_cache(session_id)
    return {"archived": bool(archived_flag), "medicine_id": payload["medicine_id"]}
