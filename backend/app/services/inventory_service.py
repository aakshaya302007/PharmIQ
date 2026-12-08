"""Inventory, medicine master, batch management, stock adjustments, and consumption service."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from typing import Any

from fastapi import HTTPException

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.session_service import invalidate_session_cache
from app.utils.formatters import validate_package_quantity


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


def list_facilities(session: dict[str, Any]) -> list[dict[str, Any]]:
    dataset_mode = session["dataset_mode"]
    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, code, name, facility_type, region, latitude, longitude,
                   cold_chain_capable, storage_capacity_units
            FROM facilities
            WHERE dataset_mode = ?
            ORDER BY code
            """,
            (dataset_mode,),
        )
        rows = cur.fetchall()
    return [{**r, "cold_chain_capable": bool(r["cold_chain_capable"])} for r in rows]


def list_suppliers() -> list[dict[str, Any]]:
    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, name, region, base_lead_time_days, reliability_score, cold_chain_certified
            FROM suppliers
            ORDER BY name
            """
        )
        rows = cur.fetchall()
    return [{**r, "cold_chain_certified": bool(r["cold_chain_certified"])} for r in rows]


def list_medicine_master(session: dict[str, Any]) -> list[dict[str, Any]]:
    dataset_mode = session["dataset_mode"]
    session_id = session["id"]
    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, code, name, generic_name, category, formulation, strength, unit,
                   storage_requirement, unit_cost, criticality_tier, is_archived, initial_daily_demand
            FROM medicines
            WHERE dataset_mode = ? AND (session_id IS NULL OR session_id = ?) AND is_archived = 0
            ORDER BY name, strength
            """,
            (dataset_mode, session_id),
        )
        return cur.fetchall()


