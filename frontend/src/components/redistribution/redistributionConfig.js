/**
 * Shared configuration and pure display helpers for the Smart Redistribution workflow.
 */

export const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export const ACTION_META = {
  approve: {
    title: 'Approve & Reserve Simulated Transfer',
    desc: 'Reserves the source FEFO batch at the donor facility so it cannot be double-allocated.',
    label: 'Approve & Reserve',
    variant: 'primary',
    feedback:
      'Transfer approved and donor batch reserved. Next step: click Simulate Dispatch to move this shipment into simulated transit.',
  },
  dispatch: {
    title: 'Simulate Transfer Dispatch',
    desc: 'Transitions the reserved shipment to In Transit in your simulated workspace.',
    label: 'Simulate Dispatch',
    variant: 'primary',
    feedback:
      'Shipment dispatched and now In Transit. Next step: click Confirm Delivery to complete the simulated transfer and update facility inventories.',
  },
  complete: {
    title: 'Confirm Simulated Delivery',
    desc: 'Debits the donor batch, credits recipient stock, recalculates stockout predictions, and logs prevented shortage and expiry savings.',
    label: 'Confirm Delivery',
    variant: 'primary',
    feedback:
      'Delivery confirmed! Donor and recipient stocks, stockout risk levels, and analytics impact have all been recalculated.',
  },
  reject: {
    title: 'Reject Redistribution Proposal',
    desc: 'Dismisses this transfer proposal in your current demo session without moving stock.',
    label: 'Reject Proposal',
    variant: 'danger',
    feedback: 'Proposal rejected in this demo session. Donor inventory remains untouched.',
  },
  cancel: {
    title: 'Cancel Reserved Transfer',
    desc: 'Releases the reserved batch quantity back to the donor facility usable inventory.',
    label: 'Release Reservation',
    variant: 'danger',
    feedback: 'Reservation cancelled and reserved units returned to donor usable inventory.',
  },
};

const NEXT_STEP_GUIDANCE = {
  proposed:
    'Approving reserves the specified donor FEFO batch without immediately changing physical counts, then unlocks Simulated Dispatch.',
  approved_reserved:
    'Donor stock is safely reserved against double-allocation. Simulate Dispatch to move this shipment into In Transit status.',
  in_transit:
    'Shipment is currently in simulated transit. Confirm Delivery to update both facilities, lower stockout risk, and record wastage savings.',
  completed:
    'Simulated transfer completed. Stock balances, forecast risks, and prevented wastage metrics reflect this delivery.',
};

const ROW_ACTION_CONFIG = {
  proposed: { label: 'Review Transfer', variant: 'primary' },
  approved_reserved: { label: 'Simulate Dispatch', variant: 'primary' },
  in_transit: { label: 'Confirm Delivery', variant: 'primary' },
  completed: { label: 'View Impact', variant: 'secondary' },
};

/**
 * Returns workflow guidance text explaining what happens after the current transfer state.
 */
export function getNextStepGuidance(status) {
  return (
    NEXT_STEP_GUIDANCE[status] ||
    'This proposal is inactive in your current session. Recalculate proposals to evaluate newly available transfers.'
  );
}

/**
 * Returns the primary button label and variant for a transfer proposal row.
 */
export function getRowActionConfig(status) {
  return ROW_ACTION_CONFIG[status] || { label: 'View Reason', variant: 'secondary' };
}

/**
 * Builds the status filter tabs with live proposal counts.
 */
export function buildStatusTabs(summary) {
  return [
    { id: 'all', label: 'All' },
    { id: 'proposed', label: `Proposed (${summary.proposed ?? 0})` },
    {
      id: 'approved_reserved',
      label: `Approved & Reserved (${summary.approved_reserved ?? 0})`,
    },
    { id: 'in_transit', label: `In Transit (${summary.in_transit ?? 0})` },
    { id: 'completed', label: `Completed (${summary.completed ?? 0})` },
    { id: 'rejected', label: `Rejected (${summary.rejected ?? 0})` },
  ];
}

export const DEFAULT_FILTERS = {
  statusFilter: 'all',
  search: '',
  donorFacilityId: 'all',
  recipientFacilityId: 'all',
  medicineFilter: 'all',
  batchFilter: '',
  priorityFilter: 'all',
  reasonType: 'all',
  expiryWindow: 'all',
};

/**
 * Extracts filter state from router query parameters, applying safe defaults.
 */
export function parseUrlFilters(searchParams) {
  return {
    ...DEFAULT_FILTERS,
    statusFilter: searchParams.get('status') || 'all',
    search: searchParams.get('search') || '',
    donorFacilityId: searchParams.get('donorFacilityId') || 'all',
    recipientFacilityId: searchParams.get('recipientFacilityId') || 'all',
    medicineFilter: searchParams.get('medicineId') || 'all',
    batchFilter: searchParams.get('batchId') || '',
    reasonType: searchParams.get('reasonType') || 'all',
  };
}

/**
 * Returns true when any search or dropdown filter differs from the default baseline.
 */
export function hasAnyActiveFilter(filters) {
  return (
    filters.statusFilter !== 'all' ||
    filters.search.trim() !== '' ||
    filters.donorFacilityId !== 'all' ||
    filters.recipientFacilityId !== 'all' ||
    filters.medicineFilter !== 'all' ||
    filters.batchFilter !== '' ||
    filters.priorityFilter !== 'all' ||
    filters.reasonType !== 'all' ||
    filters.expiryWindow !== 'all'
  );
}

/**
 * Converts UI filter state into backend query parameters.
 */
export function buildProposalQuery(filters) {
  return {
    status: filters.statusFilter,
    search: filters.search.trim(),
    donor_facility_id: filters.donorFacilityId,
    recipient_facility_id: filters.recipientFacilityId,
    medicine_id: filters.medicineFilter,
    batch_id: filters.batchFilter,
    priority: filters.priorityFilter,
    reason_type: filters.reasonType,
    expiry_window: filters.expiryWindow === 'all' ? undefined : Number(filters.expiryWindow),
  };
}

/**
 * Returns true when a pending redistribution action requires Schedule X attestation.
 */
export function requiresControlledAck(pendingAction) {
  if (!pendingAction?.proposal) return false;
  return (
    pendingAction.proposal.storage_requirement === 'controlled' &&
    ['approve', 'dispatch', 'complete'].includes(pendingAction.action)
  );
}

/**
 * Returns a context key when a deep-link targets a unique batch or donor-medicine pair.
 */
export function getDeepLinkContextKey(filters, urlProposalId) {
  if (urlProposalId) return '';
  const hasBatch = Boolean(filters.batchFilter);
  const hasDonorPair = filters.medicineFilter !== 'all' && filters.donorFacilityId !== 'all';
  if (!hasBatch && !hasDonorPair) return '';
  return `${filters.batchFilter}:${filters.medicineFilter}:${filters.donorFacilityId}`;
}
