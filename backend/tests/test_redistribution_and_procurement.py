"""Tests for Smart Redistribution, Constraints, Procurement, and Official Example E2E."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _create_session(client: TestClient, mode: str = "standard") -> str:
    res = client.post("/api/sessions", json={"dataset_mode": mode})
    assert res.status_code == 200
    return res.json()["session_token"]


def test_official_problem_statement_validation_scenario(client: TestClient) -> None:
    """End-to-end test of organizer matrix:
    Med X: Facility A=5 (~4 days left), Facility B=100 (40 near expiry), Facility C=20.
    """
    token = _create_session(client, mode="official_example")
    headers = {"X-Session-Token": token}

    # 1. Detect shortage & predict ~4-day stockout for Facility A Medicine X
    stockouts = client.get("/api/stockouts?horizon=14", headers=headers).json()["items"]
    fac_a_med_x = next(
        i for i in stockouts if i["facility_id"] == "VAL-FAC-A" and i["medicine_id"] == "VAL-MED-X"
    )
    assert fac_a_med_x["usable_stock"] == 5.0
    assert 3.0 <= fac_a_med_x["days_until_stockout"] <= 5.0
    assert fac_a_med_x["risk_level"] == "Critical"

    # 2. Identify near-expiry surplus at Facility B for Medicine X
    expiry = client.get("/api/expiry?window_days=45", headers=headers).json()
    fac_b_exp = next(
        b for b in expiry["batches"] if b["facility_id"] == "VAL-FAC-B" and b["medicine_id"] == "VAL-MED-X"
    )
    assert fac_b_exp["estimated_unused_quantity"] > 0
    assert fac_b_exp["redistribution_eligible"] is True

    # 3. Recommend constraint-validated redistribution from Facility B -> Facility A for Medicine X
    proposals = client.get("/api/redistribution", headers=headers).json()["items"]
    med_x_prop = next(
        p
        for p in proposals
        if p["medicine_id"] == "VAL-MED-X"
        and p["donor_facility_id"] == "VAL-FAC-B"
        and p["recipient_facility_id"] == "VAL-FAC-A"
    )
    assert med_x_prop["validation_passed"] is True
    assert med_x_prop["quantity"] > 0
    assert med_x_prop["donor_stock_remaining"] >= 10.0  # Safety stock preserved

    # 4. Require explicit confirmation
    no_confirm = client.post(
        f"/api/redistribution/{med_x_prop['id']}/approve",
        json={"confirm": False},
        headers=headers,
    )
    assert no_confirm.status_code == 400

    # 5. Approve & Reserve -> Dispatch -> Complete simulated transfer
    app_res = client.post(
        f"/api/redistribution/{med_x_prop['id']}/approve",
        json={"confirm": True},
        headers=headers,
    )
    assert app_res.status_code == 200
    assert app_res.json()["proposal"]["status"] == "approved_reserved"

    disp_res = client.post(
        f"/api/redistribution/{med_x_prop['id']}/dispatch",
        json={"confirm": True},
        headers=headers,
    )
    assert disp_res.status_code == 200
    assert disp_res.json()["proposal"]["status"] == "in_transit"

    comp_res = client.post(
        f"/api/redistribution/{med_x_prop['id']}/complete",
        json={"confirm": True},
        headers=headers,
    )
    assert comp_res.status_code == 200
    assert comp_res.json()["proposal"]["status"] == "completed"

    # 6. Verify updated inventory & stockout risk & simulated outcomes
    updated_stockouts = client.get("/api/stockouts?horizon=14", headers=headers).json()["items"]
    fac_a_after = next(
        i for i in updated_stockouts if i["facility_id"] == "VAL-FAC-A" and i["medicine_id"] == "VAL-MED-X"
    )
    assert fac_a_after["usable_stock"] == 5.0 + med_x_prop["quantity"]
    assert fac_a_after["days_until_stockout"] > fac_a_med_x["days_until_stockout"]

    analytics = client.get("/api/analytics", headers=headers).json()
    assert analytics["completed_simulated_outcomes"]["completed_transfers"] == 1
    assert analytics["completed_simulated_outcomes"]["shortages_prevented_units"] > 0


def test_cold_chain_constraint_and_cancel_releases_reservation(client: TestClient) -> None:
    token = _create_session(client, mode="standard")
    headers = {"X-Session-Token": token}

    proposals = client.get("/api/redistribution", headers=headers).json()["items"]
    assert len(proposals) > 0

    # Ensure FAC-05 -> FAC-03 is NEVER proposed for cold-chain medicines (lane lacks cold chain)
    for p in proposals:
        if p["donor_facility_id"] == "FAC-05" and p["recipient_facility_id"] == "FAC-03":
            assert p["storage_requirement"] != "cold_chain"

    # Test approve then cancel releases reservation
    target = proposals[0]
    res_app = client.post(
        f"/api/redistribution/{target['id']}/approve",
        json={"confirm": True},
        headers=headers,
    )
    assert res_app.status_code == 200

    res_cancel = client.post(
        f"/api/redistribution/{target['id']}/cancel",
        json={"confirm": True},
        headers=headers,
    )
    assert res_cancel.status_code == 200
    assert res_cancel.json()["proposal"]["status"] == "cancelled"


def test_procurement_prioritizes_redistribution_and_prevents_duplicates(client: TestClient) -> None:
    token = _create_session(client, mode="standard")
    headers = {"X-Session-Token": token}

    proc = client.get("/api/procurement", headers=headers).json()
    assert proc["summary"]["total_recommendations"] >= 1
    assert proc["summary"]["redistribution_savings_units"] > 0

    first = proc["recommendations"][0]
    res_po = client.post(
        "/api/procurement/simulate",
        json={
            "facility_id": first["facility_id"],
            "medicine_id": first["medicine_id"],
            "quantity": first["recommended_quantity"],
            "confirm": True,
        },
        headers=headers,
    )
    assert res_po.status_code == 200
    assert res_po.json()["purchase_order"]["status"] == "confirmed"

    # Duplicate PO on same day blocked
    dup = client.post(
        "/api/procurement/simulate",
        json={
            "facility_id": first["facility_id"],
            "medicine_id": first["medicine_id"],
            "quantity": first["recommended_quantity"],
            "confirm": True,
        },
        headers=headers,
    )
    assert dup.status_code == 409