def list_inventory(
    session: dict[str, Any],
    facility_id: str | None = None,
    medicine_id: str | None = None,
    category: str | None = None,
    status_filter: str | None = None,
    expiry_filter: str | None = None,
    search: str | None = None,
    sort_by: str = "medicine_name",
    sort_dir: str = "asc",
    page: int = 1,
    page_size: int = 15,
    include_archived: bool = False,
) -> dict[str, Any]:
    session_id = session["id"]
    show_archived = include_archived or (status_filter and status_filter.lower() == "archived")
    forecasts = compute_session_forecasts(
        session, horizon_days=14, facility_id=facility_id, include_archived=bool(show_archived)
    )
    today = date.today()
    today_iso = today.isoformat()

    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT id, facility_id, medicine_id, batch_number, quantity_on_hand,
                   quantity_reserved, expiry_date, received_date, storage_condition, unit_cost
            FROM medicine_batches
            WHERE session_id = ?
            ORDER BY expiry_date ASC
            """,
            (session_id,),
        )
        batch_rows = cur.fetchall()

    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for b in batch_rows:
        available = max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
        is_expired = b["expiry_date"] < today_iso
        days_left = (date.fromisoformat(b["expiry_date"]) - today).days
        batches_by_pair.setdefault((b["facility_id"], b["medicine_id"]), []).append(
            {
                "batch_id": b["id"],
                "batch_number": b["batch_number"],
                "quantity_on_hand": round(float(b["quantity_on_hand"]), 2),
                "quantity_reserved": round(float(b["quantity_reserved"]), 2),
                "available_quantity": 0.0 if is_expired else round(available, 2),
                "expiry_date": b["expiry_date"],
                "days_until_expiry": days_left,
                "received_date": b["received_date"],
                "storage_condition": b["storage_condition"],
                "unit_cost": round(float(b["unit_cost"]), 2),
                "is_expired": is_expired,
            }
        )

    items: list[dict[str, Any]] = []
    categories_set: set[str] = set()
    total_usable_units = 0.0
    total_valuation_inr = 0.0
    critical_or_expiring_count = 0
    archived_count = 0

    for f in forecasts:
        if f["is_archived"]:
            archived_count += 1
        categories_set.add(f["category"])
        total_available = round(f["usable_stock"] + f["reserved_stock"], 2)
        pair_batches = batches_by_pair.get((f["facility_id"], f["medicine_id"]), [])

        # Determine earliest non-expired batch expiry and overall expiry status
        active_batches = [b for b in pair_batches if not b["is_expired"] and b["available_quantity"] > 0]
        expired_batches = [b for b in pair_batches if b["is_expired"] and b["quantity_on_hand"] > 0]
        earliest_expiry = active_batches[0]["expiry_date"] if active_batches else None
        days_to_expiry = active_batches[0]["days_until_expiry"] if active_batches else None

        if days_to_expiry is not None and days_to_expiry <= 45:
            expiry_status = "Near Expiry"
        elif expired_batches:
            expiry_status = "Expired Present"
        else:
            expiry_status = "Valid"

        if f["is_archived"]:
            stock_status = "Archived"
        elif f["usable_stock"] <= 0 and f["predicted_daily_demand"] > 0:
            stock_status = "Stockout"
        elif f["risk_level"] == "Critical":
            stock_status = "Critical"
        elif f["risk_level"] == "High" or f["usable_stock"] < f["safety_stock"]:
            stock_status = "Low Stock"
        elif f["usable_stock"] > f["safety_stock"] * 3.0 and (
            f["days_until_stockout"] is None or f["days_until_stockout"] > 28
        ):
            stock_status = "Surplus"
        else:
            stock_status = "Healthy"

        if not f["is_archived"]:
            total_usable_units += f["usable_stock"]
            total_valuation_inr += f["usable_stock"] * f["unit_cost"]
            if stock_status in ("Stockout", "Critical") or expiry_status == "Near Expiry":
                critical_or_expiring_count += 1

        # Apply filters
        if status_filter and status_filter != "all":
            if status_filter.lower() == "archived" and not f["is_archived"]:
                continue
            if status_filter.lower() != "archived" and stock_status.lower() != status_filter.lower():
                continue
        elif f["is_archived"] and not include_archived:
            continue

        if facility_id and f["facility_id"] != facility_id:
            continue
        if medicine_id and medicine_id != "all" and f["medicine_id"] != medicine_id:
            continue
        if category and category != "all" and f["category"] != category:
            continue

        if expiry_filter and expiry_filter != "all":
            if expiry_filter == "expiring_30" and (days_to_expiry is None or days_to_expiry > 30):
                continue
            if expiry_filter == "expiring_45" and (days_to_expiry is None or days_to_expiry > 45):
                continue
            if expiry_filter == "expired" and not expired_batches:
                continue

        if search:
            q = search.strip().lower()
            haystack = (
                f"{f['medicine_name']} {f['medicine_code']} {f['formulation']} "
                f"{f['strength']} {f['facility_name']} {f['category']}"
            ).lower()
            if q not in haystack:
                continue

        items.append(
            {
                "facility_id": f["facility_id"],
                "facility_code": f["facility_code"],
                "facility_name": f["facility_name"],
                "medicine_id": f["medicine_id"],
                "medicine_code": f["medicine_code"],
                "medicine_name": f["medicine_name"],
                "generic_name": f["generic_name"],
                "category": f["category"],
                "formulation": f["formulation"],
                "strength": f["strength"],
                "unit": f["unit"],
                "unit_cost": f["unit_cost"],
                "storage_requirement": f["storage_requirement"],
                "primary_supplier_id": f["primary_supplier_id"],
                "supplier_name": f["supplier_name"],
                "initial_daily_demand": f["initial_daily_demand"],
                "available_quantity": total_available,
                "reserved_quantity": f["reserved_stock"],
                "usable_quantity": f["usable_stock"],
                "expired_quantity": f["expired_stock"],
                "valuation_inr": round(f["usable_stock"] * f["unit_cost"], 2),
                "safety_stock": f["safety_stock"],
                "reorder_point": f["reorder_point"],
                "predicted_daily_demand": f["predicted_daily_demand"],
                "days_until_stockout": f["days_until_stockout"],
                "earliest_expiry": earliest_expiry,
                "days_to_earliest_expiry": days_to_expiry,
                "expiry_status": expiry_status,
                "stock_status": stock_status,
                "risk_level": f["risk_level"],
                "data_quality": f["data_quality"],
                "is_archived": f["is_archived"],
                "batches": pair_batches,
            }
        )

    reverse = sort_dir.lower() == "desc"
    valid_sort_keys = {
        "medicine_name": lambda x: x["medicine_name"],
        "facility_name": lambda x: x["facility_name"],
        "usable_quantity": lambda x: x["usable_quantity"],
        "days_until_stockout": lambda x: (
            x["days_until_stockout"] if x["days_until_stockout"] is not None else 9999.0
        ),
        "earliest_expiry": lambda x: x["earliest_expiry"] or "9999-12-31",
        "stock_status": lambda x: x["stock_status"],
    }
    key_fn = valid_sort_keys.get(sort_by, valid_sort_keys["medicine_name"])
    items.sort(key=key_fn, reverse=reverse)

    total = len(items)
    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = max(1, min(page, total_pages))
    start = (safe_page - 1) * page_size
    end = start + page_size

    return {
        "summary": {
            "total_skus": len([f for f in forecasts if not f["is_archived"]]),
            "total_usable_units": round(total_usable_units, 1),
            "total_valuation_inr": round(total_valuation_inr, 2),
            "critical_or_expiring_count": critical_or_expiring_count,
            "archived_count": archived_count,
        },
        "items": items[start:end],
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "categories": sorted(categories_set),
    }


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


def create_medicine_with_stock(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Create a new medicine master record (isolated to session) + initial facility inventory & batch."""
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    _validate_iso_date(payload["expiry_date"], allow_past=False)
    today_iso = date.today().isoformat()
    now_iso = _utc_now_iso()

    storage_req = (
        "cold_chain" if payload.get("cold_chain_required") else payload["storage_requirement"]
    )
    name_clean = payload["name"].strip()
    form_clean = payload["formulation"].strip()
    strength_clean = payload["strength"].strip()

    with db.write_transaction() as cur:
        cur.execute(
            "SELECT id, cold_chain_capable, name FROM facilities WHERE id = ? AND dataset_mode = ?",
            (payload["facility_id"], dataset_mode),
        )
        fac = cur.fetchone()
        if not fac:
            raise HTTPException(status_code=404, detail="Selected healthcare facility not found.")

        if storage_req == "cold_chain" and not fac["cold_chain_capable"]:
            raise HTTPException(
                status_code=400,
                detail=f"{fac['name']} does not support cold-chain storage.",
            )

        # Prevent duplicate medicine formulations in this session / catalog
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
                payload["unit"].strip(),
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
                payload["facility_id"],
                med_id,
                payload["batch_number"].strip(),
                qty,
                payload["expiry_date"],
                today_iso,
                storage_req,
                float(payload["unit_cost"]),
            ),
        )

        _record_movement_and_audit(
            cur,
            session_id=session_id,
            facility_id=payload["facility_id"],
            medicine_id=med_id,
            batch_id=batch_id,
            movement_type="initial_stock",
            quantity_delta=qty,
            balance_after=qty,
            reason=f"Added new medicine {name_clean} ({strength_clean}) batch {payload['batch_number'].strip()}",
            reference_id=batch_id,
            now_iso=now_iso,
        )

    invalidate_session_cache(session_id)
    return {
        "medicine_id": med_id,
        "facility_id": payload["facility_id"],
        "batch_id": batch_id,
        "usable_quantity": qty,
    }


