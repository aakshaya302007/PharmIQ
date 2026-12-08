"""Seed loader for PharmIQ reference data and isolated demo sessions."""

from __future__ import annotations

import importlib.util
import sys
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from app.config import get_settings
from app.database.connection import UnifiedCursor, db
from app.utils.logging import get_logger

logger = get_logger("seed_loader")

_SEED_SCRIPT_PATH = Path(__file__).resolve().parents[3] / "database" / "seed.py"
_REFERENCE_SEEDED = False


def _load_seed_module() -> Any:
    spec = importlib.util.spec_from_file_location("pharmiq_seed", str(_SEED_SCRIPT_PATH))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to locate seed script at {_SEED_SCRIPT_PATH}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["pharmiq_seed"] = mod
    spec.loader.exec_module(mod)
    return mod


def ensure_reference_data_seeded(force: bool = False) -> None:
    """Seed immutable reference catalog and 120-day baseline historical consumption."""
    global _REFERENCE_SEEDED
    if _REFERENCE_SEEDED and not force:
        return
    if force:
        from app.forecasting.engine import clear_model_cache

        clear_model_cache()

    db.init_schema()
    if not force:
        with db.read_cursor() as cur:
            cur.execute(
                """
                SELECT dataset_mode, COUNT(*) AS cnt
                FROM facilities
                WHERE dataset_mode IN ('standard', 'official_example')
                GROUP BY dataset_mode
                """
            )
            counts = {r["dataset_mode"]: int(r["cnt"]) for r in cur.fetchall()}
        if counts.get("standard", 0) >= 5 and counts.get("official_example", 0) >= 3:
            _REFERENCE_SEEDED = True
            return

    seed_mod = _load_seed_module()
    today = date.today()

    suppliers = seed_mod.get_suppliers()
    std_facs = seed_mod.get_standard_facilities()
    std_meds = seed_mod.get_standard_medicines()
    std_lanes = seed_mod.get_standard_transportation(std_facs)
    std_hist = seed_mod.generate_standard_history(std_facs, std_meds, today=today, days=120)

    val_facs = seed_mod.get_official_example_facilities()
    val_meds = seed_mod.get_official_example_medicines()
    val_lanes = seed_mod.get_official_example_transportation(val_facs)
    val_hist = seed_mod.generate_official_example_history(today=today, days=120)

    with db.write_transaction() as cur:
        cur.executemany(
            """
            INSERT INTO suppliers (id, name, region, base_lead_time_days, reliability_score, cold_chain_certified)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT DO NOTHING
            """,
            [
                (
                    s["id"],
                    s["name"],
                    s["region"],
                    s["base_lead_time_days"],
                    s["reliability_score"],
                    s["cold_chain_certified"],
                )
                for s in suppliers
            ],
        )
        cur.executemany(
            """
            INSERT INTO facilities (
                id, dataset_mode, code, name, facility_type, region,
                latitude, longitude, cold_chain_capable, storage_capacity_units
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT DO NOTHING
            """,
            [
                (
                    f["id"],
                    f["dataset_mode"],
                    f["code"],
                    f["name"],
                    f["facility_type"],
                    f["region"],
                    f["latitude"],
                    f["longitude"],
                    f["cold_chain_capable"],
                    f["storage_capacity_units"],
                )
                for f in (std_facs + val_facs)
            ],
        )
        cur.executemany(
            """
            INSERT INTO medicines (
                id, dataset_mode, session_id, code, name, generic_name, category,
                formulation, strength, unit, storage_requirement,
                unit_cost, is_essential, criticality_tier, is_archived, initial_daily_demand
            )
            VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)
            ON CONFLICT DO NOTHING
            """,
            [
                (
                    m["id"],
                    m["dataset_mode"],
                    m["code"],
                    m["name"],
                    m["generic_name"],
                    m["category"],
                    m["formulation"],
                    m["strength"],
                    m["unit"],
                    m["storage_requirement"],
                    m["unit_cost"],
                    m["is_essential"],
                    m["criticality_tier"],
                )
                for m in (std_meds + val_meds)
            ],
        )
        cur.executemany(
            """
            INSERT INTO transportation_constraints (
                id, dataset_mode, from_facility_id, to_facility_id, distance_km,
                transit_hours, cost_per_shipment, cold_chain_supported, max_units_per_transfer
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT DO NOTHING
            """,
            [
                (
                    t["id"],
                    t["dataset_mode"],
                    t["from_facility_id"],
                    t["to_facility_id"],
                    t["distance_km"],
                    t["transit_hours"],
                    t["cost_per_shipment"],
                    t["cold_chain_supported"],
                    t["max_units_per_transfer"],
                )
                for t in (std_lanes + val_lanes)
            ],
        )
        cur.executemany(
            """
            INSERT INTO historical_consumption (
                id, dataset_mode, session_id, facility_id, medicine_id, consumption_date, quantity_consumed
            )
            VALUES (?, ?, '', ?, ?, ?, ?)
            ON CONFLICT DO NOTHING
            """,
            [
                (
                    h["id"],
                    h["dataset_mode"],
                    h["facility_id"],
                    h["medicine_id"],
                    h["consumption_date"],
                    h["quantity_consumed"],
                )
                for h in (std_hist + val_hist)
            ],
        )

    _REFERENCE_SEEDED = True
    logger.info(
        "Reference supply-chain dataset seeded",
        extra={
            "extra_fields": {
                "facilities": len(std_facs) + len(val_facs),
                "medicines": len(std_meds) + len(val_meds),
                "history_rows": len(std_hist) + len(val_hist),
            }
        },
    )


