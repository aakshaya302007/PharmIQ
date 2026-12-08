"""Reproducible simulated healthcare supply-chain dataset generator for PharmIQ.

Generates:
1. Standard realistic 5-facility, 34-medicine simulated supply network with
   120 days of historical consumption, multi-batch expiry profiles, supplier lead
   times, cold-chain constraints, and confirmed/delayed purchase orders.
2. Official problem-statement validation scenario (Facility A / B / C with
   Medicine X / Y / Z) for automated end-to-end validation.

All datasets are clearly synthetic and generated reproducibly without committing
large generated data files.
"""

from __future__ import annotations

import math
import random
from datetime import UTC, date, datetime, timedelta
from typing import Any

# Fixed reference seed for deterministic reproducibility
SEED = 20261207


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def get_suppliers() -> list[dict[str, Any]]:
    return [
        {
            "id": "SUP-01",
            "name": "Apex Pharma Distributors",
            "region": "Central Logistics Hub",
            "base_lead_time_days": 4,
            "reliability_score": 0.95,
            "cold_chain_certified": 1,
        },
        {
            "id": "SUP-02",
            "name": "MedLine Cold-Chain Logistics",
            "region": "North Bio Corridor",
            "base_lead_time_days": 5,
            "reliability_score": 0.92,
            "cold_chain_certified": 1,
        },
        {
            "id": "SUP-03",
            "name": "VitalCare Generic Supply",
            "region": "Eastern Industrial Park",
            "base_lead_time_days": 7,
            "reliability_score": 0.84,
            "cold_chain_certified": 0,
        },
        {
            "id": "SUP-04",
            "name": "Horizon Essential Medicines",
            "region": "South Port Depot",
            "base_lead_time_days": 6,
            "reliability_score": 0.89,
            "cold_chain_certified": 1,
        },
    ]


def get_standard_facilities() -> list[dict[str, Any]]:
    return [
        {
            "id": "FAC-01",
            "dataset_mode": "standard",
            "code": "MGH",
            "name": "Metro General Hospital",
            "facility_type": "Regional Tertiary Hospital",
            "region": "North District",
            "latitude": 37.789,
            "longitude": -122.401,
            "cold_chain_capable": 1,
            "storage_capacity_units": 120000,
        },
        {
            "id": "FAC-02",
            "dataset_mode": "standard",
            "code": "LCMC",
            "name": "Lakeside Community Medical Center",
            "facility_type": "District General Hospital",
            "region": "East Valley",
            "latitude": 37.804,
            "longitude": -122.271,
            "cold_chain_capable": 1,
            "storage_capacity_units": 85000,
        },
        {
            "id": "FAC-03",
            "dataset_mode": "standard",
            "code": "HRC",
            "name": "Highland Rural Clinic",
            "facility_type": "Primary & Maternal Clinic",
            "region": "Highland Zone",
            "latitude": 37.942,
            "longitude": -122.058,
            "cold_chain_capable": 1,
            "storage_capacity_units": 40000,
        },
        {
            "id": "FAC-04",
            "dataset_mode": "standard",
            "code": "HRTC",
            "name": "Harborview Regional Trauma Center",
            "facility_type": "Specialty & Trauma Hospital",
            "region": "South Port",
            "latitude": 37.654,
            "longitude": -122.408,
            "cold_chain_capable": 1,
            "storage_capacity_units": 95000,
        },
        {
            "id": "FAC-05",
            "dataset_mode": "standard",
            "code": "CPH",
            "name": "Crestwood Pediatric & Primary Hub",
            "facility_type": "Specialty & Primary Care",
            "region": "West Corridor",
            "latitude": 37.752,
            "longitude": -122.482,
            "cold_chain_capable": 1,
            "storage_capacity_units": 65000,
        },
    ]


