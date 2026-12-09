"""Parameterized dynamic inventory query and aggregation helpers for AI Assistant."""

from __future__ import annotations

from typing import Any

from app.services.inventory_service import list_inventory


def _matches_tool_item(
    i: dict[str, Any],
    *,
    medicine_id: str | None,
    storage_requirement: str | None,
    below_safety_stock: bool,
    min_quantity: float | None,
    max_quantity: float | None,
    expiring_within_days: int | None,
) -> bool:
    if medicine_id and i["medicine_id"] != medicine_id:
        return False
    if storage_requirement and i["storage_requirement"] != storage_requirement:
        return False
    qty = float(i["usable_quantity"])
    if below_safety_stock and qty >= float(i["safety_stock"]):
        return False
    if min_quantity is not None and qty < float(min_quantity):
        return False
    if max_quantity is not None and qty > float(max_quantity):
        return False
    if expiring_within_days is not None:
        d_exp = i["days_to_earliest_expiry"]
        return d_exp is not None and int(d_exp) <= int(expiring_within_days)
    return True


def _filter_tool_inventory_items(
    items: list[dict[str, Any]],
    *,
    medicine_id: str | None,
    storage_requirement: str | None,
    below_safety_stock: bool,
    min_quantity: float | None,
    max_quantity: float | None,
    expiring_within_days: int | None,
) -> list[dict[str, Any]]:
    return [
        i
        for i in items
        if _matches_tool_item(
            i,
            medicine_id=medicine_id,
            storage_requirement=storage_requirement,
            below_safety_stock=below_safety_stock,
            min_quantity=min_quantity,
            max_quantity=max_quantity,
            expiring_within_days=expiring_within_days,
        )
    ]


def _sort_tool_inventory_items(items: list[dict[str, Any]], sort_by: str, sort_dir: str) -> list[dict[str, Any]]:
    if sort_by == "valuation_inr":
        return sorted(items, key=lambda x: float(x["valuation_inr"]), reverse=(sort_dir == "desc"))
    if sort_by == "days_to_earliest_expiry":
        return sorted(
            items,
            key=lambda x: x["days_to_earliest_expiry"] if x["days_to_earliest_expiry"] is not None else 9999,
            reverse=(sort_dir == "desc"),
        )
    return items


