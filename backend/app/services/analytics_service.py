"""Dashboard overview, analytics aggregation, and INR CSV export service."""

from __future__ import annotations

import csv
import io
from datetime import UTC, datetime
from typing import Any

from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.services.expiry_service import compute_expiry_intelligence
from app.services.procurement_service import compute_procurement_plan
from app.services.redistribution_service import (
    compute_projected_relief_summary,
    list_redistribution_proposals,
)

_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _sanitize_csv_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula triggers on untrusted string CSV cells (CWE-1236)."""
    if isinstance(value, str) and value.startswith(_CSV_FORMULA_PREFIXES):
        return f"'{value}"
    return value


def compute_dashboard_overview(
    session: dict[str, Any],
    facility_id: str | None = None,
    medicine_id: str | None = None,
) -> dict[str, Any]:
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    forecasts = compute_session_forecasts(session, horizon_days=14, facility_id=facility_id)
    expiry = compute_expiry_intelligence(session, window_days=45, facility_id=facility_id)
    proposals = list_redistribution_proposals(session, auto_generate=True)

    with db.read_cursor() as cur:
        cur.execute("SELECT COUNT(*) AS cnt FROM facilities WHERE dataset_mode = ?", (dataset_mode,))
        fac_cnt = int((cur.fetchone() or {}).get("cnt", 0))
        cur.execute(
            """
            SELECT COUNT(DISTINCT i.medicine_id) AS cnt
            FROM inventory i
            JOIN medicines m ON m.id = i.medicine_id
            WHERE i.session_id = ? AND i.is_archived = 0 AND m.is_archived = 0
            """,
            (session_id,),
        )
        med_cnt = int((cur.fetchone() or {}).get("cnt", 0))
        cur.execute(
            "SELECT * FROM simulated_transfers WHERE session_id = ? AND status = 'completed'",
            (session_id,),
        )
        completed_transfers = cur.fetchall()

    critical_count = sum(1 for f in forecasts if f["risk_level"] == "Critical")
    high_count = sum(1 for f in forecasts if f["risk_level"] == "High")
    near_expiry_batches = expiry["summary"]["near_expiry_batches"]

    # Build medicine options so users can view medicine-specific demand without combining heterogeneous units
    med_options_map: dict[str, dict[str, str]] = {}
    for f in forecasts:
        med_options_map.setdefault(
            f["medicine_id"],
            {
                "id": f["medicine_id"],
                "name": f"{f['medicine_name']} ({f['strength']})",
                "unit": f["unit"],
            },
        )
    medicine_options = sorted(med_options_map.values(), key=lambda x: x["name"])

    chart_forecasts = (
        [f for f in forecasts if f["medicine_id"] == medicine_id]
        if medicine_id and medicine_id != "all"
        else forecasts
    )
    outlook_unit_label = (
        f"{chart_forecasts[0]['unit']}/day"
        if (medicine_id and medicine_id != "all" and chart_forecasts)
        else "Aggregate Network Unit Index (heterogeneous units)"
    )

    date_buckets: dict[str, dict[str, Any]] = {}
    for f in chart_forecasts:
        for pt in f["chart_series"]:
            b = date_buckets.setdefault(
                pt["date"],
                {
                    "date": pt["date"],
                    "historical": 0.0,
                    "forecast": 0.0,
                    "has_hist": False,
                    "has_fcst": False,
                },
            )
            if pt["historical"] is not None:
                b["historical"] += float(pt["historical"])
                b["has_hist"] = True
            if pt["forecast"] is not None:
                b["forecast"] += float(pt["forecast"])
                b["has_fcst"] = True

    demand_outlook = []
    for dt in sorted(date_buckets.keys()):
        b = date_buckets[dt]
        demand_outlook.append(
            {
                "date": dt,
                "historical": round(b["historical"], 1) if b["has_hist"] else None,
                "forecast": round(b["forecast"], 1) if b["has_fcst"] else None,
            }
        )

    priority_actions: list[dict[str, Any]] = []
    for f in forecasts[:4]:
        if f["risk_level"] in ("Critical", "High"):
            priority_actions.append(
                {
                    "id": f"risk-{f['facility_id']}-{f['medicine_id']}",
                    "type": "stockout",
                    "severity": f["risk_level"],
                    "facility_id": f["facility_id"],
                    "medicine_id": f["medicine_id"],
                    "title": f"{f['medicine_name']} ({f['strength']})",
                    "subtitle": f"{f['facility_name']} · {f['days_until_stockout']}d stock left ({int(f['usable_stock'])} {f['unit']})",
                    "route": f"/stockouts?facilityId={f['facility_id']}&medicineId={f['medicine_id']}",
                }
            )
    for p in proposals[:2]:
        if p["status"] == "proposed":
            priority_actions.append(
                {
                    "id": f"prop-{p['id']}",
                    "type": "redistribution",
                    "severity": "Action",
                    "proposal_id": p["id"],
                    "facility_id": p["recipient_facility_id"],
                    "medicine_id": p["medicine_id"],
                    "title": f"Transfer {int(p['quantity'])} {p['unit']} {p['medicine_name']}",
                    "subtitle": f"{p['donor_facility_code']} → {p['recipient_facility_code']} · ETA {p['estimated_arrival_hours']}h",
                    "route": f"/redistribution?proposalId={p['id']}",
                }
            )

    fac_health_list = _build_facility_health_metrics(forecasts, expiry["batches"])

    pending_props = [p for p in proposals if p["status"] == "proposed"]

    return {
        "last_updated": datetime.now(UTC).isoformat(),
        "kpis": {
            "facilities_monitored": 1 if facility_id else fac_cnt,
            "medicines_monitored": med_cnt,
            "critical_stockout_risks": critical_count,
            "high_stockout_risks": high_count,
            "near_expiry_batches": near_expiry_batches,
            "pending_redistributions": len(pending_props),
            "completed_transfers": len(completed_transfers),
        },
        "demand_outlook": demand_outlook,
        "demand_outlook_unit_label": outlook_unit_label,
        "medicine_options": medicine_options,
        "priority_actions": priority_actions[:6],
        "facility_health": fac_health_list,
        "expiry_summary": expiry["summary"],
        "redistribution_summary": {
            "pending_count": len(pending_props),
            "total_relief_units": round(
                sum(float(p["expected_shortage_reduction"]) for p in pending_props), 1
            ),
            "relief_by_unit": _group_units(pending_props, "expected_shortage_reduction"),
            "top_proposals": [
                {
                    "id": p["id"],
                    "medicine_name": p["medicine_name"],
                    "donor_code": p["donor_facility_code"],
                    "recipient_code": p["recipient_facility_code"],
                    "quantity": p["quantity"],
                    "unit": p["unit"],
                    "transport_cost_inr": p["estimated_transport_cost"],
                    "arrival_hours": p["estimated_arrival_hours"],
                }
                for p in pending_props[:3]
            ],
        },
        "simulated_outcomes": {
            "completed_transfers_count": len(completed_transfers),
            "shortages_prevented_units": round(
                sum(float(t["shortage_prevented_units"]) for t in completed_transfers), 2
            ),
            "wastage_prevented_value": round(
                sum(float(t["wastage_prevented_value"]) for t in completed_transfers), 2
            ),
        },
        "dataset_mode": dataset_mode,
        "active_scenario": session.get("active_scenario") or {},
    }


def _group_units(items: list[dict[str, Any]], qty_key: str) -> list[dict[str, Any]]:
    by_unit: dict[str, float] = {}
    for item in items:
        q = float(item.get(qty_key) or 0.0)
        if q <= 0:
            continue
        u = str(item.get("unit") or "units")
        by_unit[u] = by_unit.get(u, 0.0) + q
    return [{"unit": u, "qty": round(v, 0)} for u, v in sorted(by_unit.items())]


def _build_facility_health_metrics(
    forecasts: list[dict[str, Any]],
    expiry_batches: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Compute transparent numerator/denominator health distinguishing stockout vs expiry vs composite safety."""
    exp_by_pair: dict[tuple[str, str], str] = {}
    exp_wastage_by_fac: dict[str, float] = {}
    near_cnt_by_fac: dict[str, int] = {}
    expired_cnt_by_fac: dict[str, int] = {}
    risk_rank = {"Expired": 0, "Critical": 1, "Warning": 2, "Monitor": 3}

    for b in expiry_batches:
        fid = b["facility_id"]
        pair = (fid, b["medicine_id"])
        er = b["expiry_risk"]
        prev = exp_by_pair.get(pair)
        if prev is None or risk_rank.get(er, 9) < risk_rank.get(prev, 9):
            exp_by_pair[pair] = er
        if er == "Expired":
            expired_cnt_by_fac[fid] = expired_cnt_by_fac.get(fid, 0) + 1
        elif b["days_until_expiry"] <= 45:
            near_cnt_by_fac[fid] = near_cnt_by_fac.get(fid, 0) + 1
        exp_wastage_by_fac[fid] = exp_wastage_by_fac.get(fid, 0.0) + float(
            b.get("potential_wastage_value") or 0.0
        )

    fac_map: dict[str, dict[str, Any]] = {}
    for f in forecasts:
        fid = f["facility_id"]
        fh = fac_map.setdefault(
            fid,
            {
                "facility_id": fid,
                "facility": f["facility_code"],
                "facility_code": f["facility_code"],
                "facility_name": f["facility_name"],
                "critical": 0,
                "high": 0,
                "moderate": 0,
                "low": 0,
                "Critical": 0,
                "High": 0,
                "Moderate": 0,
                "Low": 0,
                "total_items": 0,
                "stockout_safe_count": 0,
                "expiry_safe_count": 0,
                "overall_safe_count": 0,
                "risk_medicines": [],
            },
        )
        fh["total_items"] += 1
        lvl = f["risk_level"]
        fh[lvl.lower()] += 1
        fh[lvl] += 1
        stockout_safe = lvl in ("Low", "Moderate")
        if stockout_safe:
            fh["stockout_safe_count"] += 1

        exp_risk = exp_by_pair.get((fid, f["medicine_id"]))
        expiry_safe = exp_risk not in ("Expired", "Critical", "Warning")
        if expiry_safe:
            fh["expiry_safe_count"] += 1
        if stockout_safe and expiry_safe:
            fh["overall_safe_count"] += 1

        if not stockout_safe or not expiry_safe:
            fh["risk_medicines"].append(
                {
                    "medicine_id": f["medicine_id"],
                    "medicine_name": f["medicine_name"],
                    "strength": f["strength"],
                    "unit": f["unit"],
                    "usable_stock": f["usable_stock"],
                    "safety_stock": f["safety_stock"],
                    "predicted_daily_demand": f["predicted_daily_demand"],
                    "days_until_stockout": f["days_until_stockout"],
                    "stockout_risk": lvl,
                    "expiry_risk": exp_risk or "Valid",
                }
            )

    for fh in fac_map.values():
        tot = fh["total_items"] or 1
        fid = fh["facility_id"]
        fh["healthy_pct"] = round((fh["stockout_safe_count"] / tot) * 100.0, 1)
        fh["stockout_health_pct"] = fh["healthy_pct"]
        fh["expiry_health_pct"] = round((fh["expiry_safe_count"] / tot) * 100.0, 1)
        fh["overall_safety_pct"] = round((fh["overall_safe_count"] / tot) * 100.0, 1)
        fh["near_expiry_batches"] = near_cnt_by_fac.get(fid, 0)
        fh["expired_batches"] = expired_cnt_by_fac.get(fid, 0)
        fh["wastage_risk_inr"] = round(exp_wastage_by_fac.get(fid, 0.0), 2)
        risk_priority = {"Critical": 0, "High": 1, "Moderate": 2, "Low": 3}
        fh["risk_medicines"].sort(
            key=lambda m: (risk_priority.get(m["stockout_risk"], 9), m["days_until_stockout"] or 999)
        )
    return list(fac_map.values())


