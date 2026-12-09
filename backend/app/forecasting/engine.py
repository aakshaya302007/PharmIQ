"""Predictive Stockout Intelligence Engine for PharmIQ.

Uses scikit-learn Ridge Regression compared against a 14-day trailing baseline
on a strictly time-ordered 80/20 holdout split. Trained baseline models are cached
with bounded LRU eviction by (dataset_mode, facility_id, medicine_id, as_of_date) so
identical models are never retrained while memory stays bounded. Handles newly added
medicines without history via optional initial_daily_demand estimates or explicit
'insufficient_data' status without fabricating history.
"""

from __future__ import annotations

import json
import math
import threading
from collections import OrderedDict
from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge

from app.config import get_settings
from app.database.connection import db
from app.services.session_service import get_cached_value, set_cached_value

_MODEL_CACHE_LOCK = threading.Lock()
_MAX_BASE_FORECAST_ENTRIES = 1024
_MAX_REF_HISTORY_ENTRIES = 12
_BASE_FORECAST_CACHE: OrderedDict[tuple[str, str, str, str], dict[str, Any]] = OrderedDict()
_REF_HISTORY_CACHE: OrderedDict[tuple[str, str, str], dict[tuple[str, str], list[dict[str, Any]]]] = OrderedDict()

_RISK_ORDER: dict[str, int] = {"Critical": 0, "High": 1, "Moderate": 2, "Low": 3}


def clear_model_cache() -> None:
    """Clear cached base forecast models and reference consumption histories."""
    with _MODEL_CACHE_LOCK:
        _BASE_FORECAST_CACHE.clear()
        _REF_HISTORY_CACHE.clear()


def _get_cached_base_model(cache_key: tuple[str, str, str, str]) -> dict[str, Any] | None:
    with _MODEL_CACHE_LOCK:
        cached = _BASE_FORECAST_CACHE.get(cache_key)
        if cached is not None:
            _BASE_FORECAST_CACHE.move_to_end(cache_key)
        return cached


def _store_cached_base_model(cache_key: tuple[str, str, str, str], result: dict[str, Any]) -> None:
    with _MODEL_CACHE_LOCK:
        _BASE_FORECAST_CACHE[cache_key] = result
        _BASE_FORECAST_CACHE.move_to_end(cache_key)
        while len(_BASE_FORECAST_CACHE) > _MAX_BASE_FORECAST_ENTRIES:
            _BASE_FORECAST_CACHE.popitem(last=False)