def _build_formulation_groups(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    groups: dict[tuple[str, str, str, str], dict[str, Any]] = {}
    for i in items:
        key = (i["medicine_name"], i["formulation"], i["strength"], i["unit"])
        grp = groups.setdefault(
            key,
            {
                "medicine_name": i["medicine_name"],
                "formulation": i["formulation"],
                "strength": i["strength"],
                "unit": i["unit"],
                "facilities_count": 0,
                "usable_stock": 0.0,
                "reserved_stock": 0.0,
                "expired_stock": 0.0,
                "on_hand_stock": 0.0,
                "valuation_inr": 0.0,
            },
        )
        grp["facilities_count"] += 1
        grp["usable_stock"] = round(grp["usable_stock"] + float(i["usable_quantity"]), 2)
        grp["reserved_stock"] = round(grp["reserved_stock"] + float(i["reserved_quantity"]), 2)
        grp["expired_stock"] = round(grp["expired_stock"] + float(i["expired_quantity"]), 2)
        grp["on_hand_stock"] = round(grp["usable_stock"] + grp["reserved_stock"], 2)
        grp["valuation_inr"] = round(grp["valuation_inr"] + float(i["valuation_inr"]), 2)
    return list(groups.values())


def _summarize_unit_totals(items: list[dict[str, Any]], compatible_units: bool) -> dict[str, float | None]:
    if not compatible_units:
        return {
            "usable": None,
            "reserved": None,
            "expired": None,
            "on_hand": None,
            "gross": None,
            "avg": None,
        }
    total_usable = round(sum(float(i["usable_quantity"]) for i in items), 2)
    total_reserved = round(sum(float(i["reserved_quantity"]) for i in items), 2)
    total_expired = round(sum(float(i["expired_quantity"]) for i in items), 2)
    total_on_hand = round(total_usable + total_reserved, 2)
    total_gross = round(total_on_hand + total_expired, 2)
    avg_qty = round(total_usable / len(items), 2) if items else None
    return {
        "usable": total_usable,
        "reserved": total_reserved,
        "expired": total_expired,
        "on_hand": total_on_hand,
        "gross": total_gross,
        "avg": avg_qty,
    }


def _extreme_item_summary(item: dict[str, Any] | None) -> dict[str, Any] | None:
    if not item:
        return None
    return {
        "medicine": item["medicine_name"],
        "facility": item["facility_name"],
        "usable_stock": item["usable_quantity"],
        "unit": item["unit"],
    }


def tool_query_inventory(
    session: dict[str, Any],
    search: str | None = None,
    facility_id: str | None = None,
    medicine_id: str | None = None,
    category: str | None = None,
    stock_status: str | None = None,
    storage_requirement: str | None = None,
    below_safety_stock: bool = False,
    min_quantity: float | None = None,
    max_quantity: float | None = None,
    expiring_within_days: int | None = None,
    sort_by: str = "usable_quantity",
    sort_dir: str = "asc",
    limit: int = 12,
    agg: str = "list",
) -> dict[str, Any]:
    """Parameterized, session-scoped inventory query supporting filters, sorts, and aggregations."""
    safe_limit = max(1, min(int(limit), 25))
    inv_sort = sort_by if sort_by in {"medicine_name", "facility_name", "usable_quantity", "days_until_stockout"} else "usable_quantity"
    inv = list_inventory(
        session=session,
        facility_id=facility_id,
        category=category,
        status_filter=stock_status,
        search=search,
        expiry_filter=None,
        sort_by=inv_sort,
        sort_dir=sort_dir,
        page=1,
        page_size=250,
    )
    items = _filter_tool_inventory_items(
        inv["items"],
        medicine_id=medicine_id,
        storage_requirement=storage_requirement,
        below_safety_stock=below_safety_stock,
        min_quantity=min_quantity,
        max_quantity=max_quantity,
        expiring_within_days=expiring_within_days,
    )
    items = _sort_tool_inventory_items(items, sort_by, sort_dir)

    units_set = {i["unit"] for i in items}
    compatible_units = len(units_set) == 1
    unit_totals = _summarize_unit_totals(items, compatible_units)
    min_item = min(items, key=lambda x: float(x["usable_quantity"])) if items else None
    max_item = max(items, key=lambda x: float(x["usable_quantity"])) if items else None

    return {
        "agg": agg,
        "total_matches": len(items),
        "compatible_units": compatible_units,
        "common_unit": next(iter(units_set)) if compatible_units else None,
        "total_usable_units": unit_totals["usable"],
        "total_reserved_units": unit_totals["reserved"],
        "total_expired_units": unit_totals["expired"],
        "total_on_hand_units": unit_totals["on_hand"],
        "total_gross_units": unit_totals["gross"],
        "total_valuation_inr": round(sum(float(i["valuation_inr"]) for i in items), 2),
        "average_usable_units": unit_totals["avg"],
        "by_formulation": _build_formulation_groups(items),
        "min_item": _extreme_item_summary(min_item),
        "max_item": _extreme_item_summary(max_item),
        "network_summary": inv["summary"],
        "items": [
            {
                "medicine_id": i["medicine_id"],
                "medicine_name": i["medicine_name"],
                "formulation": i["formulation"],
                "strength": i["strength"],
                "category": i["category"],
                "storage_requirement": i["storage_requirement"],
                "facility_id": i["facility_id"],
                "facility_name": i["facility_name"],
                "facility_code": i["facility_code"],
                "usable_stock": i["usable_quantity"],
                "reserved_stock": i["reserved_quantity"],
                "expired_stock": i["expired_quantity"],
                "on_hand_stock": round(float(i["usable_quantity"]) + float(i["reserved_quantity"]), 2),
                "total_physical_stock": round(
                    float(i["usable_quantity"]) + float(i["reserved_quantity"]) + float(i["expired_quantity"]),
                    2,
                ),
                "safety_stock": i["safety_stock"],
                "unit": i["unit"],
                "unit_cost_inr": i["unit_cost"],
                "valuation_inr": i["valuation_inr"],
                "days_until_stockout": i["days_until_stockout"],
                "earliest_expiry": i["earliest_expiry"],
                "days_to_earliest_expiry": i["days_to_earliest_expiry"],
                "stock_status": i["stock_status"],
                "data_quality": i["data_quality"],
            }
            for i in items[:safe_limit]
        ],
    }
