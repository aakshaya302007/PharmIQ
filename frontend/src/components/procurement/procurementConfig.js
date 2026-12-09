/**
 * Pure filtering and pipeline metric calculations for Procurement Planning and PO Tracking.
 */

export const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export function isDelayedPo(po) {
  return po.status === 'delayed' || Number(po.delay_days || 0) > 0;
}

/**
 * Computes incoming, confirmed, delayed counts and pipeline value from scoped purchase orders.
 */
export function computePoCounts(scopedPos) {
  const incoming = scopedPos.filter((po) => po.status !== 'cancelled' && po.status !== 'delivered');
  const delayed = incoming.filter(isDelayedPo);
  const confirmed = incoming.filter(
    (po) => po.status === 'confirmed' && !(Number(po.delay_days || 0) > 0)
  );
  const maxDelayDays = delayed.reduce(
    (maxD, po) => Math.max(maxD, Number(po.delay_days || 0)),
    0
  );
  const totalIncomingValue = incoming.reduce((sum, po) => sum + Number(po.total_cost || 0), 0);

  return {
    totalIncoming: incoming.length,
    confirmed: confirmed.length,
    delayed: delayed.length,
    maxDelayDays,
    totalIncomingValue,
  };
}

/**
 * Filters procurement recommendations by search term across medicine, facility, and supplier.
 */
export function filterRecommendations(recommendations, search) {
  if (!search.trim()) return recommendations;
  const q = search.toLowerCase();
  return recommendations.filter((r) =>
    `${r.medicine_name} ${r.facility_name} ${r.supplier_name}`.toLowerCase().includes(q)
  );
}

/**
 * Filters purchase orders by status chip and search text.
 */
export function filterPurchaseOrders(scopedPos, poStatusFilter, search) {
  const q = search.trim().toLowerCase();
  return scopedPos.filter((po) => {
    const delayed = isDelayedPo(po);
    if (poStatusFilter === 'delayed' && !delayed) return false;
    if (poStatusFilter === 'confirmed' && (po.status !== 'confirmed' || delayed)) return false;
    if (!q) return true;
    return `${po.medicine_name} ${po.facility_name} ${po.supplier_name} ${po.id}`
      .toLowerCase()
      .includes(q);
  });
}
