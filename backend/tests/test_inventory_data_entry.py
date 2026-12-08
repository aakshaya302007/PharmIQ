"""Tests for complete medicine data-entry workflows, INR currency, and dynamic recalculation."""

from __future__ import annotations

from datetime import date, timedelta

from fastapi.testclient import TestClient


def _create_session(client: TestClient) -> str:
    res = client.post("/api/sessions", json={"dataset_mode": "standard"})
    assert res.status_code == 200
    return res.json()["session_token"]


def test_add_medicine_batch_adjust_consume_edit_archive_and_movements(client: TestClient) -> None:
    tok_a = _create_session(client)
    tok_b = _create_session(client)
    headers_a = {"X-Session-Token": tok_a}
    headers_b = {"X-Session-Token": tok_b}

    exp_future = (date.today() + timedelta(days=120)).isoformat()
    exp_past = (date.today() - timedelta(days=2)).isoformat()

    # 1. Past expiry date rejected
    bad_exp = client.post(
        "/api/medicines",
        json={
            "name": "Doxycycline",
            "category": "Antibiotics",
            "strength": "100 mg",
            "formulation": "Capsule",
            "unit": "capsules",
            "facility_id": "FAC-01",
            "batch_number": "DOXY-01",
            "initial_quantity": 80,
            "expiry_date": exp_past,
            "unit_cost": 14.5,
            "safety_stock": 20,
        },
        headers=headers_a,
    )
    assert bad_exp.status_code == 422

    # 2. Valid medicine creation (with no initial demand -> insufficient_data status)
    created = client.post(
        "/api/medicines",
        json={
            "name": "Doxycycline",
            "category": "Antibiotics",
            "strength": "100 mg",
            "formulation": "Capsule",
            "unit": "capsules",
            "facility_id": "FAC-01",
            "batch_number": "DOXY-01",
            "initial_quantity": 80,
            "expiry_date": exp_future,
            "unit_cost": 14.5,
            "safety_stock": 20,
        },
        headers=headers_a,
    )
    assert created.status_code == 200
    med_id = created.json()["created"]["medicine_id"]

    # 3. Duplicate formulation rejected in same session
    dup = client.post(
        "/api/medicines",
        json={
            "name": "Doxycycline",
            "category": "Antibiotics",
            "strength": "100 mg",
            "formulation": "Capsule",
            "unit": "capsules",
            "facility_id": "FAC-02",
            "batch_number": "DOXY-02",
            "initial_quantity": 50,
            "expiry_date": exp_future,
            "unit_cost": 14.5,
            "safety_stock": 15,
        },
        headers=headers_a,
    )
    assert dup.status_code == 409

    # 4. Session isolation: Session B must not see Session A's custom medicine
    inv_b = client.get("/api/inventory?search=Doxycycline", headers=headers_b).json()
    assert inv_b["total"] == 0

    # 5. Forecast shows 'insufficient_data' without fabricated history
    stk_before = client.get("/api/stockouts?search=Doxycycline", headers=headers_a).json()
    assert len(stk_before["items"]) == 1
    assert stk_before["items"][0]["model_used"] == "insufficient_data"

    # 6. Add batch, adjust stock, prevent negative inventory, record consumption, edit demand estimate
    add_b = client.post(
        "/api/inventory/batches",
        json={
            "facility_id": "FAC-01",
            "medicine_id": med_id,
            "batch_number": "DOXY-02",
            "quantity": 40,
            "expiry_date": exp_future,
        },
        headers=headers_a,
    )
    assert add_b.status_code == 200
    assert add_b.json()["usable_quantity"] == 120.0

    neg_adj = client.post(
        "/api/inventory/adjust",
        json={
            "facility_id": "FAC-01",
            "medicine_id": med_id,
            "quantity_delta": -500,
            "reason": "Impossible deduction",
            "confirm": True,
        },
        headers=headers_a,
    )
    assert neg_adj.status_code == 409

    ok_adj = client.post(
        "/api/inventory/adjust",
        json={
            "facility_id": "FAC-01",
            "medicine_id": med_id,
            "quantity_delta": -20,
            "reason": "Damaged blister pack removal",
            "confirm": True,
        },
        headers=headers_a,
    )
    assert ok_adj.status_code == 200
    assert ok_adj.json()["usable_quantity"] == 100.0

    cons = client.post(
        "/api/inventory/consume",
        json={
            "facility_id": "FAC-01",
            "medicine_id": med_id,
            "quantity": 10,
            "notes": "Ward dispensing",
            "confirm": True,
        },
        headers=headers_a,
    )
    assert cons.status_code == 200
    assert cons.json()["usable_quantity"] == 90.0

    # Edit metadata to provide initial_daily_demand -> forecast recalculates dynamically
    edit_res = client.patch(
        f"/api/medicines/{med_id}",
        json={
            "facility_id": "FAC-01",
            "safety_stock": 25,
            "initial_daily_demand": 15,
            "confirm": True,
        },
        headers=headers_a,
    )
    assert edit_res.status_code == 200

    stk_after = client.get("/api/stockouts?search=Doxycycline", headers=headers_a).json()
    doxy = stk_after["items"][0]
    assert doxy["model_used"] == "initial_demand_estimate"
    assert doxy["predicted_daily_demand"] == 15.0
    assert doxy["usable_stock"] == 90.0
    assert doxy["days_until_stockout"] == 6.0

    # AI Assistant reflects newly added medicine
    ai_res = client.post(
        "/api/assistant/query",
        json={"question": "What is the stock status of Doxycycline?"},
        headers=headers_a,
    )
    assert ai_res.status_code == 200
    assert "Doxycycline" in ai_res.json()["direct_answer"]
    assert "$" not in ai_res.json()["direct_answer"] and "USD" not in ai_res.json()["direct_answer"]

    # Movement history recorded all 4 actions
    movs = client.get(
        f"/api/inventory/movements?facility_id=FAC-01&medicine_id={med_id}",
        headers=headers_a,
    ).json()["items"]
    assert len(movs) == 4

    # Archive & Restore preserves audit history
    arch = client.post(
        "/api/inventory/archive",
        json={"facility_id": "FAC-01", "medicine_id": med_id, "archived": True, "confirm": True},
        headers=headers_a,
    )
    assert arch.status_code == 200
    assert arch.json()["archived"] is True

    active_list = client.get("/api/inventory?search=Doxycycline", headers=headers_a).json()
    assert active_list["total"] == 0
    archived_list = client.get(
        "/api/inventory?search=Doxycycline&status=Archived", headers=headers_a
    ).json()
    assert archived_list["total"] == 1


def test_inr_currency_consistency_across_api_and_csv(client: TestClient) -> None:
    tok = _create_session(client)
    headers = {"X-Session-Token": tok}

    health = client.get("/api/health").json()
    assert health["currency"] == "INR"

    exp = client.get("/api/expiry?window_days=45", headers=headers).json()
    for b in exp["batches"]:
        assert "$" not in b["explanation"]

    csv_text = client.get("/api/analytics/export", headers=headers).text
    assert "Unit Cost (INR)" in csv_text
    assert "Inventory Value (INR)" in csv_text
    assert "$" not in csv_text
