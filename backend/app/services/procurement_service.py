"""Intelligent Procurement Planning service for PharmIQ."""

from __future__ import annotations

import math
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import HTTPException

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.redistribution_service import list_redistribution_proposals
from app.services.session_service import invalidate_session_cache
from app.utils.formatters import validate_package_quantity


def compute_procurement_plan(
    session: dict[str, Any],
    facility_id: str | None = None,
    urgency_filter: str | None = None,
) -> dict[str, Any]:
    """Generate procurement recommendations prioritizing feasible redistribution first."""
    session_id = session["id"]
    scenario = session.get("active_scenario") or {}
    extra_delay = int(scenario.get("supplier_delay_days", 0) or 0)
    today = date.today()

    forecasts = compute_session_forecasts(session, horizon_days=30, facility_id=facility_id)
    proposals = list_redistribution_proposals(session, auto_generate=True)

    # Sum feasible/active inbound redistribution per (recipient_facility_id, medicine_id)
    inbound_redist: dict[tuple[str, str], float] = {}
    for p in proposals:
        if p["status"] in ("proposed", "approved_reserved", "in_transit"):
            key = (p["recipient_facility_id"], p["medicine_id"])
            inbound_redist[key] = inbound_redist.get(key, 0.0) + float(p["quantity"])

    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT i.facility_id, i.medicine_id, s.id AS supplier_id, s.name AS supplier_name,
                   s.base_lead_time_days, s.reliability_score
            FROM inventory i
            LEFT JOIN suppliers s ON s.id = i.primary_supplier_id
            WHERE i.session_id = ?
            """,
            (session_id,),
        )
        sup_rows = cur.fetchall()

        cur.execute(
            """
            SELECT po.*, f.name AS facility_name, f.code AS facility_code,
                   m.name AS medicine_name, m.unit, s.name AS supplier_name
            FROM purchase_orders po
            JOIN facilities f ON f.id = po.facility_id
            JOIN medicines m ON m.id = po.medicine_id
            JOIN suppliers s ON s.id = po.supplier_id
            WHERE po.session_id = ?
            ORDER BY po.order_date DESC
            """,
            (session_id,),
        )
        existing_pos = cur.fetchall()

    sup_map = {(r["facility_id"], r["medicine_id"]): r for r in sup_rows}
    active_po_by_pair: dict[tuple[str, str], float] = {}
    for po in existing_pos:
        if po["status"] in ("recommended", "confirmed", "delayed"):
            key = (po["facility_id"], po["medicine_id"])
            active_po_by_pair[key] = active_po_by_pair.get(key, 0.0) + float(po["quantity"])

    recommendations: list[dict[str, Any]] = []
    total_estimated_cost = 0.0

    for f in forecasts:
        if f["predicted_daily_demand"] <= 0:
            continue
        pair = (f["facility_id"], f["medicine_id"])
        sup = sup_map.get(pair, {})
        lead_time = int(sup.get("base_lead_time_days") or 5) + extra_delay
        reliability = float(sup.get("reliability_score") or 0.90)

        active_po_qty = active_po_by_pair.get(pair, 0.0)
        # Cap redistribution offset at gross 30-day shortage so overlapping proposals never double-count
        gross_gap = max(0.0, (f["predicted_daily_demand"] * 30.0 + f["safety_stock"]) - f["usable_stock"] - active_po_qty)
        redist_offset = min(gross_gap, inbound_redist.get(pair, 0.0))

        # Target 30-day demand + safety stock
        target_stock = f["predicted_daily_demand"] * 30.0 + f["safety_stock"]
        net_gap = target_stock - f["usable_stock"] - active_po_qty - redist_offset

        # Skip if already well covered (no duplicate procurement!)
        if net_gap <= max(5.0, f["predicted_daily_demand"] * 3.0):
            continue

        # Round to sensible whole-unit order lot
        rec_qty = float(max(1, math.ceil(net_gap / 5.0) * 5))
        est_cost = round(rec_qty * f["unit_cost"], 2)
        total_estimated_cost += est_cost

        days_left = f["days_until_stockout"] if f["days_until_stockout"] is not None else 30.0
        if days_left <= lead_time or f["risk_level"] == "Critical":
            urgency = "Immediate"
            order_offset_days = 0
        elif days_left <= lead_time + 5 or f["risk_level"] == "High":
            urgency = "Urgent"
            order_offset_days = max(0, int(math.floor(days_left - lead_time)))
        else:
            urgency = "Planned"
            order_offset_days = max(1, int(math.floor(days_left - lead_time - 2)))

        suggested_order_date = (today + timedelta(days=order_offset_days)).isoformat()

        rationale_parts = [
            f"30-day target coverage is {int(round(target_stock))} {f['unit']} "
            f"(usable: {int(f['usable_stock'])}, active POs: {int(active_po_qty)})."
        ]
        if redist_offset > 0:
            rationale_parts.append(
                f"Prioritized {int(redist_offset)} {f['unit']} via inter-facility redistribution first, "
                f"reducing external purchase requirement."
            )
        rationale_parts.append(
            f"Supplier {sup.get('supplier_name', 'Primary')} lead time is {lead_time}d "
            f"({int(round(reliability * 100))}% reliability)."
        )

        rec_item = {
            "facility_id": f["facility_id"],
            "facility_code": f["facility_code"],
            "facility_name": f["facility_name"],
            "medicine_id": f["medicine_id"],
            "medicine_code": f["medicine_code"],
            "medicine_name": f["medicine_name"],
            "unit": f["unit"],
            "current_usable_stock": f["usable_stock"],
            "safety_stock": f["safety_stock"],
            "predicted_daily_demand": f["predicted_daily_demand"],
            "days_until_stockout": f["days_until_stockout"],
            "active_po_quantity": round(active_po_qty, 2),
            "redistribution_offset_quantity": round(redist_offset, 2),
            "recommended_quantity": rec_qty,
            "estimated_cost": est_cost,
            "supplier_id": sup.get("supplier_id") or "SUP-01",
            "supplier_name": sup.get("supplier_name") or "Apex Pharma Distributors",
            "supplier_lead_time_days": lead_time,
            "supplier_reliability": reliability,
            "suggested_order_date": suggested_order_date,
            "urgency": urgency,
            "rationale": " ".join(rationale_parts),
        }

        if urgency_filter and urgency_filter != "all" and urgency.lower() != urgency_filter.lower():
            continue
        recommendations.append(rec_item)

    urg_rank = {"Immediate": 0, "Urgent": 1, "Planned": 2}
    recommendations.sort(key=lambda r: (urg_rank.get(r["urgency"], 9), -r["estimated_cost"]))

    return {
        "summary": {
            "total_recommendations": len(recommendations),
            "immediate_count": sum(1 for r in recommendations if r["urgency"] == "Immediate"),
            "total_estimated_cost": round(total_estimated_cost, 2),
            "redistribution_savings_units": round(
                sum(r["redistribution_offset_quantity"] for r in recommendations), 2
            ),
        },
        "recommendations": recommendations,
        "purchase_orders": existing_pos,
    }


def create_simulated_purchase_order(
    session: dict[str, Any],
    facility_id: str,
    medicine_id: str,
    quantity: float,
    confirm: bool,
) -> dict[str, Any]:
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation (confirm=true) is required to simulate a purchase order.",
        )
    session_id = session["id"]
    today = date.today()
    now_iso = datetime.now(UTC).isoformat()

    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT i.primary_supplier_id, m.unit_cost, m.name AS medicine_name, m.unit,
                   s.base_lead_time_days, f.name AS facility_name
            FROM inventory i
            JOIN medicines m ON m.id = i.medicine_id
            JOIN facilities f ON f.id = i.facility_id
            LEFT JOIN suppliers s ON s.id = i.primary_supplier_id
            WHERE i.session_id = ? AND i.facility_id = ? AND i.medicine_id = ?
            """,
            (session_id, facility_id, medicine_id),
        )
        row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Facility-medicine inventory record not found.")

    sup_id = row["primary_supplier_id"] or "SUP-01"
    lead_days = int(row["base_lead_time_days"] or 5)
    quantity = validate_package_quantity(quantity, row["unit"], "Purchase order quantity")
    unit_cost = float(row["unit_cost"])
    total_cost = round(quantity * unit_cost, 2)
    po_id = f"PO-{uuid.uuid4().hex[:10]}"

    with db.write_transaction() as cur:
        # Prevent duplicate confirmed PO created identically for same facility-medicine
        cur.execute(
            """
            SELECT id FROM purchase_orders
            WHERE session_id = ? AND facility_id = ? AND medicine_id = ?
              AND status IN ('confirmed', 'delayed') AND order_date = ?
            """,
            (session_id, facility_id, medicine_id, today.isoformat()),
        )
        if cur.fetchone():
            raise HTTPException(
                status_code=409,
                detail="A simulated purchase order for this medicine and facility was already placed today.",
            )

        cur.execute(
            """
            INSERT INTO purchase_orders (
                id, session_id, facility_id, medicine_id, supplier_id, quantity,
                unit_cost, total_cost, order_date, expected_delivery_date,
                delay_days, status, is_simulated, rationale
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'confirmed', 1, ?)
            """,
            (
                po_id,
                session_id,
                facility_id,
                medicine_id,
                sup_id,
                quantity,
                unit_cost,
                total_cost,
                today.isoformat(),
                (today + timedelta(days=lead_days)).isoformat(),
                "Simulated procurement order generated from PharmIQ Procurement Planning",
            ),
        )
        cur.execute(
            """
            INSERT INTO audit_events (id, session_id, event_type, entity_type, entity_id, summary, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                session_id,
                "simulated_po_created",
                "purchase_order",
                po_id,
                f"Simulated PO for {int(quantity)} {row['unit']} of {row['medicine_name']} at {row['facility_name']}",
                "{}",
                now_iso,
            ),
        )

    invalidate_session_cache(session_id)
    return {
        "id": po_id,
        "facility_id": facility_id,
        "medicine_id": medicine_id,
        "quantity": quantity,
        "total_cost": total_cost,
        "expected_delivery_date": (today + timedelta(days=lead_days)).isoformat(),
        "status": "confirmed",
        "is_simulated": True,
    }