def _insert_session_payload(
    cur: UnifiedCursor,
    session_id: str,
    dataset_mode: str,
    today: date,
) -> None:
    seed_mod = _load_seed_module()
    if dataset_mode == "official_example":
        payload = seed_mod.generate_official_example_session_data(session_id, today=today)
    else:
        std_facs = seed_mod.get_standard_facilities()
        std_meds = seed_mod.get_standard_medicines()
        payload = seed_mod.generate_standard_session_data(
            session_id, std_facs, std_meds, today=today
        )

    cur.executemany(
        """
        INSERT INTO inventory (
            id, session_id, facility_id, medicine_id,
            safety_stock, reorder_point, max_stock_level, primary_supplier_id, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                i["id"],
                i["session_id"],
                i["facility_id"],
                i["medicine_id"],
                i["safety_stock"],
                i["reorder_point"],
                i["max_stock_level"],
                i["primary_supplier_id"],
                i["updated_at"],
            )
            for i in payload["inventories"]
        ],
    )
    cur.executemany(
        """
        INSERT INTO medicine_batches (
            id, session_id, facility_id, medicine_id, batch_number,
            quantity_on_hand, quantity_reserved, expiry_date, received_date,
            storage_condition, unit_cost
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                b["id"],
                b["session_id"],
                b["facility_id"],
                b["medicine_id"],
                b["batch_number"],
                b["quantity_on_hand"],
                b["quantity_reserved"],
                b["expiry_date"],
                b["received_date"],
                b["storage_condition"],
                b["unit_cost"],
            )
            for b in payload["batches"]
        ],
    )
    if payload["purchase_orders"]:
        cur.executemany(
            """
            INSERT INTO purchase_orders (
                id, session_id, facility_id, medicine_id, supplier_id,
                quantity, unit_cost, total_cost, order_date,
                expected_delivery_date, delay_days, status, is_simulated, rationale
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    p["id"],
                    p["session_id"],
                    p["facility_id"],
                    p["medicine_id"],
                    p["supplier_id"],
                    p["quantity"],
                    p["unit_cost"],
                    p["total_cost"],
                    p["order_date"],
                    p["expected_delivery_date"],
                    p["delay_days"],
                    p["status"],
                    p["is_simulated"],
                    p["rationale"],
                )
                for p in payload["purchase_orders"]
            ],
        )


def create_seeded_session(session_id: str, dataset_mode: str = "standard") -> dict[str, Any]:
    """Create a fresh isolated demo session with seeded inventory and batches."""
    ensure_reference_data_seeded()
    settings = get_settings()
    now = datetime.now(UTC)
    expires = now + timedelta(hours=settings.session_ttl_hours)
    today = date.today()

    with db.write_transaction() as cur:
        cur.execute(
            """
            INSERT INTO demo_sessions (
                id, dataset_mode, created_at, expires_at, last_active_at, ai_request_count, active_scenario_json
            )
            VALUES (?, ?, ?, ?, ?, 0, '{}')
            """,
            (session_id, dataset_mode, now.isoformat(), expires.isoformat(), now.isoformat()),
        )
        _insert_session_payload(cur, session_id, dataset_mode, today)
        cur.execute(
            """
            INSERT INTO audit_events (id, session_id, event_type, entity_type, entity_id, summary, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                session_id,
                "session_created",
                "demo_session",
                session_id,
                f"Initialized isolated simulated demo session ({dataset_mode} dataset)",
                "{}",
                now.isoformat(),
            ),
        )

    return {
        "session_id": session_id,
        "dataset_mode": dataset_mode,
        "created_at": now.isoformat(),
        "expires_at": expires.isoformat(),
    }


def reset_session_data(session_id: str, dataset_mode: str | None = None) -> dict[str, Any]:
    """Reset all mutable session records back to clean initial simulated state."""
    ensure_reference_data_seeded()
    now = datetime.now(UTC)
    today = date.today()

    with db.write_transaction() as cur:
        cur.execute("SELECT dataset_mode FROM demo_sessions WHERE id = ?", (session_id,))
        row = cur.fetchone()
        if not row:
            raise ValueError("Session not found")
        target_mode = dataset_mode or str(row["dataset_mode"])

        # Delete mutable session state in dependency order
        cur.execute("DELETE FROM ai_messages WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM stock_movements WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM simulated_transfers WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM transfer_reservations WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM redistribution_proposals WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM purchase_orders WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM medicine_batches WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM inventory WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM historical_consumption WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM medicines WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM scenario_events WHERE session_id = ?", (session_id,))
        cur.execute("DELETE FROM audit_events WHERE session_id = ?", (session_id,))

        cur.execute(
            """
            UPDATE demo_sessions
            SET dataset_mode = ?, last_active_at = ?, active_scenario_json = '{}'
            WHERE id = ?
            """,
            (target_mode, now.isoformat(), session_id),
        )
        _insert_session_payload(cur, session_id, target_mode, today)
        cur.execute(
            """
            INSERT INTO audit_events (id, session_id, event_type, entity_type, entity_id, summary, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                session_id,
                "session_reset",
                "demo_session",
                session_id,
                f"Reset simulated workspace to baseline ({target_mode})",
                "{}",
                now.isoformat(),
            ),
        )

    return {
        "session_id": session_id,
        "dataset_mode": target_mode,
        "reset_at": now.isoformat(),
    }
