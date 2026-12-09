/**
 * Shared styling constants, form validators, and display formatters for Medicine Inventory.
 */

export const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export const MODAL_INPUT_CLS =
  'mt-1 h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]';

export const MODAL_LABEL_CLS = 'block text-xs font-medium text-[#475569]';

const CONTINUOUS_UNITS = new Set([
  'ml',
  'l',
  'liter',
  'liters',
  'litre',
  'litres',
  'g',
  'kg',
  'mg',
]);

/**
 * Returns true when a medicine dosage unit represents indivisible discrete packages.
 */
export function isIndivisibleUnit(unit) {
  if (!unit) return true;
  return !CONTINUOUS_UNITS.has(unit.trim().toLowerCase());
}

/**
 * Computes an ISO YYYY-MM-DD expiry date offset from today.
 */
export function defaultExpiry(days = 180) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Validates the Add Medicine form values and returns an error string or null.
 */
export function validateNewMedicineForm(form) {
  const qty = Number(form.initial_quantity);
  const cost = Number(form.unit_cost);
  const safety = Number(form.safety_stock);
  if (!(qty > 0)) return 'Initial quantity must be greater than 0.';
  if (isIndivisibleUnit(form.unit) && !Number.isInteger(qty)) {
    return `Initial quantity for indivisible packages (${form.unit}) must be a whole number.`;
  }
  if (cost < 0 || safety < 0) return 'Cost and safety stock cannot be negative.';
  if (form.expiry_date < new Date().toISOString().slice(0, 10)) {
    return 'Expiry date cannot be in the past.';
  }
  return null;
}

/**
 * Builds the API payload for creating a new medicine formulation and initial facility batch.
 */
export function buildCreateMedicinePayload(form) {
  return {
    name: form.name.trim(),
    generic_name: form.generic_name.trim(),
    category: form.category.trim(),
    strength: form.strength.trim(),
    formulation: form.formulation.trim(),
    unit: form.unit.trim(),
    facility_id: form.facility_id,
    batch_number: form.batch_number.trim(),
    initial_quantity: Number(form.initial_quantity),
    expiry_date: form.expiry_date,
    unit_cost: Number(form.unit_cost),
    safety_stock: Number(form.safety_stock),
    supplier_id: form.supplier_id,
    storage_requirement: form.cold_chain_required ? 'cold_chain' : form.storage_requirement,
    cold_chain_required: form.cold_chain_required,
    initial_daily_demand:
      form.initial_daily_demand !== '' ? Number(form.initial_daily_demand) : null,
  };
}

/**
 * Formats estimated days remaining or fallback data-quality label for an inventory row.
 */
export function formatDaysLeft(row) {
  if (row.days_until_stockout !== null) return `${row.days_until_stockout}d`;
  return row.data_quality === 'insufficient' ? 'Insuff. data' : 'No demand';
}

/**
 * Maps an expiry status label to its semantic color class.
 */
export function getExpiryClassName(expiryStatus) {
  if (expiryStatus === 'Near Expiry') return 'text-[#B45309]';
  if (expiryStatus === 'Expired Present') return 'text-[#DC2626]';
  return 'text-[#475569]';
}

/**
 * Parses URL query parameters into initial inventory filter values.
 */
export function getInitialInventoryFilters(searchParams, selectedFacility) {
  const urlFac = searchParams.get('facilityId');
  return {
    facilityFilter: urlFac || selectedFacility,
    category: 'all',
    statusFilter: 'all',
    expiryFilter: 'all',
    search: searchParams.get('search') || '',
    sortBy: 'medicine_name',
    sortDir: 'asc',
  };
}