def get_standard_medicines() -> list[dict[str, Any]]:
    # 34 essential formulations with realistic INR-denominated unit costs
    specs = [
        ("MED-01", "PARA-500", "Paracetamol", "Acetaminophen", "Analgesics", "Tablet", "500 mg", "tablets", "ambient", 2.50, 1, "vital"),
        ("MED-02", "INSU-100", "Insulin Human Regular", "Insulin Regular", "Endocrine", "Injection Vial", "100 IU/mL", "vials", "cold_chain", 420.00, 1, "vital"),
        ("MED-03", "OXYT-10", "Oxytocin", "Oxytocin", "Maternal Health", "Injection Ampoule", "10 IU/mL", "ampoules", "cold_chain", 65.00, 1, "vital"),
        ("MED-04", "ORS-20", "Oral Rehydration Salts", "ORS WHO Formula", "Hydration & Electrolytes", "Oral Powder Sachet", "20.5 g", "sachets", "ambient", 18.00, 1, "vital"),
        ("MED-05", "SALB-100", "Salbutamol", "Albuterol Sulfate", "Respiratory", "MDI Inhaler", "100 mcg/dose", "inhalers", "ambient", 145.00, 1, "vital"),
        ("MED-06", "AMOX-500", "Amoxicillin", "Amoxicillin Trihydrate", "Antibiotics", "Capsule", "500 mg", "capsules", "ambient", 6.50, 1, "essential"),
        ("MED-07", "METF-500", "Metformin", "Metformin Hydrochloride", "Endocrine", "Tablet", "500 mg", "tablets", "ambient", 3.20, 1, "essential"),
        ("MED-08", "FURO-40", "Furosemide", "Furosemide", "Cardiovascular", "Tablet", "40 mg", "tablets", "ambient", 4.00, 1, "essential"),
        ("MED-09", "CETI-10", "Cetirizine", "Cetirizine Hydrochloride", "Antihistamines", "Tablet", "10 mg", "tablets", "ambient", 2.80, 1, "standard"),
        ("MED-10", "LOSA-50", "Losartan", "Losartan Potassium", "Cardiovascular", "Tablet", "50 mg", "tablets", "ambient", 5.40, 1, "essential"),
        ("MED-11", "CEFT-1G", "Ceftriaxone", "Ceftriaxone Sodium", "Antibiotics", "Powder for Injection", "1 g", "vials", "ambient", 85.00, 1, "vital"),
        ("MED-12", "EPIN-1", "Epinephrine", "Adrenaline", "Emergency & Critical Care", "Injection Ampoule", "1 mg/mL", "ampoules", "ambient", 55.00, 1, "vital"),
        ("MED-13", "AZIT-500", "Azithromycin", "Azithromycin", "Antibiotics", "Tablet", "500 mg", "tablets", "ambient", 24.00, 1, "essential"),
        ("MED-14", "ENAL-10", "Enalapril", "Enalapril Maleate", "Cardiovascular", "Tablet", "10 mg", "tablets", "ambient", 4.50, 1, "essential"),
        ("MED-15", "ATOR-20", "Atorvastatin", "Atorvastatin Calcium", "Cardiovascular", "Tablet", "20 mg", "tablets", "ambient", 9.00, 1, "standard"),
        ("MED-16", "OMEP-20", "Omeprazole", "Omeprazole", "Gastrointestinal", "Capsule", "20 mg", "capsules", "ambient", 5.20, 1, "standard"),
        ("MED-17", "HEPA-5K", "Heparin Sodium", "Heparin", "Emergency & Critical Care", "Injection Vial", "5000 IU/mL", "vials", "cold_chain", 210.00, 1, "vital"),
        ("MED-18", "MAGS-500", "Magnesium Sulfate", "Magnesium Sulfate", "Maternal Health", "Injection Ampoule", "500 mg/mL", "ampoules", "ambient", 42.00, 1, "vital"),
        ("MED-19", "HYDR-100", "Hydrocortisone", "Hydrocortisone Sodium Succinate", "Emergency & Critical Care", "Powder for Injection", "100 mg", "vials", "ambient", 68.00, 1, "vital"),
        ("MED-20", "IBUP-400", "Ibuprofen", "Ibuprofen", "Analgesics", "Tablet", "400 mg", "tablets", "ambient", 3.00, 1, "standard"),
        ("MED-21", "CIPR-500", "Ciprofloxacin", "Ciprofloxacin HCl", "Antibiotics", "Tablet", "500 mg", "tablets", "ambient", 8.50, 1, "essential"),
        ("MED-22", "AMLO-5", "Amlodipine", "Amlodipine Besylate", "Cardiovascular", "Tablet", "5 mg", "tablets", "ambient", 3.80, 1, "essential"),
        ("MED-23", "DEXA-4", "Dexamethasone", "Dexamethasone Phosphate", "Emergency & Critical Care", "Injection Ampoule", "4 mg/mL", "ampoules", "ambient", 28.00, 1, "vital"),
        ("MED-24", "NSAL-500", "Normal Saline 0.9%", "Sodium Chloride 0.9%", "Hydration & Electrolytes", "IV Infusion Bag", "500 mL", "bags", "ambient", 46.00, 1, "vital"),
        ("MED-25", "RLAC-500", "Ringer's Lactate", "Compound Sodium Lactate", "Hydration & Electrolytes", "IV Infusion Bag", "500 mL", "bags", "ambient", 52.00, 1, "vital"),
        ("MED-26", "MORP-10", "Morphine Sulfate", "Morphine Sulfate", "Analgesics", "Injection Ampoule", "10 mg/mL", "ampoules", "controlled", 95.00, 1, "vital"),
        ("MED-27", "DIAZ-5", "Diazepam", "Diazepam", "Emergency & Critical Care", "Injection Ampoule", "5 mg/mL", "ampoules", "controlled", 36.00, 1, "vital"),
        ("MED-28", "TRAN-100", "Tranexamic Acid", "Tranexamic Acid", "Maternal Health", "Injection Ampoule", "100 mg/mL", "ampoules", "ambient", 78.00, 1, "vital"),
        ("MED-29", "ZINC-20", "Zinc Sulfate", "Zinc Sulfate Monohydrate", "Hydration & Electrolytes", "Dispersible Tablet", "20 mg", "tablets", "ambient", 2.20, 1, "essential"),
        ("MED-30", "BUDE-200", "Budesonide", "Budesonide", "Respiratory", "DPI Inhaler", "200 mcg/dose", "inhalers", "ambient", 285.00, 1, "essential"),
        ("MED-31", "INSG-100", "Insulin Glargine", "Insulin Glargine", "Endocrine", "Prefilled Pen", "100 IU/mL", "pens", "cold_chain", 680.00, 1, "essential"),
        ("MED-32", "ONDA-4", "Ondansetron", "Ondansetron HCl", "Gastrointestinal", "Tablet", "4 mg", "tablets", "ambient", 11.00, 1, "standard"),
        ("MED-33", "CLOP-75", "Clopidogrel", "Clopidogrel Bisulfate", "Cardiovascular", "Tablet", "75 mg", "tablets", "ambient", 12.50, 1, "essential"),
        ("MED-34", "ALBU-20", "Human Albumin 20%", "Albumin Human", "Emergency & Critical Care", "IV Infusion Bottle", "100 mL", "bottles", "cold_chain", 3450.00, 1, "vital"),
    ]
    return [
        {
            "id": s[0],
            "dataset_mode": "standard",
            "code": s[1],
            "name": s[2],
            "generic_name": s[3],
            "category": s[4],
            "formulation": s[5],
            "strength": s[6],
            "unit": s[7],
            "storage_requirement": s[8],
            "unit_cost": s[9],
            "is_essential": s[10],
            "criticality_tier": s[11],
        }
        for s in specs
    ]


