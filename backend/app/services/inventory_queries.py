"""Read-side inventory lookup, status classification, filtering, sorting, and pagination."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import Any

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts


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


def _fetch_batches_by_pair(session_id: str, today: date, today_iso: str) -> dict[tuple[str, str], list[dict[str, Any]]]:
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
    return batches_by_pair


def _classify_pair_stock_status(f: dict[str, Any]) -> str:
    if f["is_archived"]:
        return "Archived"
    if f["usable_stock"] <= 0 and f["predicted_daily_demand"] > 0:
        return "Stockout"
    if f["risk_level"] == "Critical":
        return "Critical"
    if f["risk_level"] == "High" or f["usable_stock"] < f["safety_stock"]:
        return "Low Stock"
    if f["usable_stock"] > f["safety_stock"] * 3.0 and (
        f["days_until_stockout"] is None or f["days_until_stockout"] > 28
    ):
        return "Surplus"
    return "Healthy"


def _derive_pair_statuses(
    f: dict[str, Any], pair_batches: list[dict[str, Any]]
) -> tuple[str, str, str | None, int | None, bool]:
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

    return _classify_pair_stock_status(f), expiry_status, earliest_expiry, days_to_expiry, bool(expired_batches)


def _matches_expiry_and_search(
    f: dict[str, Any], days_to_expiry: int | None, has_expired: bool, expiry_filter: str | None, search_low: str | None
) -> bool:
    if expiry_filter == "expiring_30" and (days_to_expiry is None or days_to_expiry > 30):
        return False
    if expiry_filter == "expiring_45" and (days_to_expiry is None or days_to_expiry > 45):
        return False
    if expiry_filter == "expired" and not has_expired:
        return False
    if search_low:
        haystack = (
            f"{f['medicine_name']} {f['medicine_code']} {f['formulation']} "
            f"{f['strength']} {f['facility_name']} {f['category']}"
        ).lower()
        return search_low in haystack
    return True


def _matches_inventory_filters(
    f: dict[str, Any],
    *,
    stock_status: str,
    days_to_expiry: int | None,
    has_expired: bool,
    facility_id: str | None,
    medicine_id: str | None,
    category: str | None,
    status_filter: str | None,
    expiry_filter: str | None,
    search_low: str | None,
    include_archived: bool,
) -> bool:
    if status_filter and status_filter != "all":
        want_archived = status_filter.lower() == "archived"
        if want_archived and not f["is_archived"]:
            return False
        if not want_archived and stock_status.lower() != status_filter.lower():
            return False
    elif f["is_archived"] and not include_archived:
        return False

    if facility_id and f["facility_id"] != facility_id:
        return False
    if medicine_id and medicine_id != "all" and f["medicine_id"] != medicine_id:
        return False
    if category and category != "all" and f["category"] != category:
        return False
    return _matches_expiry_and_search(f, days_to_expiry, has_expired, expiry_filter, search_low)


def _build_inventory_item(
    f: dict[str, Any],
    *,
    pair_batches: list[dict[str, Any]],
    earliest_expiry: str | None,
    days_to_expiry: int | None,
    expiry_status: str,
    stock_status: str,
) -> dict[str, Any]:
    return {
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
        "available_quantity": round(f["usable_stock"] + f["reserved_stock"], 2),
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


def _sort_and_paginate_inventory(
    items: list[dict[str, Any]], sort_by: str, sort_dir: str, page: int, page_size: int
) -> tuple[list[dict[str, Any]], int, int, int]:
    valid_sort_keys: dict[str, Callable[[dict[str, Any]], Any]] = {
        "medicine_name": lambda x: x["medicine_name"],
        "facility_name": lambda x: x["facility_name"],
        "usable_quantity": lambda x: x["usable_quantity"],
        "days_until_stockout": lambda x: x["days_until_stockout"] if x["days_until_stockout"] is not None else 9999.0,
        "earliest_expiry": lambda x: x["earliest_expiry"] or "9999-12-31",
        "stock_status": lambda x: x["stock_status"],
    }
    items.sort(key=valid_sort_keys.get(sort_by, valid_sort_keys["medicine_name"]), reverse=(sort_dir.lower() == "desc"))
    total = len(items)
    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = max(1, min(page, total_pages))
    start = (safe_page - 1) * page_size
    return items[start : start + page_size], total, safe_page, total_pages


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
    """Query, enrich, filter, sort, and paginate facility-medicine inventory records."""
    session_id = session["id"]
    show_archived = include_archived or bool(status_filter and status_filter.lower() == "archived")
    forecasts = compute_session_forecasts(
        session, horizon_days=14, facility_id=facility_id, include_archived=show_archived
    )
    today = date.today()
    batches_by_pair = _fetch_batches_by_pair(session_id, today, today.isoformat())

    items: list[dict[str, Any]] = []
    categories_set: set[str] = set()
    total_usable_units = 0.0
    total_valuation_inr = 0.0
    critical_or_expiring_count = 0
    archived_count = 0
    search_low = search.strip().lower() if search and search.strip() else None

    for f in forecasts:
        if f["is_archived"]:
            archived_count += 1
        categories_set.add(f["category"])
        pair_batches = batches_by_pair.get((f["facility_id"], f["medicine_id"]), [])
        stock_status, expiry_status, earliest_expiry, days_to_expiry, has_expired = _derive_pair_statuses(f, pair_batches)

        if not f["is_archived"]:
            total_usable_units += f["usable_stock"]
            total_valuation_inr += f["usable_stock"] * f["unit_cost"]
            if stock_status in ("Stockout", "Critical") or expiry_status == "Near Expiry":
                critical_or_expiring_count += 1

        if not _matches_inventory_filters(
            f,
            stock_status=stock_status,
            days_to_expiry=days_to_expiry,
            has_expired=has_expired,
            facility_id=facility_id,
            medicine_id=medicine_id,
            category=category,
            status_filter=status_filter,
            expiry_filter=expiry_filter,
            search_low=search_low,
            include_archived=include_archived,
        ):
            continue

        items.append(
            _build_inventory_item(
                f,
                pair_batches=pair_batches,
                earliest_expiry=earliest_expiry,
                days_to_expiry=days_to_expiry,
                expiry_status=expiry_status,
                stock_status=stock_status,
            )
        )

    paged_items, total, safe_page, total_pages = _sort_and_paginate_inventory(items, sort_by, sort_dir, page, page_size)
    return {
        "summary": {
            "total_skus": len([f for f in forecasts if not f["is_archived"]]),
            "total_usable_units": round(total_usable_units, 1),
            "total_valuation_inr": round(total_valuation_inr, 2),
            "critical_or_expiring_count": critical_or_expiring_count,
            "archived_count": archived_count,
        },
        "items": paged_items,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "categories": sorted(categories_set),
    }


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
