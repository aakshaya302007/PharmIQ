"""Entity resolution helpers (facilities, medicines with typo tolerance, categories, storage) for AI tools."""

from __future__ import annotations

import difflib
from typing import Any

from app.services.inventory_service import list_facilities, list_medicine_master

_FACILITY_ALIASES: dict[str, str] = {
    "mgh": "metro general",
    "hrc": "highland rural",
    "hrtc": "harborview",
    "cph": "crestwood",
    "lcmc": "lakeside",
    "fac a": "facility a",
    "fac b": "facility b",
    "fac c": "facility c",
}

_MEDICINE_ALIASES: dict[str, str] = {
    "ors": "oral rehydration salts",
    "ns": "normal saline",
    "pcm": "paracetamol",
    "med x": "medicine x",
    "med y": "medicine y",
    "med z": "medicine z",
}

_NETWORK_SCOPE_PHRASES: tuple[str, ...] = (
    "all facilities",
    "across all facilities",
    "all hospitals",
    "across all hospitals",
    "across facilities",
    "across hospitals",
    "network-wide",
    "network wide",
    "entire network",
    "every facility",
    "every hospital",
)


def _resolve_facility(
    q_low: str,
    facilities: list[dict[str, Any]],
    facility_hint: str | None,
    explicit_network_scope: bool,
) -> dict[str, Any] | None:
    tokens = q_low.split()
    for fac in facilities:
        code_low = fac["code"].lower()
        if fac["name"].lower() in q_low or code_low in tokens or f"({code_low})" in q_low:
            return fac
    for alias, target in _FACILITY_ALIASES.items():
        if alias in q_low:
            matched = next((f for f in facilities if target in f["name"].lower()), None)
            if matched:
                return matched
    if not explicit_network_scope and facility_hint and facility_hint != "all":
        return next((f for f in facilities if f["id"] == facility_hint), None)
    return None


def _fuzzy_match_medicines(q_low: str, medicines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    words = [w.strip("?,.;:!()[]\"'") for w in q_low.split() if len(w.strip("?,.;:!()[]\"'")) >= 5]
    med_names_map = {m["name"].lower(): m for m in medicines}
    first_word_map: dict[str, list[dict[str, Any]]] = {}
    for m in medicines:
        first_word_map.setdefault(m["name"].lower().split()[0], []).append(m)

    for w in words:
        close_full = difflib.get_close_matches(w, list(med_names_map.keys()), n=2, cutoff=0.72)
        if close_full:
            return [med_names_map[close_full[0]]]
        close_fw = difflib.get_close_matches(w, list(first_word_map.keys()), n=2, cutoff=0.74)
        if close_fw:
            return list(first_word_map[close_fw[0]])
    return []


def _exact_or_alias_medicines(q_low: str, medicines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    matched = [
        med
        for med in medicines
        if (len(med["name"]) >= 4 and med["name"].lower() in q_low)
        or (len(med.get("generic_name") or "") >= 4 and (med.get("generic_name") or "").lower() in q_low)
        or med["code"].lower() in q_low
    ]
    if matched:
        return matched
    for alias, target in _MEDICINE_ALIASES.items():
        if f" {alias} " in q_low:
            found = next((m for m in medicines if target in m["name"].lower()), None)
            if found:
                return [found]
    return []


def _resolve_medicines(
    q_low: str, medicines: list[dict[str, Any]], medicine_hint: str | None
) -> list[dict[str, Any]]:
    matched: list[dict[str, Any]] = []
    if medicine_hint and medicine_hint != "all":
        hint_match = next((x for x in medicines if x["id"] == medicine_hint), None)
        if hint_match:
            matched.append(hint_match)

    if not matched:
        matched = _exact_or_alias_medicines(q_low, medicines) or _fuzzy_match_medicines(q_low, medicines)

    seen_ids: set[str] = set()
    uniq_meds: list[dict[str, Any]] = []
    for m in matched:
        if m["id"] not in seen_ids:
            seen_ids.add(m["id"])
            uniq_meds.append(m)
    return uniq_meds


def _resolve_category_and_storage(q_low: str, medicines: list[dict[str, Any]]) -> tuple[str | None, str | None]:
    categories = sorted({m["category"] for m in medicines})
    matched_category = next((c for c in categories if c.lower() in q_low), None)
    if not matched_category and "antibiotic" in q_low:
        matched_category = next((c for c in categories if "antibiotic" in c.lower()), None)

    storage: str | None = None
    if "cold chain" in q_low or "cold-chain" in q_low or "refrigerat" in q_low:
        storage = "cold_chain"
    elif "controlled" in q_low:
        storage = "controlled"
    return matched_category, storage


def resolve_entities(
    session: dict[str, Any],
    question: str,
    facility_hint: str | None = None,
    medicine_hint: str | None = None,
) -> dict[str, Any]:
    """Resolve facilities, medicines (with typo tolerance), categories, and storage mentions."""
    q_low = f" {question.lower().strip()} "
    medicines = list_medicine_master(session)
    facilities = list_facilities(session)

    explicit_network_scope = any(phrase in q_low for phrase in _NETWORK_SCOPE_PHRASES)
    matched_fac = _resolve_facility(q_low, facilities, facility_hint, explicit_network_scope)
    uniq_meds = _resolve_medicines(q_low, medicines, medicine_hint)
    matched_category, storage = _resolve_category_and_storage(q_low, medicines)

    return {
        "facility": matched_fac,
        "explicit_network_scope": explicit_network_scope and matched_fac is None,
        "medicines": uniq_meds,
        "category": matched_category,
        "storage_requirement": storage,
    }