def compute_analytics_report(session: dict[str, Any]) -> dict[str, Any]:
    session_id = session["id"]
    forecasts = compute_session_forecasts(session, horizon_days=14)
    expiry = compute_expiry_intelligence(session, window_days=60)
    proposals = list_redistribution_proposals(session, auto_generate=True)
    procurement = compute_procurement_plan(session)

    with db.read_cursor() as cur:
        cur.execute("SELECT * FROM simulated_transfers WHERE session_id = ?", (session_id,))
        transfers = cur.fetchall()
        cur.execute(
            "SELECT * FROM audit_events WHERE session_id = ? ORDER BY created_at DESC LIMIT 20",
            (session_id,),
        )
        audit_rows = cur.fetchall()

    total_skus = len(forecasts)
    risk_meta = {
        "Critical": {
            "color": "#DC2626",
            "threshold": "Usable = 0 (with demand > 0), OR <= 4.0 days left, OR (14d shortage > 0 & <= 7.0d left)",
        },
        "High": {
            "color": "#EA580C",
            "threshold": "4.0 < days left <= 7.0d, OR (days left <= 14.0d & usable < safety stock)",
        },
        "Moderate": {
            "color": "#D97706",
            "threshold": "7.0 < days left <= 14.0d, OR usable stock < reorder point",
        },
        "Low": {
            "color": "#059669",
            "threshold": "Days left > 14.0d & usable >= reorder point, OR 0 daily demand",
        },
    }
    risk_dist = []
    for lvl in ("Critical", "High", "Moderate", "Low"):
        cnt = sum(1 for f in forecasts if f["risk_level"] == lvl)
        pct = round((cnt / total_skus) * 100.0, 1) if total_skus else 0.0
        risk_dist.append(
            {
                "name": lvl,
                "count": cnt,
                "percentage": pct,
                "total_skus": total_skus,
                "color": risk_meta[lvl]["color"],
                "threshold_rule": risk_meta[lvl]["threshold"],
            }
        )

    fac_health_list = _build_facility_health_metrics(forecasts, expiry["batches"])

    pair_cost_unit = {
        (f["facility_id"], f["medicine_id"]): (float(f["unit_cost"]), f["unit"])
        for f in forecasts
    }
    relief_summary = compute_projected_relief_summary(forecasts, proposals)
    projected_shortage_reduction = relief_summary["projected_shortage_reduction_units"]
    projected_relief_value_inr = relief_summary["projected_relief_value_inr"]
    dedup_relief_by_unit_list = relief_summary["relief_by_unit"]

    completed = [t for t in transfers if t["status"] == "completed"]
    completed_shortage_prevented = round(
        sum(float(t["shortage_prevented_units"]) for t in completed), 2
    )
    completed_wastage_prevented_val = round(
        sum(float(t["wastage_prevented_value"]) for t in completed), 2
    )
    completed_by_unit: dict[str, float] = {}
    completed_value_inr = 0.0
    for t in completed:
        key = (t["recipient_facility_id"], t["medicine_id"])
        ucost, unit = pair_cost_unit.get(key, (0.0, "units"))
        qty_s = float(t["shortage_prevented_units"])
        completed_value_inr += qty_s * ucost
        if qty_s > 0:
            completed_by_unit[unit] = completed_by_unit.get(unit, 0.0) + qty_s

    overview = compute_dashboard_overview(session)
    active_scen = session.get("active_scenario") or {}
    scen_label = active_scen.get("scenario_type") or "Baseline Network"

    return {
        "currency": "INR",
        "total_skus": total_skus,
        "risk_distribution": risk_dist,
        "facility_inventory_health": fac_health_list,
        "consumption_trends": overview["demand_outlook"],
        "expiry_summary": expiry["summary"],
        "procurement_summary": {
            **procurement["summary"],
            "by_unit": _group_units(procurement["recommendations"], "recommended_quantity"),
        },
        "redistribution_opportunities": {
            "proposed_count": sum(1 for p in proposals if p["status"] == "proposed"),
            "approved_or_transit_count": sum(
                1 for p in proposals if p["status"] in ("approved_reserved", "in_transit")
            ),
            "projected_shortage_reduction_units": projected_shortage_reduction,
            "projected_relief_value_inr": projected_relief_value_inr,
            "projected_relief_by_unit": dedup_relief_by_unit_list,
            "projected_eligible_expiry_rescue_units": expiry["summary"][
                "eligible_redistribution_units"
            ],
        },
        "completed_simulated_outcomes": {
            "completed_transfers": len(completed),
            "shortages_prevented_units": completed_shortage_prevented,
            "shortages_prevented_value_inr": round(completed_value_inr, 2),
            "shortages_prevented_by_unit": [
                {"unit": u, "qty": round(q, 0)} for u, q in sorted(completed_by_unit.items())
            ],
            "wastage_prevented_value_inr": completed_wastage_prevented_val,
        },
        "chart_explanations": {
            "risk_distribution": {
                "title": "Stockout Risk Distribution (Active Facility-Medicine SKUs)",
                "description": "Counts every monitored (Facility × Medicine) pair classified by 14-day stockout urgency.",
                "data_source": "Live session inventory batches, active/delayed POs, and Ridge/MA forecasts.",
                "methodology": "Each SKU = 1 active facility-medicine inventory record. Classified in _classify_risk() using days_until_stockout, usable stock vs. safety stock & reorder point, and 14d projected shortage.",
                "forecast_period": "14-day horizon",
                "unit": "Count & % of active SKUs",
                "applied_filters": f"All facilities · Active scenario: {scen_label}",
            },
            "facility_inventory_health": {
                "title": "Facility Inventory Health (% Stockout-Safe vs. Expiry & Overall Safety)",
                "description": "Measures stockout safety separately from batch expiry exposure and composite SKU safety.",
                "data_source": "14-day forecasts combined with 60-day FEFO batch expiry assessments.",
                "methodology": "Stockout Health % = (Low + Moderate Stockout Risk SKUs) ÷ Total Facility SKUs × 100. Composite Overall Safety % counts only SKUs that are BOTH Low/Moderate stockout risk AND free of Critical/Warning/Expired expiry batches.",
                "forecast_period": "14-day stockout / 60-day FEFO expiry",
                "unit": "Percentage (%) + numerator/denominator SKU counts",
                "applied_filters": f"Per-facility breakdown · Active scenario: {scen_label}",
            },
            "consumption_trends": {
                "title": "Network Demand Outlook & Consumption Trend",
                "description": "Aggregated daily consumption across monitored facilities vs. predicted future demand.",
                "data_source": "120-day historical_consumption ledger and 80/20 holdout-validated Ridge Regression / 14-day MA.",
                "methodology": "Ridge Regression (alpha=2.0 on trend, weekday, 7d rolling mean, lag-7) wins when validation MAE <= 1.05 × baseline MA MAE; clipped to [0.25x, 1.8x] trailing 14d average. Heterogeneous package units are shown solely as a composite volume index unless filtered to one medicine.",
                "forecast_period": "Trailing 14 days actual + Next 14 days forecast",
                "unit": "Composite Network Index (heterogeneous units)",
                "applied_filters": f"All facilities, all medicines · Active scenario: {scen_label}",
            },
        },
        "recent_audit_events": audit_rows,
    }


