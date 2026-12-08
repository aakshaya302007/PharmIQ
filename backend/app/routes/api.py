"""PharmIQ REST API endpoints."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import PlainTextResponse

from app.config import get_settings
from app.database.connection import db
from app.forecasting.engine import compute_session_forecasts
from app.models.schemas import (
    ArchiveMedicineRequest,
    AssistantConversationRenameRequest,
    AssistantQueryRequest,
    BatchAddRequest,
    ConsumeStockRequest,
    MedicineCreateRequest,
    MedicineEditRequest,
    ProcurementSimulateRequest,
    ProposalGenerateRequest,
    RedistributionActionRequest,
    ScenarioApplyRequest,
    SessionCreateRequest,
    SessionResetRequest,
    StockAdjustRequest,
)
from app.services.ai_service import (
    answer_supply_chain_question,
    clear_conversation,
    delete_conversation,
    get_ai_proactive_insights,
    get_conversation_history,
    list_conversations,
    rename_conversation,
)
from app.services.analytics_service import (
    compute_analytics_report,
    compute_dashboard_overview,
    export_analytics_csv,
)
from app.services.expiry_service import compute_expiry_intelligence
from app.services.inventory_service import (
    add_inventory_batch,
    adjust_inventory_stock,
    archive_medicine_record,
    create_medicine_with_stock,
    edit_medicine_metadata,
    list_facilities,
    list_inventory,
    list_medicine_master,
    list_stock_movements,
    list_suppliers,
    record_medicine_consumption,
)
from app.services.procurement_service import (
    compute_procurement_plan,
    create_simulated_purchase_order,
)
from app.services.redistribution_service import (
    assess_batch_redistribution_eligibility,
    compute_projected_relief_summary,
    filter_redistribution_proposals,
    list_redistribution_proposals,
    sync_redistribution_proposals,
    transition_proposal,
)
from app.services.scenario_service import apply_scenario, reset_scenario
from app.services.session_service import (
    create_new_session,
    require_session,
    reset_existing_session,
)

router = APIRouter(prefix="/api", tags=["PharmIQ API"])


@router.get("/health")
def health_check() -> dict[str, Any]:
    settings = get_settings()
    db_status = db.health_check()
    return {
        "status": "ok" if db_status["ok"] else "degraded",
        "service": "pharmiq-api",
        "currency": "INR",
        "database": db_status,
        "gemini_configured": settings.is_gemini_configured,
        "gemini_model": (
            settings.gemini_model if settings.is_gemini_configured else "deterministic-fallback"
        ),
        "simulated_environment": True,
    }


@router.post("/sessions")
def create_session(payload: SessionCreateRequest | None = None) -> dict[str, Any]:
    mode = payload.dataset_mode if payload else "standard"
    return create_new_session(dataset_mode=mode)


@router.get("/sessions/current")
def current_session(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
    return {
        "session_id": session["id"],
        "dataset_mode": session["dataset_mode"],
        "created_at": session["created_at"],
        "expires_at": session["expires_at"],
        "ai_request_count": session["ai_request_count"],
        "active_scenario": session.get("active_scenario") or {},
        "simulated_environment": True,
    }


@router.post("/sessions/reset")
def reset_session(
    payload: SessionResetRequest | None = None,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    mode = payload.dataset_mode if payload else None
    return reset_existing_session(session["id"], dataset_mode=mode)


@router.get("/dashboard")
def get_dashboard(
    facility_id: str | None = Query(default=None),
    medicine_id: str | None = Query(default=None),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    fac_arg = None if not facility_id or facility_id == "all" else facility_id
    med_arg = None if not medicine_id or medicine_id == "all" else medicine_id
    return compute_dashboard_overview(session, facility_id=fac_arg, medicine_id=med_arg)


@router.get("/facilities")
def get_facilities(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
    return {"items": list_facilities(session)}


@router.get("/suppliers")
def get_suppliers(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
    return {"items": list_suppliers()}


@router.get("/medicines")
def get_medicines_master(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
    return {"items": list_medicine_master(session)}


@router.post("/medicines")
def create_medicine(
    payload: MedicineCreateRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    created = create_medicine_with_stock(session, payload.model_dump())
    return {"created": created, "simulated": True}


@router.patch("/medicines/{medicine_id}")
def update_medicine_metadata(
    medicine_id: str,
    payload: MedicineEditRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return edit_medicine_metadata(session, medicine_id, payload.model_dump())


@router.get("/inventory")
def get_inventory(
    facility_id: str | None = Query(default=None),
    medicine_id: str | None = Query(default=None),
    category: str | None = Query(default=None),
    status: str | None = Query(default=None),
    expiry_filter: str | None = Query(default=None),
    search: str | None = Query(default=None),
    sort_by: str = Query(default="medicine_name"),
    sort_dir: Literal["asc", "desc"] = Query(default="asc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    include_archived: bool = Query(default=False),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    fac_arg = None if not facility_id or facility_id == "all" else facility_id
    return list_inventory(
        session=session,
        facility_id=fac_arg,
        medicine_id=medicine_id,
        category=category,
        status_filter=status,
        expiry_filter=expiry_filter,
        search=search,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
        include_archived=include_archived,
    )


@router.post("/inventory/batches")
def add_batch(
    payload: BatchAddRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return add_inventory_batch(session, payload.model_dump())


@router.post("/inventory/adjust")
def adjust_stock(
    payload: StockAdjustRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return adjust_inventory_stock(session, payload.model_dump())


@router.post("/inventory/consume")
def consume_stock(
    payload: ConsumeStockRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return record_medicine_consumption(session, payload.model_dump())


@router.post("/inventory/archive")
def archive_inventory(
    payload: ArchiveMedicineRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return archive_medicine_record(session, payload.model_dump())


@router.get("/inventory/movements")
def get_stock_movements(
    facility_id: str | None = Query(default=None),
    medicine_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return {
        "items": list_stock_movements(
            session, facility_id=facility_id, medicine_id=medicine_id, limit=limit
        )
    }


@router.get("/stockouts")
def get_stockout_predictions(
    horizon: int = Query(default=14),
    facility_id: str | None = Query(default=None),
    medicine_id: str | None = Query(default=None),
    risk_level: str | None = Query(default=None),
    search: str | None = Query(default=None),
    sort_by: str = Query(default="risk"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=200),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    if horizon not in (7, 14, 30):
        raise HTTPException(status_code=422, detail="Horizon must be 7, 14, or 30 days.")
    fac_arg = None if not facility_id or facility_id == "all" else facility_id
    all_rows = compute_session_forecasts(session, horizon_days=horizon, facility_id=fac_arg)
    filtered = all_rows
    if medicine_id and medicine_id != "all":
        filtered = [r for r in filtered if r["medicine_id"] == medicine_id]
    if risk_level and risk_level != "all":
        filtered = [r for r in filtered if r["risk_level"].lower() == risk_level.lower()]
    if search:
        q = search.strip().lower()
        filtered = [
            r
            for r in filtered
            if q
            in f"{r['medicine_name']} {r['medicine_code']} {r['facility_name']} {r['formulation']} {r['strength']}".lower()
        ]

    if sort_by == "shortage":
        filtered = sorted(filtered, key=lambda r: -r["projected_shortage_qty"])
    elif sort_by == "demand":
        filtered = sorted(filtered, key=lambda r: -r["predicted_daily_demand"])
    elif sort_by == "medicine":
        filtered = sorted(filtered, key=lambda r: r["medicine_name"])

    total = len(filtered)
    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = max(1, min(page, total_pages))
    start = (safe_page - 1) * page_size
    paged_items = filtered[start : start + page_size]

    return {
        "horizon_days": horizon,
        "page": safe_page,
        "page_size": page_size,
        "total": total,
        "total_pages": total_pages,
        "summary": {
            "total_evaluated": len(all_rows),
            "critical_count": sum(1 for r in all_rows if r["risk_level"] == "Critical"),
            "high_count": sum(1 for r in all_rows if r["risk_level"] == "High"),
            "moderate_count": sum(1 for r in all_rows if r["risk_level"] == "Moderate"),
            "low_count": sum(1 for r in all_rows if r["risk_level"] == "Low"),
        },
        "items": paged_items,
    }


@router.get("/expiry")
def get_expiry_intelligence(
    window_days: int = Query(default=45, ge=7, le=180),
    facility_id: str | None = Query(default=None),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    fac_arg = None if not facility_id or facility_id == "all" else facility_id
    return compute_expiry_intelligence(session, window_days=window_days, facility_id=fac_arg)


@router.get("/redistribution")
def get_redistribution_proposals(
    status: str | None = Query(default=None),
    search: str | None = Query(default=None),
    donor_facility_id: str | None = Query(default=None),
    recipient_facility_id: str | None = Query(default=None),
    medicine_id: str | None = Query(default=None),
    batch_id: str | None = Query(default=None),
    priority: str | None = Query(default=None),
    reason_type: str | None = Query(default=None),
    expiry_window: int | None = Query(default=None, ge=1, le=365),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    all_items = list_redistribution_proposals(session, status_filter=None, auto_generate=True)
    status_filtered = (
        [i for i in all_items if i["status"] == status]
        if status and status != "all"
        else all_items
    )
    items = filter_redistribution_proposals(
        status_filtered,
        search=search,
        donor_facility_id=donor_facility_id,
        recipient_facility_id=recipient_facility_id,
        medicine_id=medicine_id,
        batch_id=batch_id,
        priority=priority,
        reason_type=reason_type,
        expiry_window=expiry_window,
    )

    forecasts = compute_session_forecasts(session, horizon_days=14)
    relief_summary = compute_projected_relief_summary(forecasts, all_items)

    has_med = bool(medicine_id and medicine_id != "all")
    has_don = bool(donor_facility_id and donor_facility_id != "all")
    batch_assessment = (
        assess_batch_redistribution_eligibility(
            session,
            batch_id=batch_id or None,
            medicine_id=medicine_id if has_med else None,
            donor_facility_id=donor_facility_id if has_don else None,
        )
        if (batch_id or (has_med and has_don))
        else None
    )

    return {
        "items": items,
        "total_unfiltered": len(all_items),
        "batch_assessment": batch_assessment,
        "summary": {
            "proposed": sum(1 for i in all_items if i["status"] == "proposed"),
            "approved_reserved": sum(1 for i in all_items if i["status"] == "approved_reserved"),
            "in_transit": sum(1 for i in all_items if i["status"] == "in_transit"),
            "completed": sum(1 for i in all_items if i["status"] == "completed"),
            "rejected": sum(1 for i in all_items if i["status"] in {"rejected", "cancelled"}),
            "projected_relief_units": relief_summary["projected_shortage_reduction_units"],
            "projected_relief_value_inr": relief_summary["projected_relief_value_inr"],
            "relief_by_unit": relief_summary["relief_by_unit"],
        },
    }


@router.post("/redistribution/sync")
def regenerate_redistribution_proposals(
    payload: ProposalGenerateRequest | None = None,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    horizon = payload.horizon_days if payload else 14
    items = sync_redistribution_proposals(session, horizon_days=horizon)
    return {"items": items}


@router.post("/redistribution/{proposal_id}/{action}")
def act_on_redistribution_proposal(
    proposal_id: str,
    action: Literal["approve", "dispatch", "complete", "reject", "cancel"],
    payload: RedistributionActionRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    updated = transition_proposal(
        session=session,
        proposal_id=proposal_id,
        action=action,
        confirm=payload.confirm,
        controlled_compliance_ack=payload.controlled_compliance_ack,
        notes=payload.notes,
    )
    return {"proposal": updated, "simulated": True}


@router.get("/procurement")
def get_procurement_plan(
    facility_id: str | None = Query(default=None),
    medicine_id: str | None = Query(default=None),
    urgency: str | None = Query(default=None),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    fac_arg = None if not facility_id or facility_id == "all" else facility_id
    plan = compute_procurement_plan(session, facility_id=fac_arg, urgency_filter=urgency)
    if medicine_id and medicine_id != "all":
        recs = [r for r in plan["recommendations"] if r["medicine_id"] == medicine_id]
        plan["recommendations"] = recs
    return plan


@router.post("/procurement/simulate")
def simulate_procurement_order(
    payload: ProcurementSimulateRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    po = create_simulated_purchase_order(
        session=session,
        facility_id=payload.facility_id,
        medicine_id=payload.medicine_id,
        quantity=payload.quantity,
        confirm=payload.confirm,
    )
    return {"purchase_order": po, "simulated": True}


@router.get("/assistant/insights")
def get_assistant_insights(
    facility_id: str | None = Query(default=None),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return get_ai_proactive_insights(session=session, facility_id=facility_id)


@router.get("/assistant/conversations")
def get_assistant_conversations(
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return {"conversations": list_conversations(session["id"])}


@router.patch("/assistant/conversations/{conversation_id}")
def rename_assistant_conversation(
    conversation_id: str,
    payload: AssistantConversationRenameRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return rename_conversation(session["id"], conversation_id, payload.title)


@router.delete("/assistant/conversations/{conversation_id}")
def delete_assistant_conversation(
    conversation_id: str,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    delete_conversation(session["id"], conversation_id)
    return {"deleted": True, "conversation_id": conversation_id}


@router.get("/assistant/history")
def get_assistant_history(
    conversation_id: str = Query(default="default", max_length=64),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return {
        "conversation_id": conversation_id,
        "messages": get_conversation_history(session["id"], conversation_id),
    }


@router.post("/assistant/new")
def reset_assistant_conversation(
    conversation_id: str = Query(default="default", max_length=64),
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    clear_conversation(session["id"], conversation_id)
    return {"cleared": True, "conversation_id": conversation_id}


@router.post("/assistant/query")
def query_ai_assistant(
    payload: AssistantQueryRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return answer_supply_chain_question(
        session=session,
        question=payload.question,
        facility_id=payload.facility_id,
        medicine_id=payload.medicine_id,
        conversation_id=payload.conversation_id,
        language=payload.language,
        regenerate=payload.regenerate,
    )


@router.get("/analytics")
def get_analytics(session: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
    return compute_analytics_report(session)


@router.get("/analytics/export")
def download_analytics_csv(session: dict[str, Any] = Depends(require_session)) -> Response:
    csv_text = export_analytics_csv(session)
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="pharmiq_supply_report_inr.csv"'},
    )


@router.post("/scenarios/apply")
def run_scenario_simulation(
    payload: ScenarioApplyRequest,
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return apply_scenario(session, payload.model_dump())


@router.post("/scenarios/reset")
def clear_scenario_simulation(
    session: dict[str, Any] = Depends(require_session),
) -> dict[str, Any]:
    return reset_scenario(session)
