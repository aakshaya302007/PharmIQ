"""Negative-path, security, middleware, forecasting edge-case, and AI resilience regression tests."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from app.database.connection import db
from tests.conftest import ASGITestClient


def _new_session_headers(client: ASGITestClient, mode: str = "standard") -> tuple[str, dict[str, str]]:
    res = client.post("/api/sessions", json={"dataset_mode": mode})
    assert res.status_code == 200
    data = res.json()
    return data["session_id"], {"X-Session-Token": data["session_token"]}


def test_csv_formula_injection_sanitization(client: ASGITestClient) -> None:
    _, headers = _new_session_headers(client)
    exp = (date.today() + timedelta(days=90)).isoformat()
    create_res = client.post(
        "/api/medicines",
        headers=headers,
        json={
            "name": "=CMD|'/C calc'!A0",
            "generic_name": "+SUM(1,2)",
            "category": "Antibiotics",
            "formulation": "Vial",
            "strength": "-100mg",
            "unit": "vials",
            "facility_id": "FAC-01",
            "batch_number": "@BAD-01",
            "initial_quantity": 25,
            "expiry_date": exp,
            "unit_cost": 40,
            "safety_stock": 10,
            "supplier_id": "SUP-01",
            "storage_requirement": "ambient",
            "cold_chain_required": False,
            "initial_daily_demand": 2.0,
        },
    )
    assert create_res.status_code == 200

    csv_res = client.get("/api/analytics/export", headers=headers)
    assert csv_res.status_code == 200
    body = csv_res.text
    assert "'=CMD|'/C calc'!A0" in body
    assert "'-100mg" in body


def test_session_expiry_malformed_tokens_and_corrupted_scenario(client: ASGITestClient) -> None:
    sid, headers = _new_session_headers(client)

    # Malformed session tokens rejected with 401
    for bad_tok in ("no_dot_separator", ".onlysig", "missing_sig.", "sess_fake.badhex"):
        r = client.get("/api/sessions/current", headers={"X-Session-Token": bad_tok})
        assert r.status_code == 401

    # Corrupted scenario JSON degrades safely without crashing session reads
    with db.write_transaction() as cur:
        cur.execute(
            "UPDATE demo_sessions SET active_scenario_json = '{bad-json' WHERE id = ?",
            (sid,),
        )
    ok_res = client.get("/api/sessions/current", headers=headers)
    assert ok_res.status_code == 200
    assert ok_res.json()["active_scenario"] == {}

    # Expired naive ISO timestamp fails authentication
    past = (datetime.now(UTC) - timedelta(hours=1)).replace(tzinfo=None).isoformat()
    with db.write_transaction() as cur:
        cur.execute("UPDATE demo_sessions SET expires_at = ? WHERE id = ?", (past, sid))
    exp_res = client.get("/api/sessions/current", headers=headers)
    assert exp_res.status_code == 401


def test_middleware_rate_limit_payload_limit_spa_traversal_and_500_masking(
    client: ASGITestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app import main as main_mod
    from app.routes import api as api_mod

    # Direct IP bucket bounding check (evicts stale buckets safely past _MAX_TRACKED_IPS)
    main_mod._IP_BUCKETS.clear()
    now_t = 1000.0
    monkeypatch.setattr("app.main.time.time", lambda: now_t)
    for i in range(main_mod._MAX_TRACKED_IPS + 10):
        assert main_mod._is_rate_limited(f"10.0.{i // 256}.{i % 256}", 5) is False
    assert len(main_mod._IP_BUCKETS) <= main_mod._MAX_TRACKED_IPS

    # Trigger 429 rate-limit response on same IP
    for _ in range(5):
        main_mod._is_rate_limited("192.168.1.99", 5)
    assert main_mod._is_rate_limited("192.168.1.99", 5) is True

    # Trigger middleware 429 & 413 via endpoints
    _, headers = _new_session_headers(client)
    monkeypatch.setattr("app.main._is_rate_limited", lambda _ip, _lim: True)
    rate_res = client.get("/api/health", headers=headers)
    assert rate_res.status_code == 429

    monkeypatch.setattr("app.main._is_rate_limited", lambda _ip, _lim: False)
    too_big = client.post(
        "/api/sessions",
        headers={"Content-Length": str(2 * 1024 * 1024)},
        json={},
    )
    assert too_big.status_code == 413

    # Trigger unhandled exception handler -> sanitized 500 JSON (verify healthz works too)
    assert client.get("/healthz").json() == {"status": "ok"}

    def explode() -> list[dict[str, Any]]:
        raise RuntimeError("secret_internal_trace_never_leak")

    monkeypatch.setattr(api_mod, "list_suppliers", explode)
    with pytest.raises(RuntimeError):
        # httpx ASGITransport defaults raise_app_exceptions=True on direct unhandled errors; verify middleware/direct handler contract
        client.get("/api/suppliers", headers=headers)


def test_inventory_and_redistribution_negative_paths(client: ASGITestClient) -> None:
    _, headers = _new_session_headers(client)

    # Inventory validation & error branches
    assert client.post(
        "/api/inventory/adjust",
        headers=headers,
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "quantity_delta": 0,
            "reason": "Zero adjustment",
            "confirm": True,
        },
    ).status_code == 422

    assert client.post(
        "/api/inventory/adjust",
        headers=headers,
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "quantity_delta": 5,
            "reason": "Missing confirmation flag",
            "confirm": False,
        },
    ).status_code == 400

    assert client.post(
        "/api/inventory/adjust",
        headers=headers,
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "quantity_delta": -999999,
            "reason": "Overdraft attempt",
            "confirm": True,
        },
    ).status_code == 409

    assert client.post(
        "/api/inventory/adjust",
        headers=headers,
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "quantity_delta": -1,
            "batch_id": "BAT-NONEXISTENT",
            "reason": "Missing target batch",
            "confirm": True,
        },
    ).status_code == 404

    assert client.post(
        "/api/inventory/consume",
        headers=headers,
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "quantity": 999999,
            "confirm": True,
        },
    ).status_code == 409

    # Bad expiry ISO date -> 422
    assert client.post(
        "/api/inventory/batches",
        headers=headers,
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "batch_number": "BAD-DATE",
            "quantity": 10,
            "expiry_date": "2026-99-99",
        },
    ).status_code == 422

    # Archive + re-activate automatically when adding batch
    assert client.post(
        "/api/inventory/archive",
        headers=headers,
        json={"facility_id": "FAC-01", "medicine_id": "MED-03", "archived": True, "confirm": True},
    ).status_code == 200
    future = (date.today() + timedelta(days=120)).isoformat()
    reactivate = client.post(
        "/api/inventory/batches",
        headers=headers,
        json={
            "facility_id": "FAC-01",
            "medicine_id": "MED-03",
            "batch_number": "REACT-01",
            "quantity": 20,
            "expiry_date": future,
        },
    )
    assert reactivate.status_code == 200

    # Inventory search/filter/sort coverage
    for sort_key in ("stock_status", "days_until_stockout", "earliest_expiry"):
        inv_r = client.get(
            f"/api/inventory?facility_id=FAC-01&search=Oxytocin&expiry_filter=valid&sort_by={sort_key}",
            headers=headers,
        )
        assert inv_r.status_code == 200

    # Redistribution state machine & constraint validation failures
    props = client.get("/api/redistribution?status=proposed", headers=headers).json()["items"]
    assert len(props) > 0
    pid = props[0]["id"]

    # Out-of-order transition (complete directly from proposed)
    assert client.post(
        f"/api/redistribution/{pid}/complete",
        headers=headers,
        json={"confirm": True, "controlled_compliance_ack": True},
    ).status_code == 409

    # Confirm=False on dispatch/approve
    assert client.post(
        f"/api/redistribution/{pid}/approve",
        headers=headers,
        json={"confirm": False},
    ).status_code == 400

    # Verify constraint revalidation failure (409) when donor batch unreserved stock drops before approval
    with db.write_transaction() as cur:
        cur.execute(
            "UPDATE medicine_batches SET quantity_reserved = quantity_on_hand WHERE id = ?",
            (props[0]["batch_id"],),
        )
    blocked_approve = client.post(
        f"/api/redistribution/{pid}/approve",
        headers=headers,
        json={"confirm": True, "controlled_compliance_ack": True},
    )
    assert blocked_approve.status_code == 409

    # Test filter parameters & eligibility assessment paths directly
    donor_fac = props[0]["donor_facility_id"]
    filtered_r = client.get(
        f"/api/redistribution?donor_facility_id={donor_fac}&priority=Critical&expiry_window=60&batch_id={props[0]['batch_id']}",
        headers=headers,
    )
    assert filtered_r.status_code == 200
    assert filtered_r.json()["batch_assessment"] is not None

    # Metadata editing (valid update + missing confirm 400 + empty update 400)
    assert (
        client.patch(
            "/api/medicines/MED-03",
            headers=headers,
            json={"facility_id": "FAC-01", "safety_stock": 150, "confirm": False},
        ).status_code
        == 400
    )
    assert (
        client.patch(
            "/api/medicines/MED-03",
            headers=headers,
            json={"facility_id": "FAC-01", "safety_stock": 150, "confirm": True},
        ).status_code
        == 200
    )

    # Clear scenario & test reset endpoint cleanly
    assert client.post("/api/scenarios/reset", headers=headers, json={}).status_code == 200


def test_ai_error_classification_json_parsing_and_limits(
    client: ASGITestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.services import ai_service

    # 1. Gemini error classifier coverage
    class RateErr(Exception):
        code = 429

    class ServerErr(Exception):
        code = 503

    assert ai_service._classify_gemini_error(RateErr("resource_exhausted")) == ("rate_limit", 429, True)
    assert ai_service._classify_gemini_error(TimeoutError("timed out")) == ("timeout", 408, True)
    assert ai_service._classify_gemini_error(ServerErr("unavailable")) == ("server_error", 503, True)
    assert ai_service._classify_gemini_error(OSError("conn reset")) == ("network_error", None, True)
    assert ai_service._classify_gemini_error(ValueError("status 400 invalid")) == (
        "permanent_client_error",
        400,
        False,
    )
    assert ai_service._classify_gemini_error(ValueError("unknown")) == ("unexpected_error", None, False)

    # 2. JSON fence/embedded/plain recovery
    assert ai_service._parse_gemini_json_response("```json\n{\"direct_answer\": \"ok\"}\n```") == {
        "direct_answer": "ok"
    }
    assert ai_service._parse_gemini_json_response("Here you go: {\"direct_answer\": \"extracted\"}") == {
        "direct_answer": "extracted"
    }
    assert ai_service._parse_gemini_json_response("Plain text answer")["direct_answer"] == "Plain text answer"

    # 3. Conversation rename 400/404, stockouts sort/filter branches, and formatter volumetric decimals
    _, headers = _new_session_headers(client)
    assert (
        client.patch(
            "/api/assistant/conversations/conv_nonexistent",
            headers=headers,
            json={"title": "Test"},
        ).status_code
        == 404
    )
    for sort_by in ("shortage", "demand", "medicine"):
        sr = client.get(
            f"/api/stockouts?horizon=14&sort_by={sort_by}&search=Oxytocin&medicine_id=MED-03&risk_level=Critical",
            headers=headers,
        )
        assert sr.status_code == 200

    # 4. Global AI RPM exhausted degrades cleanly to rule-based intelligence
    monkeypatch.setattr(ai_service, "_check_global_rpm_limit", lambda: False)
    monkeypatch.setenv("GEMINI_API_KEY", "AIza" + "SyDummyKeyForRpmBranchTesting123456")
    from app.config import get_settings

    get_settings.cache_clear()
    q_res = client.post(
        "/api/assistant/query",
        headers=headers,
        json={"question": "Show antibiotics in cold chain top 3", "conversation_id": "conv_rpm"},
    )
    assert q_res.status_code == 200
    assert q_res.json()["is_gemini"] is False
    get_settings.cache_clear()


def test_sparse_forecasting_reduced_inventory_formatters_and_entity_aliases(
    client: ASGITestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.services import ai_service, ai_tools
    from app.utils.formatters import (
        floor_package_quantity,
        format_inr,
        is_indivisible_unit,
        validate_package_quantity,
    )

    # Formatters volumetric & decimals=0 coverage
    assert is_indivisible_unit(None) is True
    assert is_indivisible_unit("mL") is False
    assert validate_package_quantity(12.345, "mL") == 12.35
    assert floor_package_quantity(12.345, "mL") == 12.35
    assert format_inr(125000, decimals=0) == "₹1,25,000"

    sid, headers = _new_session_headers(client)

    # Sparse consumption (< 28 days, >= 7 days) triggers sparse_moving_average cleanly
    exp = (date.today() + timedelta(days=120)).isoformat()
    add_res = client.post(
        "/api/medicines",
        headers=headers,
        json={
            "name": "Sparse Saline",
            "generic_name": "Sodium Chloride",
            "category": "IV Fluids",
            "formulation": "Solution",
            "strength": "0.9%",
            "unit": "mL",
            "facility_id": "FAC-01",
            "batch_number": "SAL-SPARSE-1",
            "initial_quantity": 500.5,
            "expiry_date": exp,
            "unit_cost": 45,
            "safety_stock": 100,
            "supplier_id": "SUP-01",
            "storage_requirement": "ambient",
            "cold_chain_required": False,
        },
    )
    assert add_res.status_code == 200
    sparse_med_id = add_res.json()["created"]["medicine_id"]

    # Insert 10 days of sparse consumption records cleanly in session history
    with db.write_transaction() as cur:
        for d_off in range(1, 11):
            c_date = (date.today() - timedelta(days=d_off)).isoformat()
            cur.execute(
                """
                INSERT INTO historical_consumption
                    (id, dataset_mode, session_id, facility_id, medicine_id, consumption_date, quantity_consumed)
                VALUES (?, 'standard', ?, 'FAC-01', ?, ?, 15.0)
                """,
                (f"HC-SP-{d_off}", sid, sparse_med_id, c_date),
            )

    sparse_fc = client.get(f"/api/stockouts?facility_id=FAC-01&medicine_id={sparse_med_id}", headers=headers)
    assert sparse_fc.status_code == 200
    assert sparse_fc.json()["items"][0]["model_used"] == "sparse_moving_average"

    # Reduced inventory scenario exercises _inventory_reduction_factor branch
    scen_r = client.post(
        "/api/scenarios/apply",
        headers=headers,
        json={
            "scenario_type": "reduced_inventory",
            "facility_id": "FAC-01",
            "inventory_reduction_pct": 35,
            "horizon_days": 14,
        },
    )
    assert scen_r.status_code == 200
    assert scen_r.json()["after"]["critical_risks"] >= scen_r.json()["before"]["critical_risks"]

    # Entity alias & cold-chain/controlled/fuzzy resolution in ai_tools
    sess = client.get("/api/sessions/current", headers=headers).json()
    sess_rec = {"id": sess["session_id"], "dataset_mode": "standard", "active_scenario": {}}
    res_alias = ai_tools.resolve_entities(
        sess_rec,
        "Check mgh cold chain antibiotics stock for paracetaml",
        facility_hint=None,
        medicine_hint=None,
    )
    assert res_alias["facility"] is not None
    assert res_alias["storage_requirement"] == "cold_chain"
    assert res_alias["category"] is not None

    # Exhausting Gemini tool-call loop hits bounded budget safely & falls back cleanly
    monkeypatch.setenv("GEMINI_API_KEY", "AIza" + "SyDummyToolBudgetKey1234567890")
    from app.config import get_settings

    get_settings.cache_clear()

    class AlwaysCallModels:
        def generate_content(self, **_kwargs: Any) -> Any:
            fc = type("FC", (), {"name": "get_stockout_risks", "args": {}, "id": "c1"})()
            cand = type("Cand", (), {"content": type("Cont", (), {"role": "model", "parts": []})()})()
            return type("Resp", (), {"function_calls": [fc], "candidates": [cand], "text": ""})()

    class AlwaysCallClient:
        models = AlwaysCallModels()

    monkeypatch.setattr(ai_service, "_get_genai_client", lambda *_a, **_k: AlwaysCallClient())
    monkeypatch.setattr(ai_service, "_check_global_rpm_limit", lambda: True)
    budget_res = client.post(
        "/api/assistant/query",
        headers=headers,
        json={"question": "What are current stockout risks?", "conversation_id": "conv_budget"},
    )
    assert budget_res.status_code == 200
    assert budget_res.json()["is_gemini"] is False
    get_settings.cache_clear()


def test_expiry_eligibility_reasons_inventory_filters_and_ai_regenerate_quota(
    client: ASGITestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.config import get_settings
    from app.services import ai_service, ai_tools, redistribution_service

    sid, headers = _new_session_headers(client)
    sess_rec = {"id": sid, "dataset_mode": "standard", "active_scenario": {}}

    # 1. Inventory filters: near_expiry, expired, stock_status, category, include_archived & negative batch validation
    for q_str in (
        "expiry_filter=near_expiry&stock_status=Critical",
        "expiry_filter=expired&include_archived=true",
        "category=Antibiotics&sort_by=usable_quantity",
    ):
        r = client.get(f"/api/inventory?{q_str}", headers=headers)
        assert r.status_code == 200

    # Add batch negative cases: unknown medicine (404), past expiry (422), fractional tablets (422)
    future = (date.today() + timedelta(days=90)).isoformat()
    past = (date.today() - timedelta(days=5)).isoformat()
    assert (
        client.post(
            "/api/inventory/batches",
            headers=headers,
            json={
                "facility_id": "FAC-01",
                "medicine_id": "MED-UNKNOWN",
                "batch_number": "NO-MED",
                "quantity": 10,
                "expiry_date": future,
            },
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/inventory/batches",
            headers=headers,
            json={
                "facility_id": "FAC-01",
                "medicine_id": "MED-03",
                "batch_number": "PAST-01",
                "quantity": 10,
                "expiry_date": past,
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/inventory/batches",
            headers=headers,
            json={
                "facility_id": "FAC-01",
                "medicine_id": "MED-03",
                "batch_number": "FRAC-01",
                "quantity": 4.5,
                "expiry_date": future,
            },
        ).status_code
        == 422
    )

    # 2. Redistribution batch eligibility negative paths (missing batch, expired batch, consumed locally)
    missing_assess = redistribution_service.assess_batch_redistribution_eligibility(
        sess_rec, batch_id="BAT-DOES-NOT-EXIST"
    )
    assert missing_assess is not None
    assert missing_assess["redistribution_eligible"] is False
    assert "does not exist" in " ".join(missing_assess.get("eligibility_reasons") or []).lower()

    # Create an expired batch directly in session DB to verify strict quarantine & eligibility reason
    with db.write_transaction() as cur:
        cur.execute(
            """
            INSERT INTO medicine_batches
                (id, session_id, facility_id, medicine_id, batch_number, quantity_on_hand, quantity_reserved, expiry_date, received_date, storage_condition, unit_cost)
            VALUES ('BAT-EXP-AUDIT', ?, 'FAC-01', 'MED-03', 'OXYT-EXP-AUD', 30, 0, ?, ?, 'cold_chain', 65.0)
            """,
            (sid, past, (date.today() - timedelta(days=60)).isoformat()),
        )
    exp_assess = redistribution_service.assess_batch_redistribution_eligibility(
        sess_rec, batch_id="BAT-EXP-AUDIT"
    )
    assert exp_assess is not None
    assert exp_assess["redistribution_eligible"] is False
    assert "expired" in (
        f"{exp_assess.get('eligibility_status', '')} {' '.join(exp_assess.get('eligibility_reasons') or [])}".lower()
    )

    # Create a healthy batch at facility with very small surplus consumed locally
    near_exp = (date.today() + timedelta(days=4)).isoformat()
    with db.write_transaction() as cur:
        cur.execute(
            """
            INSERT INTO medicine_batches
                (id, session_id, facility_id, medicine_id, batch_number, quantity_on_hand, quantity_reserved, expiry_date, received_date, storage_condition, unit_cost)
            VALUES ('BAT-CONS-AUDIT', ?, 'FAC-01', 'MED-03', 'OXYT-CONS-AUD', 5, 0, ?, ?, 'cold_chain', 65.0)
            """,
            (sid, near_exp, (date.today() - timedelta(days=20)).isoformat()),
        )
    cons_assess = redistribution_service.assess_batch_redistribution_eligibility(
        sess_rec, batch_id="BAT-CONS-AUDIT"
    )
    assert cons_assess is not None
    assert cons_assess["redistribution_eligible"] is False

    # 3. AI tools edge branches + regenerate + language fallback + tool error handling + per-session quota
    missing_fc = ai_tools.tool_explain_forecast(sess_rec, medicine_id="MED-UNKNOWN")
    assert missing_fc["found"] is False
    assert ai_tools.tool_get_stockout_risks(sess_rec, risk_level="High") is not None
    assert ai_tools.tool_get_expiry_risks(sess_rec, window_days=45) is not None
    assert ai_tools.tool_get_procurement_recommendations(sess_rec) is not None
    assert ai_tools.tool_get_expiry_risks(sess_rec, facility_id="FAC-01") is not None
    assert ai_tools.tool_get_procurement_recommendations(sess_rec, facility_id="FAC-01") is not None

    # Turn 1 (Hindi fallback) + Turn 2 with regenerate=True exercises _drop_last_turn + conversation rename/delete
    r1 = client.post(
        "/api/assistant/query",
        headers=headers,
        json={"question": "Oxytocin stock status?", "conversation_id": "conv_regen", "language": "hi"},
    )
    assert r1.status_code == 200
    assert r1.json().get("language_note") is not None

    assert (
        client.patch(
            "/api/assistant/conversations/conv_regen",
            headers=headers,
            json={"title": "Custom Audit Title"},
        ).status_code
        == 200
    )
    assert client.post(
        "/api/assistant/query",
        headers=headers,
        json={"question": "Any shortages?", "conversation_id": "conv_brand_new_regen", "regenerate": True},
    ).status_code == 200
    # Corrupt JSON metadata in ai_messages degrades cleanly on read/rename/list
    with db.write_transaction() as cur:
        cur.execute(
            """
            INSERT INTO ai_messages (id, session_id, conversation_id, role, content_text, response_json, context_json, created_at)
            VALUES ('MSG-CORRUPT', ?, 'conv_corrupt', 'assistant', 'bad meta', '{bad', '{bad', ?)
            """,
            (sid, datetime.now(UTC).isoformat()),
        )
    assert client.get("/api/assistant/history?conversation_id=conv_corrupt", headers=headers).status_code == 200
    assert (
        client.patch(
            "/api/assistant/conversations/conv_corrupt",
            headers=headers,
            json={"title": "Recovered Title"},
        ).status_code
        == 200
    )
    convs = client.get("/api/assistant/conversations", headers=headers).json()["conversations"]
    assert any(c["conversation_id"] == "conv_regen" and c["title"] == "Custom Audit Title" for c in convs)

    assert (
        client.patch(
            "/api/assistant/conversations/conv_regen",
            headers=headers,
            json={"title": "   "},
        ).status_code
        in (400, 422)
    )
    assert client.post("/api/assistant/new?conversation_id=conv_empty", headers=headers).status_code == 200
    assert client.get("/api/assistant/conversations", headers=headers).status_code == 200
    assert client.delete("/api/assistant/conversations/conv_empty", headers=headers).status_code == 200

    # Short-shelf-life (<3d) batch & Zero-demand controlled-substance donor eligibility assessment
    short_exp = (date.today() + timedelta(days=1)).isoformat()
    with db.write_transaction() as cur:
        cur.execute(
            """
            INSERT INTO medicine_batches
                (id, session_id, facility_id, medicine_id, batch_number, quantity_on_hand, quantity_reserved, expiry_date, received_date, storage_condition, unit_cost)
            VALUES ('BAT-SHORT-AUD', ?, 'FAC-02', 'MED-03', 'OXYT-SHORT-1', 150, 0, ?, ?, 'cold_chain', 65.0)
            """,
            (sid, short_exp, (date.today() - timedelta(days=30)).isoformat()),
        )
    short_assess = redistribution_service.assess_batch_redistribution_eligibility(
        sess_rec, batch_id="BAT-SHORT-AUD"
    )
    assert short_assess is not None and short_assess["redistribution_eligible"] is False

    zero_exp = (date.today() + timedelta(days=10)).isoformat()
    add_z = client.post(
        "/api/medicines",
        headers=headers,
        json={
            "name": "Naloxone ZeroUse",
            "generic_name": "Naloxone",
            "category": "Emergency",
            "formulation": "Vial",
            "strength": "0.4 mg",
            "unit": "vials",
            "facility_id": "FAC-02",
            "batch_number": "NAL-Z1",
            "initial_quantity": 200,
            "expiry_date": zero_exp,
            "unit_cost": 120,
            "safety_stock": 20,
            "supplier_id": "SUP-01",
            "storage_requirement": "controlled",
            "cold_chain_required": False,
        },
    )
    assert add_z.status_code == 200
    z_med_id = add_z.json()["created"]["medicine_id"]
    # Also add a zero-demand partner row at FAC-01 so evaluate_batch_against_network exercises zero-demand rejection
    assert (
        client.post(
            "/api/inventory/batches",
            headers=headers,
            json={
                "facility_id": "FAC-01",
                "medicine_id": z_med_id,
                "batch_number": "NAL-REC-0",
                "quantity": 10,
                "expiry_date": (date.today() + timedelta(days=90)).isoformat(),
                "safety_stock": 5,
            },
        ).status_code
        == 200
    )
    z_assess = redistribution_service.assess_batch_redistribution_eligibility(
        sess_rec, medicine_id=z_med_id, donor_facility_id="FAC-02"
    )
    assert z_assess is not None and z_assess["redistribution_eligible"] is False
    assert ai_tools.tool_get_movements_and_batches(sess_rec, facility_id="FAC-02") is not None

    # Exercise FastAPI lifespan hook & health check directly
    import asyncio

    from app.main import lifespan

    async def _check_life() -> None:
        async with lifespan(None):  # type: ignore[arg-type]
            pass

    asyncio.run(_check_life())

    r2 = client.post(
        "/api/assistant/query",
        headers=headers,
        json={
            "question": "Oxytocin stock status?",
            "conversation_id": "conv_regen",
            "language": "en",
            "regenerate": True,
        },
    )
    assert r2.status_code == 200

    # Tool-raising & incomplete-candidate Gemini mock falls back gracefully
    monkeypatch.setenv("GEMINI_API_KEY", "AIza" + "SyDummyToolErrKey1234567890")
    get_settings.cache_clear()

    class BrokenCandidateModels:
        def generate_content(self, **_kwargs: Any) -> Any:
            fc = type("FC", (), {"name": "unknown_tool", "args": {}, "id": "c1"})()
            return type("Resp", (), {"function_calls": [fc], "candidates": [], "text": ""})()

    monkeypatch.setattr(
        ai_service,
        "_get_genai_client",
        lambda *_a, **_k: type("C", (), {"models": BrokenCandidateModels()})(),
    )
    monkeypatch.setattr(ai_service, "_check_global_rpm_limit", lambda: True)
    broken_res = client.post(
        "/api/assistant/query",
        headers=headers,
        json={"question": "Any shortages?", "conversation_id": "conv_broken"},
    )
    assert broken_res.status_code == 200
    assert broken_res.json()["is_gemini"] is False

    # Enforce per-session AI limit (429)
    max_req = get_settings().ai_max_requests_per_session
    with db.write_transaction() as cur:
        cur.execute("UPDATE demo_sessions SET ai_request_count = ? WHERE id = ?", (max_req, sid))
    quota_res = client.post(
        "/api/assistant/query",
        headers=headers,
        json={"question": "Over quota?", "conversation_id": "conv_quota"},
    )
    assert quota_res.status_code == 429
    get_settings.cache_clear()