def _fit_ridge_or_moving_avg(
    y: np.ndarray, dates: list[date], as_of_date: date
) -> tuple[float, str, float, float, float, float]:
    """Run 80/20 time-ordered Ridge vs 14-day moving average comparison."""
    n = len(y)
    s = pd.Series(y)
    lag_7 = s.shift(7).bfill().to_numpy()
    roll_7 = s.rolling(window=7, min_periods=1).mean().shift(1).bfill().to_numpy()
    roll_14 = s.rolling(window=14, min_periods=1).mean().shift(1).bfill().to_numpy()
    is_weekend = np.array([1.0 if d.weekday() >= 5 else 0.0 for d in dates])
    day_idx = np.arange(n, dtype=float) / max(1.0, float(n - 1))

    features = np.column_stack([day_idx, is_weekend, roll_7, lag_7])
    start_idx = 14
    split_idx = start_idx + max(7, int((n - start_idx) * 0.8))
    if split_idx >= n - 2:
        split_idx = n - 3

    x_train, y_train = features[start_idx:split_idx], y[start_idx:split_idx]
    x_val, y_val = features[split_idx:], y[split_idx:]
    baseline_val = roll_14[split_idx:]
    baseline_mae = float(np.mean(np.abs(y_val - baseline_val)))

    ridge = Ridge(alpha=2.0)
    ridge.fit(x_train, y_train)
    ridge_val_pred = np.maximum(0.0, ridge.predict(x_val))
    ridge_mae = float(np.mean(np.abs(y_val - ridge_val_pred)))

    if ridge_mae <= baseline_mae * 1.05:
        ridge_full = Ridge(alpha=2.0)
        ridge_full.fit(features[start_idx:], y[start_idx:])
        last_roll7 = float(np.mean(y[-7:]))
        next_preds: list[float] = []
        for step in range(1, 8):
            future_date = as_of_date + timedelta(days=step)
            f_idx = (n + step - 1) / max(1.0, float(n - 1))
            f_wknd = 1.0 if future_date.weekday() >= 5 else 0.0
            f_lag7 = float(y[-7 + ((step - 1) % 7)])
            pred_val = float(ridge_full.predict(np.array([[f_idx, f_wknd, last_roll7, f_lag7]]))[0])
            next_preds.append(max(0.0, pred_val))
        base_daily = float(np.mean(next_preds))
        model_used = "ridge_regression"
        model_mae = ridge_mae
        residuals = y_val - ridge_val_pred
    else:
        base_daily = float(np.mean(y[-14:]))
        model_used = "moving_average_14d"
        model_mae = baseline_mae
        residuals = y_val - baseline_val

    recent_14 = float(np.mean(y[-14:]))
    if recent_14 > 0:
        base_daily = max(0.25 * recent_14, min(1.8 * recent_14, base_daily))

    prev_30 = float(np.mean(y[-60:-30])) if n >= 60 else float(np.mean(y[: max(1, n // 2)]))
    curr_30 = float(np.mean(y[-30:]))
    trend_pct = ((curr_30 - prev_30) / prev_30 * 100.0) if prev_30 > 0 else 0.0
    residual_std = float(np.std(residuals)) if len(residuals) > 1 else 0.0
    return base_daily, model_used, baseline_mae, model_mae, residual_std, trend_pct


def _fit_or_get_base_model(
    dataset_mode: str,
    facility_id: str,
    medicine_id: str,
    as_of_date: date,
    history_rows: list[dict[str, Any]],
    has_session_history: bool = False,
) -> dict[str, Any]:
    cache_key = (dataset_mode, facility_id, medicine_id, as_of_date.isoformat())
    if not has_session_history:
        cached = _get_cached_base_model(cache_key)
        if cached is not None:
            return cached

    if not history_rows:
        return {
            "base_daily_demand": 0.0,
            "daily_series": [],
            "dates_series": [],
            "model_used": "insufficient_data",
            "baseline_mae": None,
            "model_mae": None,
            "residual_std": 0.0,
            "trend_pct_30d": 0.0,
            "data_quality": "insufficient",
            "history_days": 0,
        }

    df = pd.DataFrame(history_rows)
    df["consumption_date"] = pd.to_datetime(df["consumption_date"])
    df = df.groupby("consumption_date", as_index=False)["quantity_consumed"].sum()
    df = df.sort_values("consumption_date").reset_index(drop=True)
    y = df["quantity_consumed"].astype(float).to_numpy()
    dates = df["consumption_date"].dt.date.tolist()
    n = len(y)
    nonzero_count = int(np.count_nonzero(y > 0))
    recent_30_vals = [round(float(v), 2) for v in y[-30:]]
    recent_30_dates = [d.isoformat() for d in dates[-30:]]

    if n < 7:
        avg_val = float(np.mean(y)) if n > 0 else 0.0
        return {
            "base_daily_demand": round(max(0.0, avg_val), 2),
            "daily_series": recent_30_vals,
            "dates_series": recent_30_dates,
            "model_used": "insufficient_data",
            "baseline_mae": None,
            "model_mae": None,
            "residual_std": round(float(np.std(y)) if n > 1 else 0.0, 2),
            "trend_pct_30d": 0.0,
            "data_quality": "insufficient",
            "history_days": n,
        }

    if float(np.sum(y)) == 0.0:
        result = {
            "base_daily_demand": 0.0,
            "daily_series": recent_30_vals,
            "dates_series": recent_30_dates,
            "model_used": "zero_demand_baseline",
            "baseline_mae": 0.0,
            "model_mae": 0.0,
            "residual_std": 0.0,
            "trend_pct_30d": 0.0,
            "data_quality": "zero_consumption",
            "history_days": n,
        }
    elif n < 28 or nonzero_count < 8:
        trailing = float(np.mean(y[-min(14, n) :]))
        std = float(np.std(y[-min(30, n) :]))
        result = {
            "base_daily_demand": round(max(0.0, trailing), 2),
            "daily_series": recent_30_vals,
            "dates_series": recent_30_dates,
            "model_used": "sparse_moving_average",
            "baseline_mae": round(std, 2),
            "model_mae": round(std, 2),
            "residual_std": round(std, 2),
            "trend_pct_30d": 0.0,
            "data_quality": "sparse",
            "history_days": n,
        }
    else:
        base_daily, model_used, baseline_mae, model_mae, residual_std, trend_pct = _fit_ridge_or_moving_avg(
            y, dates, as_of_date
        )
        result = {
            "base_daily_demand": round(max(0.0, base_daily), 2),
            "daily_series": recent_30_vals,
            "dates_series": recent_30_dates,
            "model_used": model_used,
            "baseline_mae": round(baseline_mae, 2),
            "model_mae": round(model_mae, 2),
            "residual_std": round(residual_std, 2),
            "trend_pct_30d": round(trend_pct, 1),
            "data_quality": "sufficient",
            "history_days": n,
        }

    if not has_session_history:
        _store_cached_base_model(cache_key, result)
    return result


def _classify_risk(
    days_until_stockout: float | None,
    usable_stock: float,
    safety_stock: float,
    reorder_point: float,
    predicted_daily_demand: float,
    projected_shortage_qty: float,
    horizon_days: int,
) -> str:
    if predicted_daily_demand <= 0.0:
        return "Low"
    if usable_stock <= 0.0 or (days_until_stockout is not None and days_until_stockout <= 4.0):
        return "Critical"
    if projected_shortage_qty > 0 and days_until_stockout is not None and days_until_stockout <= 7.0:
        return "Critical"
    if days_until_stockout is not None and days_until_stockout <= 7.0:
        return "High"
    if days_until_stockout is not None and days_until_stockout <= horizon_days and usable_stock < safety_stock:
        return "High"
    if (days_until_stockout is not None and days_until_stockout <= 14.0) or usable_stock < reorder_point:
        return "Moderate"
    return "Low"


def _effective_demand_multiplier(scenario: dict[str, Any], facility_id: str, medicine_id: str) -> float:
    if not scenario:
        return 1.0
    target_fac = scenario.get("facility_id")
    target_med = scenario.get("medicine_id")
    if (target_fac and target_fac != facility_id) or (target_med and target_med != medicine_id):
        return 1.0
    return float(scenario.get("demand_multiplier", 1.0) or 1.0)


def _inventory_reduction_factor(scenario: dict[str, Any], facility_id: str, medicine_id: str) -> float:
    if not scenario:
        return 1.0
    pct = float(scenario.get("inventory_reduction_pct", 0.0) or 0.0)
    if pct <= 0:
        return 1.0
    target_fac = scenario.get("facility_id")
    target_med = scenario.get("medicine_id")
    if (target_fac and target_fac != facility_id) or (target_med and target_med != medicine_id):
        return 1.0
    return max(0.05, 1.0 - pct / 100.0)


def _fetch_session_forecast_inputs(
    session_id: str, dataset_mode: str, facility_id: str | None, include_archived: bool
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    base_select = """
        SELECT
            i.facility_id, i.medicine_id, i.safety_stock, i.reorder_point, i.max_stock_level,
            i.primary_supplier_id, i.is_archived AS inv_archived,
            COALESCE(i.initial_daily_demand, m.initial_daily_demand) AS initial_daily_demand,
            f.name AS facility_name, f.code AS facility_code, f.region AS facility_region,
            f.cold_chain_capable,
            m.code AS medicine_code, m.name AS medicine_name, m.generic_name, m.category,
            m.formulation, m.strength, m.unit, m.storage_requirement, m.unit_cost,
            m.criticality_tier, m.is_archived AS med_archived,
            s.name AS supplier_name, s.base_lead_time_days, s.reliability_score
        FROM inventory i
        JOIN facilities f ON f.id = i.facility_id
        JOIN medicines m ON m.id = i.medicine_id
        LEFT JOIN suppliers s ON s.id = i.primary_supplier_id
    """
    with db.read_cursor() as cur:
        if facility_id and include_archived:
            cur.execute(base_select + " WHERE i.session_id = ? AND i.facility_id = ? ORDER BY f.code, m.name", (session_id, facility_id))
        elif facility_id:
            cur.execute(
                base_select + " WHERE i.session_id = ? AND i.facility_id = ? AND i.is_archived = 0 AND m.is_archived = 0 ORDER BY f.code, m.name",
                (session_id, facility_id),
            )
        elif include_archived:
            cur.execute(base_select + " WHERE i.session_id = ? ORDER BY f.code, m.name", (session_id,))
        else:
            cur.execute(
                base_select + " WHERE i.session_id = ? AND i.is_archived = 0 AND m.is_archived = 0 ORDER BY f.code, m.name",
                (session_id,),
            )
        inv_rows = cur.fetchall()

        cur.execute(
            """
            SELECT facility_id, medicine_id, batch_number, quantity_on_hand, quantity_reserved, expiry_date
            FROM medicine_batches
            WHERE session_id = ?
            ORDER BY expiry_date ASC
            """,
            (session_id,),
        )
        batch_rows = cur.fetchall()

        cur.execute(
            """
            SELECT id, facility_id, medicine_id, quantity, expected_delivery_date, delay_days, status
            FROM purchase_orders
            WHERE session_id = ? AND status IN ('confirmed', 'delayed')
            """,
            (session_id,),
        )
        po_rows = cur.fetchall()

        cur.execute(
            """
            SELECT session_id, facility_id, medicine_id, consumption_date, quantity_consumed
            FROM historical_consumption
            WHERE dataset_mode = ? AND session_id = ?
            ORDER BY consumption_date ASC
            """,
            (dataset_mode, session_id),
        )
        session_hist_rows = cur.fetchall()

    return inv_rows, batch_rows, po_rows, session_hist_rows


def _get_or_load_reference_history(dataset_mode: str) -> dict[tuple[str, str], list[dict[str, Any]]]:
    settings = get_settings()
    ref_cache_key = (
        db.backend_name,
        settings.database_url if settings.is_postgres_configured else settings.sqlite_path,
        dataset_mode,
    )
    with _MODEL_CACHE_LOCK:
        cached = _REF_HISTORY_CACHE.get(ref_cache_key)
        if cached is not None:
            _REF_HISTORY_CACHE.move_to_end(ref_cache_key)
            return cached

    with db.read_cursor() as cur:
        cur.execute(
            """
            SELECT facility_id, medicine_id, consumption_date, quantity_consumed
            FROM historical_consumption
            WHERE dataset_mode = ? AND session_id = ''
            ORDER BY consumption_date ASC
            """,
            (dataset_mode,),
        )
        ref_rows = cur.fetchall()

    grouped_ref: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for h in ref_rows:
        grouped_ref.setdefault((h["facility_id"], h["medicine_id"]), []).append(
            {"consumption_date": h["consumption_date"], "quantity_consumed": h["quantity_consumed"]}
        )

    with _MODEL_CACHE_LOCK:
        _REF_HISTORY_CACHE[ref_cache_key] = grouped_ref
        _REF_HISTORY_CACHE.move_to_end(ref_cache_key)
        while len(_REF_HISTORY_CACHE) > _MAX_REF_HISTORY_ENTRIES:
            _REF_HISTORY_CACHE.popitem(last=False)
    return grouped_ref


def _prepare_session_pair_groups(
    dataset_mode: str,
    batch_rows: list[dict[str, Any]],
    po_rows: list[dict[str, Any]],
    session_hist_rows: list[dict[str, Any]],
) -> tuple[
    dict[tuple[str, str], list[dict[str, Any]]],
    dict[tuple[str, str], list[dict[str, Any]]],
    dict[tuple[str, str], list[dict[str, Any]]],
    set[tuple[str, str]],
]:
    ref_by_pair = _get_or_load_reference_history(dataset_mode)
    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for b in batch_rows:
        batches_by_pair.setdefault((b["facility_id"], b["medicine_id"]), []).append(b)

    pos_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for po in po_rows:
        pos_by_pair.setdefault((po["facility_id"], po["medicine_id"]), []).append(po)

    session_hist_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for h in session_hist_rows:
        session_hist_by_pair.setdefault((h["facility_id"], h["medicine_id"]), []).append(h)

    hist_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = dict(ref_by_pair)
    session_hist_pairs = set(session_hist_by_pair.keys())
    for pair, s_rows in session_hist_by_pair.items():
        combined = list(ref_by_pair.get(pair, [])) + s_rows
        combined.sort(key=lambda r: r["consumption_date"])
        hist_by_pair[pair] = combined
    return batches_by_pair, pos_by_pair, hist_by_pair, session_hist_pairs


def _compute_pair_stock_summary(
    pair_batches: list[dict[str, Any]], inv_factor: float, today_iso: str
) -> tuple[float, float, float, int]:
    usable_stock = 0.0
    reserved_stock = 0.0
    expired_stock = 0.0
    usable_batches_count = 0
    for b in pair_batches:
        on_hand = float(b["quantity_on_hand"]) * inv_factor
        reserved = min(on_hand, float(b["quantity_reserved"]))
        if b["expiry_date"] < today_iso:
            expired_stock += on_hand
        else:
            usable_stock += max(0.0, on_hand - reserved)
            reserved_stock += reserved
            usable_batches_count += 1
    return round(usable_stock, 2), round(reserved_stock, 2), round(expired_stock, 2), usable_batches_count


def _compute_po_schedule_and_stockout(
    pair_pos: list[dict[str, Any]],
    usable_stock: float,
    pred_daily: float,
    extra_delay_days: int,
    horizon_days: int,
    today: date,
    today_iso: str,
) -> tuple[float, int, int, float | None, str | None]:
    po_arrivals_by_day: dict[int, float] = {}
    incoming_within_horizon = 0.0
    delayed_po_count = 0
    max_po_delay = 0
    for po in pair_pos:
        po_eta = date.fromisoformat(po["expected_delivery_date"]) + timedelta(days=extra_delay_days)
        day_offset = max(1, (po_eta - today).days)
        qty = float(po["quantity"])
        po_arrivals_by_day[day_offset] = po_arrivals_by_day.get(day_offset, 0.0) + qty
        if day_offset <= horizon_days:
            incoming_within_horizon += qty
        eff_delay = int(po["delay_days"]) + extra_delay_days
        if po["status"] == "delayed" or eff_delay > 0:
            delayed_po_count += 1
            max_po_delay = max(max_po_delay, eff_delay)

    if pred_daily <= 0.0:
        return incoming_within_horizon, delayed_po_count, max_po_delay, None, None
    if usable_stock <= 0.0:
        return incoming_within_horizon, delayed_po_count, max_po_delay, 0.0, today_iso

    running = usable_stock
    for d in range(1, 91):
        running += po_arrivals_by_day.get(d, 0.0)
        if running - pred_daily <= 0.0:
            days_left = round((d - 1) + max(0.0, running / pred_daily), 1)
            return (
                incoming_within_horizon,
                delayed_po_count,
                max_po_delay,
                days_left,
                (today + timedelta(days=math.floor(days_left))).isoformat(),
            )
        running -= pred_daily

    days_left = round(running / pred_daily + 90.0, 1)
    return (
        incoming_within_horizon,
        delayed_po_count,
        max_po_delay,
        days_left,
        (today + timedelta(days=math.floor(days_left))).isoformat(),
    )


def _build_action_and_reasons(
    *,
    effective_quality: str,
    effective_model_used: str,
    risk_level: str,
    projected_shortage_qty: float,
    pred_daily: float,
    usable_stock: float,
    expired_stock: float,
    delayed_po_count: int,
    max_po_delay: int,
    base_model: dict[str, Any],
    unit: str,
) -> tuple[str, list[str]]:
    if effective_quality == "insufficient":
        recommended_action = "Insufficient history — record consumption or set initial demand estimate"
    elif risk_level in ("Critical", "High"):
        recommended_action = (
            "Transfer surplus stock & schedule emergency PO" if projected_shortage_qty > 0 else "Initiate priority inter-facility transfer"
        )
    elif risk_level == "Moderate":
        recommended_action = "Schedule replenishment or review nearby surplus"
    else:
        recommended_action = "Maintain routine monitoring"

    reason_parts: list[str] = []
    if effective_quality == "insufficient":
        reason_parts.append(f"Only {base_model['history_days']} day(s) of recorded consumption. No historical data is fabricated.")
    elif effective_quality == "estimated":
        reason_parts.append(
            f"Using user-provided initial demand estimate ({pred_daily} {unit}/day) until >=7 days of consumption accumulate."
        )
    elif pred_daily <= 0.0:
        reason_parts.append("Zero recorded consumption over the historical observation window.")
    else:
        reason_parts.append(
            f"Forecast daily demand is {pred_daily} {unit}/day ({effective_model_used.replace('_', ' ')})"
            f" against {usable_stock} {unit} usable stock."
        )
        if base_model["trend_pct_30d"] > 10:
            reason_parts.append(f"30-day demand trend rose by {base_model['trend_pct_30d']}%. ")
        if delayed_po_count > 0:
            reason_parts.append(f"{delayed_po_count} incoming order(s) delayed up to {max_po_delay} days.")
        if expired_stock > 0:
            reason_parts.append(f"{expired_stock} {unit} expired stock excluded from usable supply.")
    return recommended_action, reason_parts


def _build_forecast_chart_series(
    base_model: dict[str, Any],
    pred_daily: float,
    daily_lower: float,
    daily_upper: float,
    horizon_days: int,
    today: date,
) -> list[dict[str, Any]]:
    chart_series: list[dict[str, Any]] = [
        {"date": dt, "historical": val, "forecast": None, "lower": None, "upper": None}
        for dt, val in zip(base_model["dates_series"][-14:], base_model["daily_series"][-14:], strict=False)
    ]
    if chart_series:
        chart_series[-1]["forecast"] = chart_series[-1]["historical"]
    for step in range(1, horizon_days + 1):
        chart_series.append(
            {
                "date": (today + timedelta(days=step)).isoformat(),
                "historical": None,
                "forecast": pred_daily,
                "lower": daily_lower,
                "upper": daily_upper,
            }
        )
    return chart_series


def _compute_single_pair_forecast(
    *,
    row: dict[str, Any],
    dataset_mode: str,
    horizon_days: int,
    extra_delay_days: int,
    scenario: dict[str, Any],
    today: date,
    today_iso: str,
    batches_by_pair: dict[tuple[str, str], list[dict[str, Any]]],
    pos_by_pair: dict[tuple[str, str], list[dict[str, Any]]],
    hist_by_pair: dict[tuple[str, str], list[dict[str, Any]]],
    session_hist_pairs: set[tuple[str, str]],
) -> dict[str, Any]:
    fid, mid = row["facility_id"], row["medicine_id"]
    pair = (fid, mid)
    base_model = _fit_or_get_base_model(
        dataset_mode=dataset_mode,
        facility_id=fid,
        medicine_id=mid,
        as_of_date=today,
        history_rows=hist_by_pair.get(pair, []),
        has_session_history=(pair in session_hist_pairs),
    )

    init_est = row.get("initial_daily_demand")
    effective_model_used = base_model["model_used"]
    effective_quality = base_model["data_quality"]
    raw_daily = base_model["base_daily_demand"]
    if base_model["data_quality"] == "insufficient":
        if init_est is not None and float(init_est) > 0:
            raw_daily = float(init_est)
            effective_model_used = "initial_demand_estimate"
            effective_quality = "estimated"
        else:
            raw_daily = 0.0
            effective_model_used = "insufficient_data"
            effective_quality = "insufficient"

    demand_mult = _effective_demand_multiplier(scenario, fid, mid)
    inv_factor = _inventory_reduction_factor(scenario, fid, mid)
    pred_daily = round(raw_daily * demand_mult, 2)
    scaled_std = round(base_model["residual_std"] * demand_mult, 2)
    daily_lower = round(max(0.0, pred_daily - 1.28 * scaled_std), 2)
    daily_upper = round(pred_daily + 1.28 * scaled_std, 2)

    usable_stock, reserved_stock, expired_stock, usable_batches_count = _compute_pair_stock_summary(
        batches_by_pair.get(pair, []), inv_factor, today_iso
    )
    incoming_within_horizon, delayed_po_count, max_po_delay, days_until_stockout, predicted_stockout_date = (
        _compute_po_schedule_and_stockout(
            pos_by_pair.get(pair, []), usable_stock, pred_daily, extra_delay_days, horizon_days, today, today_iso
        )
    )

    expected_horizon_demand = round(pred_daily * horizon_days, 2)
    projected_shortage_qty = round(max(0.0, expected_horizon_demand - usable_stock - incoming_within_horizon), 2)
    safety_stock = float(row["safety_stock"])
    reorder_point = float(row["reorder_point"])
    risk_level = _classify_risk(
        days_until_stockout=days_until_stockout,
        usable_stock=usable_stock,
        safety_stock=safety_stock,
        reorder_point=reorder_point,
        predicted_daily_demand=pred_daily,
        projected_shortage_qty=projected_shortage_qty,
        horizon_days=horizon_days,
    )
    recommended_action, reason_parts = _build_action_and_reasons(
        effective_quality=effective_quality,
        effective_model_used=effective_model_used,
        risk_level=risk_level,
        projected_shortage_qty=projected_shortage_qty,
        pred_daily=pred_daily,
        usable_stock=usable_stock,
        expired_stock=expired_stock,
        delayed_po_count=delayed_po_count,
        max_po_delay=max_po_delay,
        base_model=base_model,
        unit=row["unit"],
    )
    expected_impact = (
        f"Preventing a projected {math.ceil(projected_shortage_qty)} {row['unit']} shortfall over {horizon_days} days."
        if projected_shortage_qty > 0
        else f"Maintain buffer above safety stock ({int(safety_stock)} {row['unit']})."
    )
    return {
        "facility_id": fid,
        "facility_code": row["facility_code"],
        "facility_name": row["facility_name"],
        "facility_region": row["facility_region"],
        "cold_chain_capable": bool(row["cold_chain_capable"]),
        "medicine_id": mid,
        "medicine_code": row["medicine_code"],
        "medicine_name": row["medicine_name"],
        "generic_name": row["generic_name"],
        "category": row["category"],
        "formulation": row["formulation"],
        "strength": row["strength"],
        "unit": row["unit"],
        "storage_requirement": row["storage_requirement"],
        "unit_cost": float(row["unit_cost"]),
        "criticality_tier": row["criticality_tier"],
        "is_archived": bool(row["inv_archived"] or row["med_archived"]),
        "initial_daily_demand": float(init_est) if init_est is not None else None,
        "primary_supplier_id": row["primary_supplier_id"],
        "supplier_name": row["supplier_name"],
        "usable_stock": usable_stock,
        "reserved_stock": reserved_stock,
        "expired_stock": expired_stock,
        "safety_stock": safety_stock,
        "reorder_point": reorder_point,
        "max_stock_level": float(row["max_stock_level"]),
        "incoming_within_horizon": round(incoming_within_horizon, 2),
        "delayed_po_count": delayed_po_count,
        "predicted_daily_demand": pred_daily,
        "daily_demand_lower": daily_lower,
        "daily_demand_upper": daily_upper,
        "days_until_stockout": days_until_stockout,
        "predicted_stockout_date": predicted_stockout_date,
        "projected_shortage_qty": projected_shortage_qty,
        "actionable_shortage_units": int(math.ceil(projected_shortage_qty)),
        "expected_horizon_demand": expected_horizon_demand,
        "horizon_days": horizon_days,
        "risk_level": risk_level,
        "recommended_action": recommended_action,
        "model_used": effective_model_used,
        "validation_mae": base_model["model_mae"],
        "baseline_mae": base_model["baseline_mae"],
        "trend_pct_30d": base_model["trend_pct_30d"],
        "data_quality": effective_quality,
        "history_days": base_model["history_days"],
        "usable_batches_count": usable_batches_count,
        "explanation": {
            "risk": f"{risk_level} stockout risk",
            "reason": " ".join(reason_parts),
            "recommended_action": recommended_action,
            "expected_impact": expected_impact,
            "supporting_evidence": (
                f"Model: {effective_model_used} (holdout MAE: {base_model['model_mae']} vs "
                f"baseline MAE: {base_model['baseline_mae']}; {base_model['history_days']}d history)."
            ),
        },
        "chart_series": _build_forecast_chart_series(
            base_model, pred_daily, daily_lower, daily_upper, horizon_days, today
        ),
    }


def compute_session_forecasts(
    session: dict[str, Any],
    horizon_days: int = 14,
    facility_id: str | None = None,
    include_archived: bool = False,
) -> list[dict[str, Any]]:
    """Compute stockout predictions for every active facility-medicine pair in a session."""
    session_id = session["id"]
    dataset_mode = session["dataset_mode"]
    scenario = session.get("active_scenario") or {}
    scen_sig = json.dumps(scenario, sort_keys=True) if scenario else "base"
    cache_key = f"forecasts:{horizon_days}:{facility_id or 'all'}:{include_archived}:{scen_sig}"
    cached = get_cached_value(session_id, cache_key)
    if cached is not None:
        return cached

    today = date.today()
    today_iso = today.isoformat()
    inv_rows, batch_rows, po_rows, session_hist_rows = _fetch_session_forecast_inputs(
        session_id, dataset_mode, facility_id, include_archived
    )
    batches_by_pair, pos_by_pair, hist_by_pair, session_hist_pairs = _prepare_session_pair_groups(
        dataset_mode, batch_rows, po_rows, session_hist_rows
    )
    extra_delay_days = int(scenario.get("supplier_delay_days", 0) or 0)

    results = [
        _compute_single_pair_forecast(
            row=row,
            dataset_mode=dataset_mode,
            horizon_days=horizon_days,
            extra_delay_days=extra_delay_days,
            scenario=scenario,
            today=today,
            today_iso=today_iso,
            batches_by_pair=batches_by_pair,
            pos_by_pair=pos_by_pair,
            hist_by_pair=hist_by_pair,
            session_hist_pairs=session_hist_pairs,
        )
        for row in inv_rows
    ]
    results.sort(
        key=lambda r: (
            _RISK_ORDER.get(r["risk_level"], 9),
            r["days_until_stockout"] if r["days_until_stockout"] is not None else 9999.0,
            -r["projected_shortage_qty"],
        )
    )
    set_cached_value(session_id, cache_key, results)
    return results
