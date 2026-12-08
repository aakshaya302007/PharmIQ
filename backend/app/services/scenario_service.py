"""Interactive Scenario Simulator service with before-and-after backend recalculation."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from app.database.connection import db
from app.database.seed_loader import reset_session_data
from app.forecasting.engine import compute_session_forecasts
from app.services.expiry_service import compute_expiry_intelligence
from app.services.procurement_service import compute_procurement_plan
from app.services.redistribution_service import sync_redistribution_proposals
from app.services.session_service import get_session_record, invalidate_session_cache


def _snapshot_metrics(session: dict[str, Any], horizon_days: int) -> dict[str, Any]:
    forecasts = compute_session_forecasts(session, horizon_days=horizon_days)
    expiry = compute_expiry_intelligence(session, window_days=45)
    proposals = sync_redistribution_proposals(session, horizon_days=horizon_days)
    procurement = compute_procurement_plan(session)

    return {
        "critical_risks": sum(1 for f in forecasts if f["risk_level"] == "Critical"),
        "high_risks": sum(1 for f in forecasts if f["risk_level"] == "High"),
        "moderate_risks": sum(1 for f in forecasts if f["risk_level"] == "Moderate"),
        "total_projected_shortage_units": round(sum(f["projected_shortage_qty"] for f in forecasts), 1),
        "redistribution_recommendations": sum(1 for p in proposals if p["status"] == "proposed"),
        "redistribution_units": round(
            sum(float(p["quantity"]) for p in proposals if p["status"] == "proposed"), 1
        ),
        "procurement_recommendations": procurement["summary"]["total_recommendations"],
        "procurement_estimated_cost": procurement["summary"]["total_estimated_cost"],
        "near_expiry_batches": expiry["summary"]["near_expiry_batches"],
        "potential_wastage_value": expiry["summary"]["total_potential_wastage_value"],
    }


def apply_scenario(session: dict[str, Any], params: dict[str, Any]) -> dict[str, Any]:
    session_id = session["id"]
    horizon_days = int(params.get("horizon_days", 14))
    scenario_type = params["scenario_type"]
    now_iso = datetime.now(UTC).isoformat()

    # If user selects the official problem statement validation scenario, switch dataset mode cleanly
    if scenario_type == "official_example":
        # Compute before snapshot on current session first
        before = _snapshot_metrics(session, horizon_days=horizon_days)
        invalidate_session_cache(session_id)
        reset_session_data(session_id, dataset_mode="official_example")
        updated_session = get_session_record(session_id) or session
        after = _snapshot_metrics(updated_session, horizon_days=horizon_days)
        return {
            "scenario_type": "official_example",
            "dataset_mode": "official_example",
            "before": before,
            "after": after,
            "active_scenario": {"scenario_type": "official_example"},
        }

    # Compute baseline 'before' with no active scenario
    baseline_session = {**session, "active_scenario": {}}
    invalidate_session_cache(session_id)
    before = _snapshot_metrics(baseline_session, horizon_days=horizon_days)

    scenario_config = {
        "scenario_type": scenario_type,
        "facility_id": params.get("facility_id"),
        "medicine_id": params.get("medicine_id"),
        "demand_multiplier": float(params.get("demand_multiplier", 1.0)),
        "supplier_delay_days": int(params.get("supplier_delay_days", 0)),
        "inventory_reduction_pct": float(params.get("inventory_reduction_pct", 0.0)),
        "blocked_lane_facility_id": params.get("blocked_lane_facility_id"),
        "near_expiry_days_override": params.get("near_expiry_days_override"),
        "horizon_days": horizon_days,
    }

    with db.write_transaction() as cur:
        cur.execute(
            "UPDATE demo_sessions SET active_scenario_json = ?, last_active_at = ? WHERE id = ?",
            (json.dumps(scenario_config), now_iso, session_id),
        )
        cur.execute(
            """
            INSERT INTO scenario_events (
                id, session_id, scenario_type, target_facility_id, target_medicine_id,
                parameters_json, is_active, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                f"SCN-{uuid.uuid4().hex[:10]}",
                session_id,
                scenario_type,
                scenario_config["facility_id"],
                scenario_config["medicine_id"],
                json.dumps(scenario_config),
                now_iso,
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
                "scenario_applied",
                "scenario",
                scenario_type,
                f"Applied simulation scenario: {scenario_type}",
                json.dumps(scenario_config),
                now_iso,
            ),
        )

    invalidate_session_cache(session_id)
    updated_session = get_session_record(session_id) or {**session, "active_scenario": scenario_config}
    after = _snapshot_metrics(updated_session, horizon_days=horizon_days)

    return {
        "scenario_type": scenario_type,
        "dataset_mode": updated_session["dataset_mode"],
        "before": before,
        "after": after,
        "active_scenario": scenario_config,
    }


def reset_scenario(session: dict[str, Any]) -> dict[str, Any]:
    session_id = session["id"]
    now_iso = datetime.now(UTC).isoformat()
    if session["dataset_mode"] == "official_example":
        invalidate_session_cache(session_id)
        reset_session_data(session_id, dataset_mode="standard")
        updated = get_session_record(session_id) or session
        return {
            "dataset_mode": "standard",
            "active_scenario": {},
            "metrics": _snapshot_metrics(updated, horizon_days=14),
        }

    with db.write_transaction() as cur:
        cur.execute(
            "UPDATE demo_sessions SET active_scenario_json = '{}', last_active_at = ? WHERE id = ?",
            (now_iso, session_id),
        )
        cur.execute(
            "UPDATE scenario_events SET is_active = 0 WHERE session_id = ?",
            (session_id,),
        )
    invalidate_session_cache(session_id)
    updated = get_session_record(session_id) or {**session, "active_scenario": {}}
    return {
        "dataset_mode": updated["dataset_mode"],
        "active_scenario": {},
        "metrics": _snapshot_metrics(updated, horizon_days=14),
    }
