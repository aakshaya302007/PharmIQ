"""Tests for Predictive Stockout Intelligence and Medicine Expiry Intelligence."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _create_session(client: TestClient, mode: str = "standard") -> str:
    res = client.post("/api/sessions", json={"dataset_mode": mode})
    assert res.status_code == 200
    return res.json()["session_token"]


def test_health_and_dashboard_dynamic_values(client: TestClient) -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["database"]["backend"] == "sqlite"

    token = _create_session(client)
    dash = client.get("/api/dashboard", headers={"X-Session-Token": token})
    assert dash.status_code == 200
    payload = dash.json()
    assert payload["kpis"]["facilities_monitored"] == 5
    assert payload["kpis"]["medicines_monitored"] == 34
    assert payload["kpis"]["critical_stockout_risks"] >= 1
    assert len(payload["demand_outlook"]) > 14


def test_stockout_horizons_zero_demand_and_sparse_edge_cases(client: TestClient) -> None:
    token = _create_session(client)
    headers = {"X-Session-Token": token}

    for horizon in (7, 14, 30):
        res = client.get(f"/api/stockouts?horizon={horizon}&page_size=200", headers=headers)
        assert res.status_code == 200
        body = res.json()
        assert body["horizon_days"] == horizon
        assert body["summary"]["total_evaluated"] == 170

        # Verify zero-consumption case (FAC-03 / MED-34)
        zero_item = next(
            i for i in body["items"] if i["facility_id"] == "FAC-03" and i["medicine_id"] == "MED-34"
        )
        assert zero_item["predicted_daily_demand"] == 0.0
        assert zero_item["days_until_stockout"] is None
        assert zero_item["risk_level"] == "Low"
        assert zero_item["model_used"] == "zero_demand_baseline"

        # Verify sparse data case (FAC-05 / MED-27)
        sparse_item = next(
            i for i in body["items"] if i["facility_id"] == "FAC-05" and i["medicine_id"] == "MED-27"
        )
        assert sparse_item["predicted_daily_demand"] >= 0.0
        assert sparse_item["explanation"]["supporting_evidence"]


def test_expiry_excludes_expired_from_usable_and_transfers(client: TestClient) -> None:
    token = _create_session(client)
    headers = {"X-Session-Token": token}

    # Check inventory for FAC-02 MED-09 (has 120 expired units)
    inv = client.get("/api/inventory?facility_id=FAC-02&search=Cetirizine", headers=headers)
    assert inv.status_code == 200
    ceti = inv.json()["items"][0]
    assert ceti["expired_quantity"] == 120.0
    assert all(
        b["available_quantity"] == 0.0 for b in ceti["batches"] if b["is_expired"]
    )

    exp = client.get("/api/expiry?window_days=45", headers=headers)
    assert exp.status_code == 200
    exp_body = exp.json()
    assert exp_body["summary"]["expired_batches"] >= 1
    assert exp_body["summary"]["near_expiry_batches"] >= 1
    expired_rows = [b for b in exp_body["batches"] if b["expiry_risk"] == "Expired"]
    assert expired_rows
    assert all(b["redistribution_eligible"] is False for b in expired_rows)