def get_standard_transportation(facilities: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # Pairwise distance/transit matrix
    coords = {f["id"]: (f["latitude"], f["longitude"]) for f in facilities}
    rows: list[dict[str, Any]] = []
    for src in facilities:
        for dst in facilities:
            if src["id"] == dst["id"]:
                continue
            lat1, lon1 = coords[src["id"]]
            lat2, lon2 = coords[dst["id"]]
            # Approximate Haversine-scaled km
            dlat = (lat2 - lat1) * 111.0
            dlon = (lon2 - lon1) * 88.0
            km = round(max(14.0, math.sqrt(dlat * dlat + dlon * dlon) * 1.25), 1)
            transit_hours = round(max(0.8, km / 38.0 + 0.4), 1)
            cost = round(950.0 + km * 28.0, 2)
            # Deliberate realistic constraint: Crestwood (FAC-05) -> Highland (FAC-03) courier route lacks cold-chain van
            cold_chain_ok = 0 if (src["id"] == "FAC-05" and dst["id"] == "FAC-03") else 1
            rows.append(
                {
                    "id": f"LANE-{src['id']}-{dst['id']}",
                    "dataset_mode": "standard",
                    "from_facility_id": src["id"],
                    "to_facility_id": dst["id"],
                    "distance_km": km,
                    "transit_hours": transit_hours,
                    "cost_per_shipment": cost,
                    "cold_chain_supported": cold_chain_ok,
                    "max_units_per_transfer": 4000,
                }
            )
    return rows


def _facility_scale(facility_id: str) -> float:
    return {
        "FAC-01": 1.45,
        "FAC-02": 1.00,
        "FAC-03": 0.55,
        "FAC-04": 1.25,
        "FAC-05": 0.85,
    }[facility_id]


def _base_daily_demand(med_id: str, fac_id: str) -> float:
    # Realistic baseline units/day by medicine type
    base_map = {
        "MED-01": 160.0,  # Paracetamol tablets
        "MED-02": 14.0,   # Insulin vials
        "MED-03": 18.0,   # Oxytocin ampoules
        "MED-04": 75.0,   # ORS sachets
        "MED-05": 12.0,   # Salbutamol inhalers
        "MED-06": 95.0,   # Amoxicillin capsules
        "MED-07": 110.0,  # Metformin tablets
        "MED-08": 65.0,   # Furosemide tablets
        "MED-09": 55.0,   # Cetirizine tablets
        "MED-10": 72.0,   # Losartan tablets
        "MED-11": 22.0,   # Ceftriaxone vials
        "MED-12": 11.0,   # Epinephrine ampoules
        "MED-13": 42.0,   # Azithromycin tablets
        "MED-14": 48.0,   # Enalapril tablets
        "MED-15": 58.0,   # Atorvastatin tablets
        "MED-16": 64.0,   # Omeprazole capsules
        "MED-17": 16.0,   # Heparin vials
        "MED-18": 10.0,   # Magnesium sulfate
        "MED-19": 15.0,   # Hydrocortisone
        "MED-20": 120.0,  # Ibuprofen
        "MED-21": 40.0,   # Ciprofloxacin
        "MED-22": 62.0,   # Amlodipine
        "MED-23": 19.0,   # Dexamethasone
        "MED-24": 54.0,   # Normal Saline
        "MED-25": 46.0,   # Ringer's Lactate
        "MED-26": 8.0,    # Morphine
        "MED-27": 6.0,    # Diazepam
        "MED-28": 12.0,   # Tranexamic acid
        "MED-29": 44.0,   # Zinc sulfate
        "MED-30": 9.0,    # Budesonide
        "MED-31": 11.0,   # Insulin Glargine
        "MED-32": 32.0,   # Ondansetron
        "MED-33": 36.0,   # Clopidogrel
        "MED-34": 4.0,    # Human Albumin
    }
    # Intentional zero-consumption and sparse-data edge cases
    if fac_id == "FAC-03" and med_id == "MED-34":
        return 0.0
    if fac_id == "FAC-05" and med_id == "MED-26":
        return 0.0
    return base_map[med_id] * _facility_scale(fac_id)


def generate_standard_history(
    facilities: list[dict[str, Any]],
    medicines: list[dict[str, Any]],
    today: date,
    days: int = 120,
) -> list[dict[str, Any]]:
    rng = random.Random(SEED)
    rows: list[dict[str, Any]] = []

    # Pairs experiencing recent upward demand trend
    surge_pairs = {
        ("FAC-01", "MED-03"),  # Metro General Oxytocin surge
        ("FAC-01", "MED-12"),  # Metro General Epinephrine surge
        ("FAC-03", "MED-04"),  # Highland ORS surge
        ("FAC-04", "MED-05"),  # Harborview Salbutamol surge
        ("FAC-04", "MED-24"),  # Harborview Saline surge
    }

    for fac in facilities:
        for med in medicines:
            base = _base_daily_demand(med["id"], fac["id"])
            is_surge = (fac["id"], med["id"]) in surge_pairs
            is_sparse = (fac["id"] == "FAC-05" and med["id"] == "MED-27")

            for offset in range(days, 0, -1):
                d = today - timedelta(days=offset)
                if base == 0.0:
                    qty = 0.0
                elif is_sparse:
                    # Only intermittent consumption every ~9 days
                    qty = float(rng.choice([2, 3, 4])) if (offset % 9 == 0) else 0.0
                else:
                    # Weekday pattern + smooth trend + controlled noise
                    dow_factor = 0.82 if d.weekday() >= 5 else 1.06
                    progress = (days - offset) / days
                    trend = (1.0 + 0.35 * max(0.0, progress - 0.55) / 0.45) if is_surge else (1.0 + 0.05 * progress)
                    noise = rng.uniform(0.84, 1.16)
                    qty = round(max(0.0, base * dow_factor * trend * noise), 1)
                    if med["unit"] in {"vials", "ampoules", "inhalers", "pens", "bags", "bottles"}:
                        qty = float(max(0, round(qty)))

                rows.append(
                    {
                        "id": f"HIST-std-{fac['id']}-{med['id']}-{d.isoformat()}",
                        "dataset_mode": "standard",
                        "facility_id": fac["id"],
                        "medicine_id": med["id"],
                        "consumption_date": d.isoformat(),
                        "quantity_consumed": qty,
                    }
                )
    return rows


def generate_standard_session_data(
    session_id: str,
    facilities: list[dict[str, Any]],
    medicines: list[dict[str, Any]],
    today: date,
) -> dict[str, list[dict[str, Any]]]:
    """Generate isolated session inventory, batches, and purchase orders."""
    rng = random.Random(f"{SEED}-session-template")
    now_iso = _utc_now_iso()

    # Deliberate stock-days overrides to demonstrate realistic shortages, surpluses, and near-expiry
    # Format: (fac_id, med_id): (days_of_stock_target, has_near_expiry_surplus, near_expiry_days)
    scenario_profiles: dict[tuple[str, str], tuple[float, bool, int]] = {
        # Critical & High Shortage facilities
        ("FAC-01", "MED-03"): (2.2, False, 180),   # Metro General: Oxytocin critical (~2 days)
        ("FAC-01", "MED-12"): (3.1, False, 160),   # Metro General: Epinephrine critical (~3 days)
        ("FAC-01", "MED-11"): (4.8, False, 140),   # Metro General: Ceftriaxone high risk
        ("FAC-03", "MED-02"): (2.5, False, 150),   # Highland: Insulin critical
        ("FAC-03", "MED-04"): (3.0, False, 200),   # Highland: ORS critical
        ("FAC-03", "MED-06"): (4.0, False, 170),   # Highland: Amoxicillin critical/high
        ("FAC-04", "MED-05"): (3.5, False, 190),   # Harborview: Salbutamol critical
        ("FAC-04", "MED-24"): (4.2, False, 160),   # Harborview: Normal Saline high
        ("FAC-05", "MED-08"): (5.2, False, 140),   # Crestwood: Furosemide high
        ("FAC-02", "MED-10"): (6.0, False, 150),   # Lakeside: Losartan high/moderate

        # Surplus + Near-Expiry Donor facilities
        ("FAC-02", "MED-03"): (46.0, True, 19),    # Lakeside: Oxytocin surplus + expiring in 19 days!
        ("FAC-02", "MED-06"): (42.0, True, 24),    # Lakeside: Amoxicillin surplus + expiring in 24 days
        ("FAC-02", "MED-02"): (44.0, True, 28),    # Lakeside: Insulin surplus + expiring in 28 days
        ("FAC-02", "MED-11"): (38.0, True, 26),    # Lakeside: Ceftriaxone surplus
        ("FAC-05", "MED-04"): (45.0, True, 22),    # Crestwood: ORS surplus + expiring in 22 days
        ("FAC-05", "MED-05"): (40.0, False, 210),  # Crestwood: Salbutamol surplus
        ("FAC-05", "MED-01"): (36.0, True, 21),    # Crestwood: Paracetamol surplus + expiring in 21 days
        ("FAC-04", "MED-08"): (42.0, True, 25),    # Harborview: Furosemide surplus + expiring in 25 days
        ("FAC-04", "MED-12"): (36.0, False, 180),  # Harborview: Epinephrine surplus
        ("FAC-01", "MED-10"): (35.0, True, 27),    # Metro General: Losartan surplus
        ("FAC-02", "MED-24"): (40.0, False, 240),  # Lakeside: Normal Saline surplus
    }

    batches: list[dict[str, Any]] = []
    inventories: list[dict[str, Any]] = []
    purchase_orders: list[dict[str, Any]] = []

    supplier_cycle = ["SUP-01", "SUP-02", "SUP-03", "SUP-04"]

    for fac in facilities:
        for idx, med in enumerate(medicines):
            base = _base_daily_demand(med["id"], fac["id"])
            eff_base = base if base > 0 else 2.0
            safety_days = 7.0 if med["criticality_tier"] == "vital" else 5.0
            safety_stock = round(eff_base * safety_days, 0)
            reorder_point = round(eff_base * (safety_days + 5.0), 0)
            max_stock = round(eff_base * 45.0, 0)

            primary_sup = (
                "SUP-02"
                if med["storage_requirement"] == "cold_chain"
                else supplier_cycle[(idx + int(fac["id"][-1])) % len(supplier_cycle)]
            )

            inventories.append(
                {
                    "id": f"INV-{session_id}-{fac['id']}-{med['id']}",
                    "session_id": session_id,
                    "facility_id": fac["id"],
                    "medicine_id": med["id"],
                    "safety_stock": safety_stock,
                    "reorder_point": reorder_point,
                    "max_stock_level": max_stock,
                    "primary_supplier_id": primary_sup,
                    "updated_at": now_iso,
                }
            )

            profile = scenario_profiles.get((fac["id"], med["id"]))
            if profile:
                target_days, has_near_exp, near_days = profile
            else:
                target_days = rng.uniform(16.0, 29.0)
                has_near_exp = rng.random() < 0.08
                near_days = rng.randint(18, 35)

            total_qty = max(4.0, round(eff_base * target_days, 0))

            if has_near_exp:
                near_qty = round(total_qty * 0.42, 0)
                fresh_qty = max(1.0, total_qty - near_qty)
                batches.append(
                    {
                        "id": f"BAT-{session_id}-{fac['id']}-{med['id']}-A",
                        "session_id": session_id,
                        "facility_id": fac["id"],
                        "medicine_id": med["id"],
                        "batch_number": f"{med['code']}-{fac['code']}-25A",
                        "quantity_on_hand": near_qty,
                        "quantity_reserved": 0.0,
                        "expiry_date": (today + timedelta(days=near_days)).isoformat(),
                        "received_date": (today - timedelta(days=150)).isoformat(),
                        "storage_condition": med["storage_requirement"],
                        "unit_cost": med["unit_cost"],
                    }
                )
                batches.append(
                    {
                        "id": f"BAT-{session_id}-{fac['id']}-{med['id']}-B",
                        "session_id": session_id,
                        "facility_id": fac["id"],
                        "medicine_id": med["id"],
                        "batch_number": f"{med['code']}-{fac['code']}-26B",
                        "quantity_on_hand": fresh_qty,
                        "quantity_reserved": 0.0,
                        "expiry_date": (today + timedelta(days=rng.randint(140, 260))).isoformat(),
                        "received_date": (today - timedelta(days=25)).isoformat(),
                        "storage_condition": med["storage_requirement"],
                        "unit_cost": med["unit_cost"],
                    }
                )
            else:
                batch_a = round(total_qty * 0.55, 0)
                batch_b = max(0.0, total_qty - batch_a)
                batches.append(
                    {
                        "id": f"BAT-{session_id}-{fac['id']}-{med['id']}-A",
                        "session_id": session_id,
                        "facility_id": fac["id"],
                        "medicine_id": med["id"],
                        "batch_number": f"{med['code']}-{fac['code']}-26A",
                        "quantity_on_hand": batch_a,
                        "quantity_reserved": 0.0,
                        "expiry_date": (today + timedelta(days=rng.randint(95, 190))).isoformat(),
                        "received_date": (today - timedelta(days=45)).isoformat(),
                        "storage_condition": med["storage_requirement"],
                        "unit_cost": med["unit_cost"],
                    }
                )
                if batch_b > 0:
                    batches.append(
                        {
                            "id": f"BAT-{session_id}-{fac['id']}-{med['id']}-B",
                            "session_id": session_id,
                            "facility_id": fac["id"],
                            "medicine_id": med["id"],
                            "batch_number": f"{med['code']}-{fac['code']}-26B",
                            "quantity_on_hand": batch_b,
                            "quantity_reserved": 0.0,
                            "expiry_date": (today + timedelta(days=rng.randint(210, 365))).isoformat(),
                            "received_date": (today - timedelta(days=12)).isoformat(),
                            "storage_condition": med["storage_requirement"],
                            "unit_cost": med["unit_cost"],
                        }
                    )

    # Add one already-expired quarantined batch (must never count toward usable stock or transfers!)
    batches.append(
        {
            "id": f"BAT-{session_id}-FAC-02-MED-09-EXP",
            "session_id": session_id,
            "facility_id": "FAC-02",
            "medicine_id": "MED-09",
            "batch_number": "CETI-LCMC-EXP01",
            "quantity_on_hand": 120.0,
            "quantity_reserved": 0.0,
            "expiry_date": (today - timedelta(days=5)).isoformat(),
            "received_date": (today - timedelta(days=360)).isoformat(),
            "storage_condition": "ambient",
            "unit_cost": 2.80,
        }
    )

    # Confirmed & delayed incoming purchase orders (INR costs)
    po_specs = [
        ("FAC-03", "MED-02", "SUP-02", 80.0, 420.00, -3, 11, 6, "delayed", "Cold-chain customs clearance delay (+6 days)"),
        ("FAC-04", "MED-24", "SUP-03", 500.0, 46.00, -2, 8, 4, "delayed", "Freight carrier backlog at South Port (+4 days)"),
        ("FAC-01", "MED-11", "SUP-01", 250.0, 85.00, -1, 4, 0, "confirmed", "Scheduled replenishment in transit"),
        ("FAC-05", "MED-08", "SUP-04", 450.0, 4.00, -2, 3, 0, "confirmed", "Confirmed routine replenishment"),
        ("FAC-02", "MED-10", "SUP-01", 600.0, 5.40, -1, 5, 0, "confirmed", "Confirmed replenishment order"),
    ]
    for i, (fid, mid, sid, qty, ucost, ord_off, eta_off, delay, status, note) in enumerate(po_specs, start=1):
        purchase_orders.append(
            {
                "id": f"PO-{session_id}-{i:03d}",
                "session_id": session_id,
                "facility_id": fid,
                "medicine_id": mid,
                "supplier_id": sid,
                "quantity": qty,
                "unit_cost": ucost,
                "total_cost": round(qty * ucost, 2),
                "order_date": (today + timedelta(days=ord_off)).isoformat(),
                "expected_delivery_date": (today + timedelta(days=eta_off)).isoformat(),
                "delay_days": delay,
                "status": status,
                "is_simulated": 1,
                "rationale": note,
            }
        )

    return {
        "inventories": inventories,
        "batches": batches,
        "purchase_orders": purchase_orders,
    }


# ---------------------------------------------------------------------------
# Official Problem Statement Validation Scenario (Section 15)
# ---------------------------------------------------------------------------

def get_official_example_facilities() -> list[dict[str, Any]]:
    return [
        {
            "id": "VAL-FAC-A",
            "dataset_mode": "official_example",
            "code": "FAC-A",
            "name": "Facility A",
            "facility_type": "Regional Hospital",
            "region": "Zone A",
            "latitude": 37.775,
            "longitude": -122.419,
            "cold_chain_capable": 1,
            "storage_capacity_units": 50000,
        },
        {
            "id": "VAL-FAC-B",
            "dataset_mode": "official_example",
            "code": "FAC-B",
            "name": "Facility B",
            "facility_type": "District Medical Center",
            "region": "Zone B",
            "latitude": 37.804,
            "longitude": -122.271,
            "cold_chain_capable": 1,
            "storage_capacity_units": 50000,
        },
        {
            "id": "VAL-FAC-C",
            "dataset_mode": "official_example",
            "code": "FAC-C",
            "name": "Facility C",
            "facility_type": "Central Clinic Hub",
            "region": "Zone C",
            "latitude": 37.687,
            "longitude": -122.470,
            "cold_chain_capable": 1,
            "storage_capacity_units": 50000,
        },
    ]


def get_official_example_medicines() -> list[dict[str, Any]]:
    return [
        {
            "id": "VAL-MED-X",
            "dataset_mode": "official_example",
            "code": "MED-X",
            "name": "Medicine X",
            "generic_name": "Essential Formulation X",
            "category": "Emergency & Critical Care",
            "formulation": "Tablet",
            "strength": "500 mg",
            "unit": "units",
            "storage_requirement": "ambient",
            "unit_cost": 45.00,
            "is_essential": 1,
            "criticality_tier": "vital",
        },
        {
            "id": "VAL-MED-Y",
            "dataset_mode": "official_example",
            "code": "MED-Y",
            "name": "Medicine Y",
            "generic_name": "Essential Formulation Y",
            "category": "Antibiotics",
            "formulation": "Capsule",
            "strength": "250 mg",
            "unit": "units",
            "storage_requirement": "ambient",
            "unit_cost": 38.00,
            "is_essential": 1,
            "criticality_tier": "essential",
        },
        {
            "id": "VAL-MED-Z",
            "dataset_mode": "official_example",
            "code": "MED-Z",
            "name": "Medicine Z",
            "generic_name": "Essential Formulation Z",
            "category": "Cardiovascular",
            "formulation": "Tablet",
            "strength": "50 mg",
            "unit": "units",
            "storage_requirement": "ambient",
            "unit_cost": 28.00,
            "is_essential": 1,
            "criticality_tier": "essential",
        },
    ]


def get_official_example_transportation(facilities: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for src in facilities:
        for dst in facilities:
            if src["id"] == dst["id"]:
                continue
            rows.append(
                {
                    "id": f"LANE-val-{src['id']}-{dst['id']}",
                    "dataset_mode": "official_example",
                    "from_facility_id": src["id"],
                    "to_facility_id": dst["id"],
                    "distance_km": 24.0,
                    "transit_hours": 1.2,
                    "cost_per_shipment": 1450.0,
                    "cold_chain_supported": 1,
                    "max_units_per_transfer": 5000,
                }
            )
    return rows


def generate_official_example_history(today: date, days: int = 120) -> list[dict[str, Any]]:
    """Historical demand calibrated so Facility A runs out of Medicine X in ~4 days (5 units / ~1.25/day)."""
    rng = random.Random(SEED + 99)
    # Daily demand rates
    demands = {
        ("VAL-FAC-A", "VAL-MED-X"): 1.25,  # 5 / 1.25 = 4.0 days!
        ("VAL-FAC-B", "VAL-MED-X"): 1.00,  # 100 units => 40 units expiring in 25d => 15 units unused!
        ("VAL-FAC-C", "VAL-MED-X"): 1.25,
        ("VAL-FAC-A", "VAL-MED-Y"): 1.20,
        ("VAL-FAC-B", "VAL-MED-Y"): 2.50,  # 10 / 2.5 = 4.0 days
        ("VAL-FAC-C", "VAL-MED-Y"): 1.20,
        ("VAL-FAC-A", "VAL-MED-Z"): 1.25,
        ("VAL-FAC-B", "VAL-MED-Z"): 1.25,
        ("VAL-FAC-C", "VAL-MED-Z"): 1.00,
    }
    rows: list[dict[str, Any]] = []
    for (fid, mid), rate in demands.items():
        for offset in range(days, 0, -1):
            d = today - timedelta(days=offset)
            qty = round(rate * rng.uniform(0.95, 1.05), 2)
            rows.append(
                {
                    "id": f"HIST-val-{fid}-{mid}-{d.isoformat()}",
                    "dataset_mode": "official_example",
                    "facility_id": fid,
                    "medicine_id": mid,
                    "consumption_date": d.isoformat(),
                    "quantity_consumed": qty,
                }
            )
    return rows


def generate_official_example_session_data(session_id: str, today: date) -> dict[str, list[dict[str, Any]]]:
    """Exact organizer matrix:
    Med X: A=5, B=100, C=20
    Med Y: A=80, B=10, C=15
    Med Z: A=20, B=15, C=120
    """
    now_iso = _utc_now_iso()
    inventories: list[dict[str, Any]] = []
    batches: list[dict[str, Any]] = []

    matrix = {
        "VAL-MED-X": {"VAL-FAC-A": 5.0, "VAL-FAC-B": 100.0, "VAL-FAC-C": 20.0},
        "VAL-MED-Y": {"VAL-FAC-A": 80.0, "VAL-FAC-B": 10.0, "VAL-FAC-C": 15.0},
        "VAL-MED-Z": {"VAL-FAC-A": 20.0, "VAL-FAC-B": 15.0, "VAL-FAC-C": 120.0},
    }

    for mid, fac_map in matrix.items():
        for fid, qty in fac_map.items():
            inventories.append(
                {
                    "id": f"INV-{session_id}-{fid}-{mid}",
                    "session_id": session_id,
                    "facility_id": fid,
                    "medicine_id": mid,
                    "safety_stock": 10.0,
                    "reorder_point": 18.0,
                    "max_stock_level": 150.0,
                    "primary_supplier_id": "SUP-01",
                    "updated_at": now_iso,
                }
            )

            if fid == "VAL-FAC-B" and mid == "VAL-MED-X":
                # 40 units expiring in 25 days (at 1/day consumption, ~15 units would expire!) + 60 fresh units
                batches.append(
                    {
                        "id": f"BAT-{session_id}-{fid}-{mid}-A",
                        "session_id": session_id,
                        "facility_id": fid,
                        "medicine_id": mid,
                        "batch_number": "MEDX-B-NEAR",
                        "quantity_on_hand": 40.0,
                        "quantity_reserved": 0.0,
                        "expiry_date": (today + timedelta(days=25)).isoformat(),
                        "received_date": (today - timedelta(days=120)).isoformat(),
                        "storage_condition": "ambient",
                        "unit_cost": 45.00,
                    }
                )
                batches.append(
                    {
                        "id": f"BAT-{session_id}-{fid}-{mid}-B",
                        "session_id": session_id,
                        "facility_id": fid,
                        "medicine_id": mid,
                        "batch_number": "MEDX-B-FRESH",
                        "quantity_on_hand": 60.0,
                        "quantity_reserved": 0.0,
                        "expiry_date": (today + timedelta(days=180)).isoformat(),
                        "received_date": (today - timedelta(days=15)).isoformat(),
                        "storage_condition": "ambient",
                        "unit_cost": 45.00,
                    }
                )
            else:
                unit_costs = {"VAL-MED-X": 45.00, "VAL-MED-Y": 38.00, "VAL-MED-Z": 28.00}
                batches.append(
                    {
                        "id": f"BAT-{session_id}-{fid}-{mid}-A",
                        "session_id": session_id,
                        "facility_id": fid,
                        "medicine_id": mid,
                        "batch_number": f"{mid[-1]}-{fid[-1]}-01",
                        "quantity_on_hand": qty,
                        "quantity_reserved": 0.0,
                        "expiry_date": (today + timedelta(days=140)).isoformat(),
                        "received_date": (today - timedelta(days=20)).isoformat(),
                        "storage_condition": "ambient",
                        "unit_cost": unit_costs.get(mid, 35.00),
                    }
                )

    return {
        "inventories": inventories,
        "batches": batches,
        "purchase_orders": [],
    }