def add_inventory_batch(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Add a new batch for an existing medicine at a facility (creating inventory row if needed)."""
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    _validate_iso_date(payload["expiry_date"], allow_past=False)
    now_iso = _utc_now_iso()
    today_iso = date.today().isoformat()

    with db.write_transaction() as cur:
        cur.execute(
            "SELECT id, cold_chain_capable, name FROM facilities WHERE id = ? AND dataset_mode = ?",
            (payload["facility_id"], dataset_mode),
        )
        fac = cur.fetchone()
        if not fac:
            raise HTTPException(status_code=404, detail="Facility not found.")

        cur.execute(
            """
            SELECT * FROM medicines
            WHERE id = ? AND dataset_mode = ? AND (session_id IS NULL OR session_id = ?)
            """,
            (payload["medicine_id"], dataset_mode, session_id),
        )
        med = cur.fetchone()
        if not med:
            raise HTTPException(status_code=404, detail="Medicine formulation not found.")

        if med["storage_requirement"] == "cold_chain" and not fac["cold_chain_capable"]:
            raise HTTPException(
                status_code=400,
                detail=f"{fac['name']} is not cold-chain capable for {med['name']}.",
            )

        cur.execute(
            "SELECT * FROM inventory WHERE session_id = ? AND facility_id = ? AND medicine_id = ?",
            (session_id, payload["facility_id"], payload["medicine_id"]),
        )
        inv = cur.fetchone()
        unit_cost = float(
            payload["unit_cost"] if payload.get("unit_cost") is not None else med["unit_cost"]
        )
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
            cur.execute(
                "UPDATE inventory SET is_archived = 0, updated_at = ? WHERE id = ?",
                (now_iso, inv["id"]),
            )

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
                payload["facility_id"],
                payload["medicine_id"],
                payload["batch_number"].strip(),
                qty,
                payload["expiry_date"],
                today_iso,
                med["storage_requirement"],
                unit_cost,
            ),
        )

        new_balance = _pair_usable_balance(
            cur, session_id, payload["facility_id"], payload["medicine_id"]
        )
        _record_movement_and_audit(
            cur,
            session_id=session_id,
            facility_id=payload["facility_id"],
            medicine_id=payload["medicine_id"],
            batch_id=batch_id,
            movement_type="batch_added",
            quantity_delta=qty,
            balance_after=new_balance,
            reason=f"Added batch {payload['batch_number'].strip()} (+{qty} {med['unit']}, exp {payload['expiry_date']})",
            reference_id=batch_id,
            now_iso=now_iso,
        )

    invalidate_session_cache(session_id)
    return {"batch_id": batch_id, "usable_quantity": new_balance}


def adjust_inventory_stock(session: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Perform a validated positive or negative stock adjustment without allowing negative inventory."""
    if not payload.get("confirm"):
        raise HTTPException(
            status_code=400, detail="Explicit confirmation (confirm=true) is required."
        )
    session_id = session["id"]
    delta = float(payload["quantity_delta"])
    today_iso = date.today().isoformat()
    now_iso = _utc_now_iso()

    with db.write_transaction() as cur:
        cur.execute(
            "SELECT unit FROM medicines WHERE id = ?",
            (payload["medicine_id"],),
        )
        med_row = cur.fetchone()
        med_unit = med_row["unit"] if med_row else "units"
        signed_mag = validate_package_quantity(abs(delta), med_unit, "Adjustment delta")
        delta = signed_mag if delta > 0 else -signed_mag

        cur.execute(
            """
            SELECT * FROM medicine_batches
            WHERE session_id = ? AND facility_id = ? AND medicine_id = ? AND expiry_date >= ?
            ORDER BY expiry_date ASC
            """,
            (session_id, payload["facility_id"], payload["medicine_id"], today_iso),
        )
        batches = cur.fetchall()
        if not batches:
            raise HTTPException(
                status_code=404, detail="No active non-expired batches found for this medicine."
            )

        target_batch_id: str | None = payload.get("batch_id")
        if delta < 0:
            need = abs(delta)
            total_avail = sum(
                max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
                for b in batches
            )
            if total_avail < need:
                raise HTTPException(
                    status_code=409,
                    detail=f"Adjustment rejected: usable stock ({total_avail}) cannot become negative.",
                )
            remaining_to_deduct = need
            ordered = (
                [b for b in batches if b["id"] == target_batch_id]
                if target_batch_id
                else batches
            )
            if target_batch_id and not ordered:
                raise HTTPException(status_code=404, detail="Specified batch not found.")
            for b in ordered:
                avail = max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
                if avail <= 0:
                    continue
                deduct = min(avail, remaining_to_deduct)
                cur.execute(
                    "UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand - ? WHERE id = ?",
                    (deduct, b["id"]),
                )
                remaining_to_deduct -= deduct
                if remaining_to_deduct <= 1e-6:
                    break
            if remaining_to_deduct > 1e-6:
                raise HTTPException(
                    status_code=409,
                    detail="Selected batch has insufficient unreserved stock for negative adjustment.",
                )
        else:
            target = (
                next((b for b in batches if b["id"] == target_batch_id), None)
                if target_batch_id
                else batches[-1]
            )
            if not target:
                raise HTTPException(status_code=404, detail="Target batch not found.")
            target_batch_id = target["id"]
            cur.execute(
                "UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand + ? WHERE id = ?",
                (delta, target["id"]),
            )

        new_balance = _pair_usable_balance(
            cur, session_id, payload["facility_id"], payload["medicine_id"]
        )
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
        raise HTTPException(
            status_code=400, detail="Explicit confirmation (confirm=true) is required."
        )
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
        cur.execute(
            "SELECT unit FROM medicines WHERE id = ?",
            (payload["medicine_id"],),
        )
        med_row = cur.fetchone()
        med_unit = med_row["unit"] if med_row else "units"
        qty = validate_package_quantity(qty, med_unit, "Dispensed quantity")

        cur.execute(
            """
            SELECT * FROM medicine_batches
            WHERE session_id = ? AND facility_id = ? AND medicine_id = ? AND expiry_date >= ?
            ORDER BY expiry_date ASC
            """,
            (session_id, payload["facility_id"], payload["medicine_id"], today_iso),
        )
        batches = cur.fetchall()
        total_avail = sum(
            max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
            for b in batches
        )
        if total_avail < qty:
            raise HTTPException(
                status_code=409,
                detail=f"Cannot record {qty} units consumed: only {total_avail} usable units available.",
            )

        rem = qty
        last_batch_id: str | None = None
        for b in batches:
            avail = max(0.0, float(b["quantity_on_hand"]) - float(b["quantity_reserved"]))
            if avail <= 0:
                continue
            deduct = min(avail, rem)
            cur.execute(
                "UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand - ? WHERE id = ?",
                (deduct, b["id"]),
            )
            last_batch_id = b["id"]
            rem -= deduct
            if rem <= 1e-6:
                break

        # Upsert session-isolated historical consumption row
        cur.execute(
            """
            SELECT id FROM historical_consumption
            WHERE dataset_mode = ? AND session_id = ? AND facility_id = ? AND medicine_id = ? AND consumption_date = ?
            """,
            (dataset_mode, session_id, payload["facility_id"], payload["medicine_id"], c_date),
        )
        existing_hist = cur.fetchone()
        if existing_hist:
            cur.execute(
                "UPDATE historical_consumption SET quantity_consumed = quantity_consumed + ? WHERE id = ?",
                (qty, existing_hist["id"]),
            )
        else:
            cur.execute(
                """
                INSERT INTO historical_consumption (
                    id, dataset_mode, session_id, facility_id, medicine_id, consumption_date, quantity_consumed
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"HIST-{uuid.uuid4().hex[:12]}",
                    dataset_mode,
                    session_id,
                    payload["facility_id"],
                    payload["medicine_id"],
                    c_date,
                    qty,
                ),
            )

        new_balance = _pair_usable_balance(
            cur, session_id, payload["facility_id"], payload["medicine_id"]
        )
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


def edit_medicine_metadata(
    session: dict[str, Any], medicine_id: str, payload: dict[str, Any]
) -> dict[str, Any]:
    """Edit permitted medicine & facility-inventory metadata (safety stock, demand estimate, cost)."""
    if not payload.get("confirm"):
        raise HTTPException(
            status_code=400, detail="Explicit confirmation (confirm=true) is required."
        )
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

        # Update session-owned medicine master attributes if custom medicine
        if med["session_id"] == session_id:
            new_cat = payload.get("category") or med["category"]
            new_cost = (
                float(payload["unit_cost"])
                if payload.get("unit_cost") is not None
                else float(med["unit_cost"])
            )
            new_stor = payload.get("storage_requirement") or med["storage_requirement"]
            cur.execute(
                """
                UPDATE medicines
                SET category = ?, unit_cost = ?, storage_requirement = ?
                WHERE id = ? AND session_id = ?
                """,
                (new_cat, new_cost, new_stor, medicine_id, session_id),
            )
            if payload.get("unit_cost") is not None:
                cur.execute(
                    "UPDATE medicine_batches SET unit_cost = ? WHERE session_id = ? AND medicine_id = ?",
                    (new_cost, session_id, medicine_id),
                )

        new_safety = (
            float(payload["safety_stock"])
            if payload.get("safety_stock") is not None
            else float(inv["safety_stock"])
        )
        new_demand = (
            float(payload["initial_daily_demand"])
            if payload.get("initial_daily_demand") is not None
            else inv["initial_daily_demand"]
        )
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
        raise HTTPException(
            status_code=400, detail="Explicit confirmation (confirm=true) is required."
        )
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

        cur.execute(
            "UPDATE inventory SET is_archived = ?, updated_at = ? WHERE id = ?",
            (archived_flag, now_iso, inv["id"]),
        )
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


def list_stock_movements(
    session: dict[str, Any],
    facility_id: str | None = None,
    medicine_id: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    session_id = session["id"]
    sql = """
        SELECT sm.*, f.name AS facility_name, f.code AS facility_code,
               m.name AS medicine_name, m.unit, b.batch_number
        FROM stock_movements sm
        JOIN facilities f ON f.id = sm.facility_id
        JOIN medicines m ON m.id = sm.medicine_id
        LEFT JOIN medicine_batches b ON b.id = sm.batch_id
        WHERE sm.session_id = ?
    """
    params: list[Any] = [session_id]
    if facility_id and facility_id != "all":
        sql += " AND sm.facility_id = ?"
        params.append(facility_id)
    if medicine_id:
        sql += " AND sm.medicine_id = ?"
        params.append(medicine_id)
    sql += " ORDER BY sm.created_at DESC LIMIT ?"
    params.append(limit)

    with db.read_cursor() as cur:
        cur.execute(sql, tuple(params))
        return cur.fetchall()