def export_analytics_csv(session: dict[str, Any]) -> str:
    forecasts = compute_session_forecasts(session, horizon_days=14)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Facility Code",
            "Facility Name",
            "Medicine Code",
            "Medicine Name",
            "Formulation",
            "Strength",
            "Unit",
            "Unit Cost (INR)",
            "Usable Stock",
            "Inventory Value (INR)",
            "Reserved Stock",
            "Safety Stock",
            "Predicted Daily Demand",
            "Days Until Stockout",
            "Projected Shortage (14d)",
            "Risk Level",
            "Model Used",
        ]
    )
    for f in forecasts:
        writer.writerow(
            [
                _sanitize_csv_cell(f["facility_code"]),
                _sanitize_csv_cell(f["facility_name"]),
                _sanitize_csv_cell(f["medicine_code"]),
                _sanitize_csv_cell(f["medicine_name"]),
                _sanitize_csv_cell(f["formulation"]),
                _sanitize_csv_cell(f["strength"]),
                _sanitize_csv_cell(f["unit"]),
                round(f["unit_cost"], 2),
                f["usable_stock"],
                round(f["usable_stock"] * f["unit_cost"], 2),
                f["reserved_stock"],
                f["safety_stock"],
                f["predicted_daily_demand"],
                f["days_until_stockout"] if f["days_until_stockout"] is not None else "N/A",
                f["projected_shortage_qty"],
                _sanitize_csv_cell(f["risk_level"]),
                _sanitize_csv_cell(f["model_used"]),
            ]
        )
    return buf.getvalue()
