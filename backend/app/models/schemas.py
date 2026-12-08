"""Pydantic request and response schemas for PharmIQ APIs."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class SessionCreateRequest(BaseModel):
    dataset_mode: Literal["standard", "official_example"] = "standard"


class SessionResponse(BaseModel):
    session_id: str
    session_token: str
    dataset_mode: Literal["standard", "official_example"]
    created_at: str
    expires_at: str
    simulated_environment: bool = True


class SessionResetRequest(BaseModel):
    dataset_mode: Literal["standard", "official_example"] | None = None


class RedistributionActionRequest(BaseModel):
    confirm: bool = Field(
        default=False,
        description="Explicit human confirmation required for simulated transfer actions.",
    )
    controlled_compliance_ack: bool = Field(
        default=False,
        description="Mandatory dual-pharmacist custody acknowledgement required for controlled medicines.",
    )
    notes: str = Field(default="", max_length=300)


class ProposalGenerateRequest(BaseModel):
    horizon_days: Literal[7, 14, 30] = 14


class ProcurementSimulateRequest(BaseModel):
    facility_id: str = Field(min_length=2, max_length=64)
    medicine_id: str = Field(min_length=2, max_length=64)
    quantity: float = Field(gt=0, le=1000000)
    confirm: bool = Field(default=False)


class AssistantQueryRequest(BaseModel):
    question: str = Field(min_length=1, max_length=800)
    facility_id: str | None = Field(default=None, max_length=64)
    medicine_id: str | None = Field(default=None, max_length=64)
    conversation_id: str | None = Field(default=None, max_length=64)
    language: Literal["auto", "en", "hi", "ta"] = "auto"
    regenerate: bool = False


class AssistantConversationRenameRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class ScenarioApplyRequest(BaseModel):
    scenario_type: Literal[
        "demand_increase",
        "supplier_delay",
        "emergency_surge",
        "reduced_inventory",
        "near_expiry_surplus",
        "transport_disruption",
        "official_example",
    ]
    facility_id: str | None = Field(default=None, max_length=64)
    medicine_id: str | None = Field(default=None, max_length=64)
    demand_multiplier: float = Field(default=1.0, ge=0.5, le=5.0)
    supplier_delay_days: int = Field(default=0, ge=0, le=30)
    inventory_reduction_pct: float = Field(default=0.0, ge=0.0, le=90.0)
    blocked_lane_facility_id: str | None = Field(default=None, max_length=64)
    near_expiry_days_override: int | None = Field(default=None, ge=5, le=60)
    horizon_days: Literal[7, 14, 30] = 14


class MedicineCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    generic_name: str = Field(default="", max_length=120)
    category: str = Field(min_length=2, max_length=80)
    formulation: str = Field(min_length=2, max_length=80)
    strength: str = Field(min_length=1, max_length=40)
    unit: str = Field(min_length=1, max_length=32)
    facility_id: str = Field(min_length=2, max_length=64)
    batch_number: str = Field(min_length=2, max_length=64)
    initial_quantity: float = Field(gt=0, le=1000000)
    expiry_date: str = Field(min_length=10, max_length=10)
    unit_cost: float = Field(ge=0, le=1000000)
    safety_stock: float = Field(ge=0, le=1000000)
    supplier_id: str = Field(default="SUP-01", min_length=2, max_length=64)
    storage_requirement: Literal["ambient", "cold_chain", "controlled"] = "ambient"
    cold_chain_required: bool = False
    initial_daily_demand: float | None = Field(default=None, ge=0, le=50000)
    criticality_tier: Literal["vital", "essential", "standard"] = "essential"


class BatchAddRequest(BaseModel):
    facility_id: str = Field(min_length=2, max_length=64)
    medicine_id: str = Field(min_length=2, max_length=64)
    batch_number: str = Field(min_length=2, max_length=64)
    quantity: float = Field(gt=0, le=1000000)
    expiry_date: str = Field(min_length=10, max_length=10)
    unit_cost: float | None = Field(default=None, ge=0, le=1000000)
    safety_stock: float | None = Field(default=None, ge=0, le=1000000)
    supplier_id: str | None = Field(default=None, max_length=64)
    initial_daily_demand: float | None = Field(default=None, ge=0, le=50000)


class StockAdjustRequest(BaseModel):
    facility_id: str = Field(min_length=2, max_length=64)
    medicine_id: str = Field(min_length=2, max_length=64)
    quantity_delta: float = Field(ge=-1000000, le=1000000)

    @field_validator("quantity_delta")
    @classmethod
    def _non_zero_delta(cls, value: float) -> float:
        if value == 0:
            raise ValueError("quantity_delta must not be zero")
        return value
    reason: str = Field(min_length=3, max_length=240)
    batch_id: str | None = Field(default=None, max_length=64)
    confirm: bool = Field(default=False)


class ConsumeStockRequest(BaseModel):
    facility_id: str = Field(min_length=2, max_length=64)
    medicine_id: str = Field(min_length=2, max_length=64)
    quantity: float = Field(gt=0, le=1000000)
    consumption_date: str | None = Field(default=None, max_length=10)
    notes: str = Field(default="Daily clinical dispensing", max_length=240)
    confirm: bool = Field(default=False)


class MedicineEditRequest(BaseModel):
    facility_id: str = Field(min_length=2, max_length=64)
    category: str | None = Field(default=None, min_length=2, max_length=80)
    unit_cost: float | None = Field(default=None, ge=0, le=1000000)
    safety_stock: float | None = Field(default=None, ge=0, le=1000000)
    storage_requirement: Literal["ambient", "cold_chain", "controlled"] | None = None
    initial_daily_demand: float | None = Field(default=None, ge=0, le=50000)
    confirm: bool = Field(default=False)


class ArchiveMedicineRequest(BaseModel):
    facility_id: str = Field(min_length=2, max_length=64)
    medicine_id: str = Field(min_length=2, max_length=64)
    archived: bool = True
    reason: str = Field(default="Marked inactive by pharmacy operations", max_length=240)
    confirm: bool = Field(default=False)


class ApiErrorResponse(BaseModel):
    detail: str
    code: str = "error"
    extra: dict[str, Any] | None = None
