"""Verification suite for Explainable Analytics, Whole-Unit Enforcement, Eligibility & Smart Navigation."""

from __future__ import annotations

import math
from datetime import date, timedelta

from fastapi.testclient import TestClient


def _create_session(client: TestClient) -> str:
    res = client.post("/api/sessions", json={"dataset_mode": "standard"})
    assert res.status_code == 200
    return res.json()["session_token"]


def test_whole_number_enforcement_across_modules(client: TestClient) -> None:
    tok = _create_session(client)
    headers = {"X-Session-Token": tok}
    exp_date = (date.today() + timedelta(days=90)).isoformat()

    # 1. Fractional indivisible package entry must return 422
    bad_med = client.post(
        "/api/medicines",
        json={
            "name": "MeropenemTest",
            "category": "Antibiotics",
            "strength": "1 g",
            "formulation": "Vial",
            "unit": "vials",
            "facility_id": "FAC-01",
            "batch_number": "MERO-FRAC",
            "initial_quantity": 12.5,
            "expiry_date": exp_date,
            "unit_cost": 450.0,
            "safety_stock": 10,
        },
        headers=headers,
    )
    assert bad_med.status_code == 422

    bad_adj = client.post(
        "/api/inventory/adjust",
        json={
            "facility_id": "FAC-02",
            "medicine_id": "MED-03",
            "quantity_delta": 2.25,
            "reason": "Fractional check",
            "confirm": True,
        },
        headers=headers,
    )
    assert bad_adj.status_code == 422

    bad_po = client.post(
        "/api/procurement/simulate",
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "quantity": 15.75,
            "confirm": True,
        },
        headers=headers,
    )
    assert bad_po.status_code == 422

    # 2. All expiry eligible redistribution quantities and active proposals must be integers
    exp = client.get("/api/expiry?window_days=45", headers=headers).json()
    for b in exp["batches"]:
        q = float(b["eligible_redistribution_qty"])
        assert abs(q - round(q)) < 1e-6, f"Fractional eligible qty on {b['batch_number']}: {q}"

    props = client.get("/api/redistribution", headers=headers).json()["items"]
    assert props
    for p in props:
        q = float(p["quantity"])
        assert abs(q - round(q)) < 1e-6, f"Fractional proposal qty on {p['id']}: {q}"


