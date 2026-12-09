"""Gemini SDK function declarations and allowlisted read-only tool dispatcher."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from app.services.ai_tools import (
    tool_analyze_scenario_or_whatif,
    tool_compare_facilities,
    tool_cross_match_expiry_and_shortage,
    tool_explain_forecast,
    tool_find_redistribution_opportunities,
    tool_get_analytics_summary,
    tool_get_expiry_risks,
    tool_get_movements_and_batches,
    tool_get_procurement_recommendations,
    tool_get_stockout_risks,
    tool_query_inventory,
)

_TOOL_SPECS: tuple[tuple[str, str, dict[str, tuple[str, str]]], ...] = (
    (
        "query_inventory",
        "Search, filter, sort, count, sum INR valuation, or aggregate session medicine inventory.",
        {
            "search": ("STRING", "Medicine name, generic, or code"),
            "facility_id": ("STRING", "Facility ID such as FAC-01"),
            "medicine_id": ("STRING", "Medicine ID such as MED-01"),
            "category": ("STRING", "Medicine therapeutic category"),
            "stock_status": ("STRING", "Critical, Low Stock, Healthy, Surplus, Stockout"),
            "storage_requirement": ("STRING", "ambient, cold_chain, controlled"),
            "below_safety_stock": ("BOOLEAN", "True to filter usable < safety stock"),
            "min_quantity": ("NUMBER", "Optional minimum usable stock threshold"),
            "max_quantity": ("NUMBER", "Optional maximum usable stock threshold"),
            "expiring_within_days": ("INTEGER", "Filter batches expiring within N days"),
            "sort_by": ("STRING", "usable_quantity, valuation_inr, days_until_stockout, days_to_earliest_expiry"),
            "sort_dir": ("STRING", "asc or desc"),
            "limit": ("INTEGER", "Max items 1..25"),
            "agg": ("STRING", "list, count, sum_valuation, avg_quantity, min_max"),
        },
    ),
    (
        "get_stockout_risks",
        "Get stockout predictions over 7, 14, or 30 days with risk classification and MAE.",
        {
            "horizon_days": ("INTEGER", "7, 14, or 30"),
            "facility_id": ("STRING", "Optional facility filter"),
            "medicine_id": ("STRING", "Optional medicine filter"),
            "risk_level": ("STRING", "Critical, High, Moderate, Low"),
            "sort_by": ("STRING", "risk, shortage, demand, days_left"),
            "limit": ("INTEGER", "Max rows 1..20"),
        },
    ),
    (
        "explain_forecast",
        "Explain Ridge regression vs moving average formula, inputs, thresholds, and MAE for a SKU.",
        {
            "medicine_id": ("STRING", "Medicine ID"),
            "facility_id": ("STRING", "Facility ID"),
            "horizon_days": ("INTEGER", "7, 14, or 30"),
        },
    ),
    (
        "get_expiry_risks",
        "Get FEFO near-expiry batches, expired stock, INR wastage, and redistribution eligibility.",
        {
            "window_days": ("INTEGER", "30, 45, 60, or 90"),
            "facility_id": ("STRING", "Optional facility ID"),
            "medicine_id": ("STRING", "Optional medicine ID"),
            "only_redistribution_eligible": ("BOOLEAN", "Filter transfer-eligible surplus"),
            "only_expired": ("BOOLEAN", "Filter already expired quarantined batches"),
        },
    ),
    (
        "find_redistribution_opportunities",
        "Get validated transfer proposals with donor/recipient before-after impact, 7 safety rules, ETA, and INR cost.",
        {
            "medicine_id": ("STRING", "Optional medicine ID"),
            "facility_id": ("STRING", "Optional donor or recipient facility ID"),
            "status": ("STRING", "all, proposed, approved_reserved, in_transit, completed"),
        },
    ),
    (
        "cross_match_expiry_and_shortage",
        "Find medicines nearing expiry at one hospital that can prevent a shortage at another hospital and their cost.",
        {"limit": ("INTEGER", "Max matches")},
    ),
    (
        "compare_facilities",
        "Compare all healthcare facilities overall or compare stock/demand for a specific medicine.",
        {"medicine_id": ("STRING", "Optional medicine ID for SKU comparison")},
    ),
    (
        "get_procurement_recommendations",
        "Get 30-day procurement recommendations after redistribution offsets, supplier lead times, and INR cost.",
        {
            "facility_id": ("STRING", "Optional facility ID"),
            "medicine_id": ("STRING", "Optional medicine ID"),
            "urgency": ("STRING", "Immediate, Urgent, Planned"),
        },
    ),
    (
        "get_movements_and_batches",
        "Get recent inventory stock movements, additions, adjustments, and dispensing logs.",
        {
            "facility_id": ("STRING", "Optional facility ID"),
            "medicine_id": ("STRING", "Optional medicine ID"),
        },
    ),
    (
        "analyze_scenario_or_whatif",
        "Analyze active simulation scenario vs baseline, or run read-only hypothetical what-if demand/delay/reduction.",
        {
            "demand_multiplier": ("NUMBER", "Optional what-if multiplier e.g. 2.0"),
            "supplier_delay_days": ("INTEGER", "Optional supplier delay days"),
            "inventory_reduction_pct": ("NUMBER", "Optional stock reduction %"),
            "facility_id": ("STRING", "Optional facility ID"),
        },
    ),
    (
        "get_analytics_summary",
        "Get overall INR inventory valuation by category and completed transfer savings.",
        {},
    ),
)


def execute_tool_call(
    session: dict[str, Any],
    name: str,
    args: dict[str, Any],
) -> dict[str, Any]:
    """Dispatch allowlisted read-only backend tool calls."""
    handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
        "query_inventory": lambda a: tool_query_inventory(
            session,
            search=a.get("search"),
            facility_id=a.get("facility_id"),
            medicine_id=a.get("medicine_id"),
            category=a.get("category"),
            stock_status=a.get("stock_status"),
            storage_requirement=a.get("storage_requirement"),
            below_safety_stock=bool(a.get("below_safety_stock", False)),
            min_quantity=a.get("min_quantity"),
            max_quantity=a.get("max_quantity"),
            expiring_within_days=a.get("expiring_within_days"),
            sort_by=str(a.get("sort_by", "usable_quantity")),
            sort_dir=str(a.get("sort_dir", "asc")),
            limit=int(a.get("limit", 12)),
            agg=str(a.get("agg", "list")),
        ),
        "get_stockout_risks": lambda a: tool_get_stockout_risks(
            session,
            horizon_days=int(a.get("horizon_days", 14)),
            facility_id=a.get("facility_id"),
            medicine_id=a.get("medicine_id"),
            risk_level=a.get("risk_level"),
            sort_by=str(a.get("sort_by", "risk")),
            limit=int(a.get("limit", 10)),
        ),
        "explain_forecast": lambda a: tool_explain_forecast(
            session,
            medicine_id=a.get("medicine_id"),
            facility_id=a.get("facility_id"),
            horizon_days=int(a.get("horizon_days", 14)),
        ),
        "get_expiry_risks": lambda a: tool_get_expiry_risks(
            session,
            window_days=int(a.get("window_days", 45)),
            facility_id=a.get("facility_id"),
            medicine_id=a.get("medicine_id"),
            only_redistribution_eligible=bool(a.get("only_redistribution_eligible", False)),
            only_expired=bool(a.get("only_expired", False)),
            limit=int(a.get("limit", 12)),
        ),
        "find_redistribution_opportunities": lambda a: tool_find_redistribution_opportunities(
            session,
            medicine_id=a.get("medicine_id"),
            facility_id=a.get("facility_id"),
            status=str(a.get("status", "all")),
            limit=int(a.get("limit", 10)),
        ),
        "cross_match_expiry_and_shortage": lambda a: tool_cross_match_expiry_and_shortage(
            session, limit=int(a.get("limit", 8))
        ),
        "compare_facilities": lambda a: tool_compare_facilities(session, medicine_id=a.get("medicine_id")),
        "get_procurement_recommendations": lambda a: tool_get_procurement_recommendations(
            session,
            facility_id=a.get("facility_id"),
            medicine_id=a.get("medicine_id"),
            urgency=a.get("urgency"),
            limit=int(a.get("limit", 10)),
        ),
        "get_movements_and_batches": lambda a: tool_get_movements_and_batches(
            session,
            facility_id=a.get("facility_id"),
            medicine_id=a.get("medicine_id"),
            limit=int(a.get("limit", 12)),
        ),
        "analyze_scenario_or_whatif": lambda a: tool_analyze_scenario_or_whatif(
            session,
            demand_multiplier=a.get("demand_multiplier"),
            supplier_delay_days=a.get("supplier_delay_days"),
            inventory_reduction_pct=a.get("inventory_reduction_pct"),
            facility_id=a.get("facility_id"),
        ),
        "get_analytics_summary": lambda _a: tool_get_analytics_summary(session),
    }
    fn = handlers.get(name)
    if not fn:
        return {"error": f"Unknown tool: {name}"}
    return fn(args or {})


def build_gemini_tool_declarations(types_mod: Any) -> Any:
    """Build Google Gen AI SDK FunctionDeclaration schema bundle from _TOOL_SPECS."""
    declarations = [
        types_mod.FunctionDeclaration(
            name=name,
            description=desc,
            parameters=types_mod.Schema(
                type="OBJECT",
                properties={k: types_mod.Schema(type=p_type, description=p_desc) for k, (p_type, p_desc) in props.items()},
            ),
        )
        for name, desc, props in _TOOL_SPECS
    ]
    return types_mod.Tool(function_declarations=declarations)
