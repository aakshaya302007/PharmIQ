"""Formatting and package-quantity utilities for PharmIQ."""

from __future__ import annotations

import math

from fastapi import HTTPException

INDIVISIBLE_UNITS = {
    "tablet",
    "tablets",
    "capsule",
    "capsules",
    "vial",
    "vials",
    "ampoule",
    "ampoules",
    "sachet",
    "sachets",
    "inhaler",
    "inhalers",
    "pen",
    "pens",
    "bag",
    "bags",
    "bottle",
    "bottles",
    "syringe",
    "syringes",
    "suppository",
    "suppositories",
    "patch",
    "patches",
    "kit",
    "kits",
    "unit",
    "units",
}


def is_indivisible_unit(unit: str | None) -> bool:
    """Return True when unit represents physical discrete packages/dosage forms."""
    if not unit:
        return True
    norm = unit.strip().lower()
    if norm in INDIVISIBLE_UNITS:
        return True
    # Common singular/plural fallback without incorrectly blocking weight/volume (mL, L, g, kg, mg)
    return norm not in {"ml", "l", "liter", "liters", "litre", "litres", "g", "kg", "mg"}


def validate_package_quantity(
    quantity: float,
    unit: str | None,
    field_name: str = "Quantity",
) -> float:
    """Validate discrete integer counts for indivisible medicine packages without silent rounding up."""
    val = float(quantity)
    if is_indivisible_unit(unit):
        if abs(val - round(val)) > 1e-6:
            raise HTTPException(
                status_code=422,
                detail=f"{field_name} for indivisible packages ({unit or 'units'}) must be a whole number.",
            )
        return float(round(val))
    return round(val, 2)


def floor_package_quantity(quantity: float, unit: str | None) -> float:
    """Round down transferable/available quantities for indivisible units; never round up above stock."""
    val = max(0.0, float(quantity))
    if is_indivisible_unit(unit):
        return float(math.floor(val + 1e-9))
    return round(val, 2)


def format_inr(amount: float, decimals: int = 2) -> str:
    """Format a numeric amount in Indian Rupees using the Indian numbering system (1,25,000)."""
    neg = amount < 0
    val = abs(float(amount))
    if decimals == 0:
        integer_part = str(int(round(val)))
        frac_part = ""
    else:
        formatted = f"{val:.{decimals}f}"
        integer_part, frac_part = formatted.split(".")

    if len(integer_part) > 3:
        last_three = integer_part[-3:]
        rest = integer_part[:-3]
        groups: list[str] = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        grouped = ",".join(groups) + "," + last_three
    else:
        grouped = integer_part

    sign = "-" if neg else ""
    if frac_part and frac_part != "00":
        return f"{sign}₹{grouped}.{frac_part}"
    return f"{sign}₹{grouped}"