def test_expiry_diazepam_flow_smart_filters_and_constraints(client: TestClient) -> None:
    tok = _create_session(client)
    tok_other = _create_session(client)
    h = {"X-Session-Token": tok}
    h_other = {"X-Session-Token": tok_other}

    # 1. Inspect Expiry Intelligence for Diazepam & Expired Cetirizine
    exp = client.get("/api/expiry?window_days=45", headers=h).json()
    diaz = next(b for b in exp["batches"] if b["medicine_id"] == "MED-27")
    expected_int = float(math.floor(diaz["estimated_unused_quantity"]))
    assert diaz["estimated_unused_quantity"] > 14.0
    assert diaz["eligible_redistribution_qty"] == expected_int
    assert diaz["redistribution_eligible"] is True
    assert diaz["handling_restriction"] and "Controlled" in diaz["handling_restriction"]

    ceti_exp = next(b for b in exp["batches"] if b["batch_number"] == "CETI-LCMC-EXP01")
    assert ceti_exp["redistribution_eligible"] is False
    assert "Batch already expired" in ceti_exp["eligibility_reasons"]

    # 2. Smart Search & Filter on Smart Redistribution (exact Diazepam context link)
    filtered = client.get(
        f"/api/redistribution?medicine_id={diaz['medicine_id']}&batch_id={diaz['batch_id']}&donor_facility_id={diaz['facility_id']}",
        headers=h,
    ).json()
    assert len(filtered["items"]) == 1
    d_prop = filtered["items"][0]
    assert d_prop["quantity"] == expected_int
    assert d_prop["medicine_name"] == "Diazepam"
    assert d_prop["donor_stock_remaining"] >= d_prop["donor_min_buffer"]
    assert filtered["batch_assessment"]["redistribution_eligible"] is True

    # Partial search & driver filter
    srch = client.get("/api/redistribution?search=cph&reason_type=expiry", headers=h).json()
    assert any(p["id"] == d_prop["id"] for p in srch["items"])

    # Invalid batch identifier handled safely & isolated per session
    bad_batch = client.get("/api/redistribution?batch_id=BAT-NONEXISTENT-999", headers=h).json()
    assert bad_batch["items"] == []
    assert bad_batch["batch_assessment"]["found"] is False

    # 3. Complete simulated Diazepam transfer (controlled medicine requires explicit attestation)
    assert (
        client.post(
            f"/api/redistribution/{d_prop['id']}/approve",
            json={"confirm": True, "controlled_compliance_ack": False},
            headers=h,
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/redistribution/{d_prop['id']}/approve",
            json={"confirm": True, "controlled_compliance_ack": True},
            headers=h,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/redistribution/{d_prop['id']}/dispatch",
            json={"confirm": True, "controlled_compliance_ack": False},
            headers=h,
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/redistribution/{d_prop['id']}/dispatch",
            json={"confirm": True, "controlled_compliance_ack": True},
            headers=h,
        ).status_code
        == 200
    )

    # Verify batch allocation accounting during In Transit state (On-Hand vs Reserved vs Dispatched vs Additional)
    in_transit_check = client.get(
        f"/api/redistribution?medicine_id={diaz['medicine_id']}&batch_id={diaz['batch_id']}&donor_facility_id={diaz['facility_id']}",
        headers=h,
    ).json()
    assert len(in_transit_check["items"]) == 1
    assert in_transit_check["items"][0]["status"] == "in_transit"
    assert in_transit_check["items"][0]["batch_in_transit_qty"] == expected_int
    assert in_transit_check["batch_assessment"]["batch_in_transit_qty"] == expected_int
    assert in_transit_check["batch_assessment"]["batch_reserved_qty"] == expected_int
    assert in_transit_check["batch_assessment"]["batch_on_hand_qty"] == 37
    assert in_transit_check["batch_assessment"]["batch_unreserved_qty"] == 37 - expected_int
    assert in_transit_check["batch_assessment"]["eligible_redistribution_qty"] == 0
    assert "In-Transit" in in_transit_check["batch_assessment"]["eligibility_status"]

    assert (
        client.post(
            f"/api/redistribution/{d_prop['id']}/complete",
            json={"confirm": True, "controlled_compliance_ack": True},
            headers=h,
        ).status_code
        == 200
    )

    analytics = client.get("/api/analytics", headers=h).json()
    assert analytics["completed_simulated_outcomes"]["completed_transfers"] == 1
    assert analytics["completed_simulated_outcomes"]["wastage_prevented_value_inr"] >= 500.0

    # Session B unaffected
    analytics_b = client.get("/api/analytics", headers=h_other).json()
    assert analytics_b["completed_simulated_outcomes"]["completed_transfers"] == 0

    # Cross-session batch isolation: Session A's batch_id must not leak to Session B
    cross_sess = client.get(f"/api/redistribution?batch_id={diaz['batch_id']}", headers=h_other).json()
    assert cross_sess["batch_assessment"]["found"] is False

    # 4. Block Crestwood lane via Scenario Simulator -> verify Diazepam eligibility fails safely cleanly
    diaz_other = next(
        b for b in client.get("/api/expiry?window_days=45", headers=h_other).json()["batches"]
        if b["medicine_id"] == "MED-27"
    )
    scen = client.post(
        "/api/scenarios/apply",
        json={
            "scenario_type": "transport_disruption",
            "blocked_lane_facility_id": "FAC-05",
            "horizon_days": 14,
        },
        headers=h_other,
    )
    assert scen.status_code == 200
    blocked_check = client.get(
        f"/api/redistribution?medicine_id={diaz_other['medicine_id']}&batch_id={diaz_other['batch_id']}&donor_facility_id={diaz_other['facility_id']}",
        headers=h_other,
    ).json()
    assert blocked_check["items"] == []
    assert blocked_check["batch_assessment"]["redistribution_eligible"] is False
    assert "Transportation constraint failed" in blocked_check["batch_assessment"]["eligibility_reasons"]


def test_explainable_analytics_health_and_7_ai_questions(client: TestClient) -> None:
    tok = _create_session(client)
    headers = {"X-Session-Token": tok}

    ana = client.get("/api/analytics", headers=headers).json()
    assert ana["total_skus"] == 170
    assert sum(r["count"] for r in ana["risk_distribution"]) == 170
    assert len(ana["facility_inventory_health"]) == 5
    for fh in ana["facility_inventory_health"]:
        assert fh["stockout_safe_count"] + fh["Critical"] + fh["High"] == fh["total_items"]
        assert "overall_safety_pct" in fh and "expiry_health_pct" in fh
    assert "risk_distribution" in ana["chart_explanations"]
    assert ana["redistribution_opportunities"]["projected_relief_by_unit"]

    # Apply demand surge before asking simulation question
    client.post(
        "/api/scenarios/apply",
        json={"scenario_type": "demand_increase", "demand_multiplier": 2.0, "horizon_days": 14},
        headers=headers,
    )

    explain_queries = [
        ("How was this graph generated?", "Ridge"),
        ("Why is Metro General Hospital's inventory health low?", "Stockout Health"),
        ("Why is Diazepam recommended for redistribution?", "Diazepam"),
        ("Why is Oxytocin not recommended for expiry-driven redistribution?", "Oxytocin"),
        ("How is predicted unused stock calculated?", "FEFO"),
        ("How is procurement cost calculated?", "30"),
        ("Why did the number of critical medicines change after simulation?", "Critical risks move from"),
    ]
    for q, token in explain_queries:
        res = client.post(
            "/api/assistant/query",
            json={"question": q, "conversation_id": f"exp-{hash(q) & 0xFFF}"},
            headers=headers,
        )
        assert res.status_code == 200
        body = res.json()
        assert "$" not in body["direct_answer"]
        combined = f"{body['heading']} {body['direct_answer']} {body.get('risk_summary', '')}"
        assert token.lower() in combined.lower(), f"Missing '{token}' for '{q}': {combined}"
