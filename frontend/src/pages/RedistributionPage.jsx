import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { formatINR } from '../utils/format';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DetailModal } from '../components/ui/DetailModal';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const ACTION_META = {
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

function getNextStepGuidance(status) {
  switch (status) {
    case 'proposed':
      return 'Approving reserves the specified donor FEFO batch without immediately changing physical counts, then unlocks Simulated Dispatch.';
    case 'approved_reserved':
      return 'Donor stock is safely reserved against double-allocation. Simulate Dispatch to move this shipment into In Transit status.';
    case 'in_transit':
      return 'Shipment is currently in simulated transit. Confirm Delivery to update both facilities, lower stockout risk, and record wastage savings.';
    case 'completed':
      return 'Simulated transfer completed. Stock balances, forecast risks, and prevented wastage metrics reflect this delivery.';
    default:
      return 'This proposal is inactive in your current session. Recalculate proposals to evaluate newly available transfers.';
  }
}

function getRowActionConfig(status) {
  switch (status) {
    case 'proposed':
      return { label: 'Review Transfer', variant: 'primary' };
    case 'approved_reserved':
      return { label: 'Simulate Dispatch', variant: 'primary' };
    case 'in_transit':
      return { label: 'Confirm Delivery', variant: 'primary' };
    case 'completed':
      return { label: 'View Impact', variant: 'secondary' };
    default:
      return { label: 'View Reason', variant: 'secondary' };
  }
}

export function RedistributionPage() {
  const { facilities, refreshTick, loading: sessionLoading } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlProposalId = searchParams.get('proposalId');
  const urlMedId = searchParams.get('medicineId') || 'all';
  const urlBatchId = searchParams.get('batchId') || '';
  const urlDonorFac = searchParams.get('donorFacilityId') || 'all';
  const urlRecFac = searchParams.get('recipientFacilityId') || 'all';
  const urlStatus = searchParams.get('status') || 'all';
  const urlSearch = searchParams.get('search') || '';
  const urlReason = searchParams.get('reasonType') || 'all';

  const [statusFilter, setStatusFilter] = useState(urlStatus);
  const [search, setSearch] = useState(urlSearch);
  const [donorFacilityId, setDonorFacilityId] = useState(urlDonorFac);
  const [recipientFacilityId, setRecipientFacilityId] = useState(urlRecFac);
  const [medicineFilter, setMedicineFilter] = useState(urlMedId);
  const [batchFilter, setBatchFilter] = useState(urlBatchId);
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [reasonType, setReasonType] = useState(urlReason);
  const [expiryWindow, setExpiryWindow] = useState('all');
  const [medicinesCatalog, setMedicinesCatalog] = useState([]);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState(null);
  const [selectedId, setSelectedId] = useState(urlProposalId || null);
  const [checksOpen, setChecksOpen] = useState(false);
  const [transportOpen, setTransportOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [drawerFeedback, setDrawerFeedback] = useState('');

  const [pendingAction, setPendingAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const autoOpenedKeyRef = useRef('');
  const latestReqRef = useRef(0);

  // Sync incoming deep-link query params cleanly
  useEffect(() => {
    if (urlProposalId) {
      setSelectedId(urlProposalId);
      setChecksOpen(true);
    }
    setStatusFilter(urlStatus);
    setDonorFacilityId(urlDonorFac);
    setRecipientFacilityId(urlRecFac);
    setMedicineFilter(urlMedId);
    setBatchFilter(urlBatchId);
    setSearch(urlSearch);
    setReasonType(urlReason);
    setPage(1);
  }, [
    urlProposalId,
    urlStatus,
    urlDonorFac,
    urlRecFac,
    urlMedId,
    urlBatchId,
    urlSearch,
    urlReason,
  ]);

  useEffect(() => {
    if (!sessionLoading) {
      api
        .getMedicinesMaster()
        .then((res) => setMedicinesCatalog(res.items || []))
        .catch(() => {});
    }
  }, [sessionLoading]);

  const loadProposals = useCallback(async () => {
    const reqId = ++latestReqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await api.getRedistribution({
        status: statusFilter,
        search: search.trim(),
        donor_facility_id: donorFacilityId,
        recipient_facility_id: recipientFacilityId,
        medicine_id: medicineFilter,
        batch_id: batchFilter,
        priority: priorityFilter,
        reason_type: reasonType,
        expiry_window: expiryWindow === 'all' ? undefined : Number(expiryWindow),
      });
      if (reqId !== latestReqRef.current) return;
      setData(res);

      // Context-aware auto-open when navigated from Expiry / Medicine link and exactly 1 eligible proposal matches
      const contextKey = `${urlBatchId}:${urlMedId}:${urlDonorFac}`;
      if (
        !urlProposalId &&
        (urlBatchId || (urlMedId !== 'all' && urlDonorFac !== 'all')) &&
        autoOpenedKeyRef.current !== contextKey
      ) {
        autoOpenedKeyRef.current = contextKey;
        const matched = res.items || [];
        if (matched.length === 1) {
          setSelectedId(matched[0].id);
          setChecksOpen(true);
        }
      }
    } catch (err) {
      if (reqId === latestReqRef.current) {
        setError(err.message || 'Failed to load redistribution proposals');
      }
    } finally {
      if (reqId === latestReqRef.current) {
        setLoading(false);
      }
    }
  }, [
    statusFilter,
    search,
    donorFacilityId,
    recipientFacilityId,
    medicineFilter,
    batchFilter,
    priorityFilter,
    reasonType,
    expiryWindow,
    urlBatchId,
    urlMedId,
    urlDonorFac,
    urlProposalId,
  ]);

  useEffect(() => {
    if (!sessionLoading) {
      loadProposals();
    }
  }, [loadProposals, refreshTick, sessionLoading]);

  const items = useMemo(() => data?.items || [], [data]);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  const selected = useMemo(
    () => (selectedId ? items.find((i) => i.id === selectedId) || null : null),
    [items, selectedId]
  );

  const hasActiveFilters =
    statusFilter !== 'all' ||
    search.trim() !== '' ||
    donorFacilityId !== 'all' ||
    recipientFacilityId !== 'all' ||
    medicineFilter !== 'all' ||
    batchFilter !== '' ||
    priorityFilter !== 'all' ||
    reasonType !== 'all' ||
    expiryWindow !== 'all';

  const clearAllFilters = () => {
    setStatusFilter('all');
    setSearch('');
    setDonorFacilityId('all');
    setRecipientFacilityId('all');
    setMedicineFilter('all');
    setBatchFilter('');
    setPriorityFilter('all');
    setReasonType('all');
    setExpiryWindow('all');
    setSelectedId(null);
    setPage(1);
    autoOpenedKeyRef.current = '';
    setSearchParams({});
  };

  const openProposalDrawer = (proposal) => {
    setSelectedId(proposal.id);
    setChecksOpen(false);
    setTransportOpen(false);
    setDrawerFeedback('');
  };

  const handleRowButtonClick = (e, proposal) => {
    e.stopPropagation();
    openProposalDrawer(proposal);
    if (proposal.status === 'approved_reserved') {
      setPendingAction({ proposal, action: 'dispatch' });
    } else if (proposal.status === 'in_transit') {
      setPendingAction({ proposal, action: 'complete' });
    }
  };

  const handleSync = async () => {
    setLoading(true);
    setDrawerFeedback('');
    try {
      await api.syncRedistribution(14);
      setPage(1);
      await loadProposals();
    } catch (err) {
      setError(err.message || 'Failed to recalculate proposals');
      setLoading(false);
    }
  };

  const handleConfirmAction = async (controlledAck = false) => {
    if (!pendingAction) return;
    const executedAction = pendingAction.action;
    setBusy(true);
    setActionMsg('');
    try {
      const res = await api.actOnRedistribution(
        pendingAction.proposal.id,
        executedAction,
        true,
        '',
        null,
        Boolean(controlledAck)
      );
      setPendingAction(null);
      setActionMsg(
        `Simulated workflow updated: ${res.proposal?.status?.replace('_', ' ') || 'completed'}.`
      );
      setDrawerFeedback(ACTION_META[executedAction]?.feedback || '');
      await loadProposals();
    } catch (err) {
      setError(err.message || 'Action failed');
      setPendingAction(null);
    } finally {
      setBusy(false);
    }
  };

  const summary = data?.summary || {};
  const batchAssessment = data?.batch_assessment || null;
  const approvedActiveCount = (summary.approved_reserved || 0) + (summary.in_transit || 0);
  const startRow = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endRow = Math.min(safePage * pageSize, totalItems);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Smart Redistribution"
        subtitle="Constraint-validated shortage relief and expiry-rescue transfers with whole-package safety enforcement."
        actions={
          <Button variant="secondary" size="sm" onClick={handleSync} disabled={loading}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Recalculate Proposals
          </Button>
        }
      />

      {/* Compact Summary KPI Cards */}
      {data && (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className={`${CARD_CLS} p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Pending Approvals</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#B45309]">
              {summary.proposed ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">
              Ready for safety check &amp; approval
            </p>
          </div>
          <div className={`${CARD_CLS} p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Approved Transfers</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#2563EB]">
              {approvedActiveCount}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">
              {summary.approved_reserved ?? 0} reserved · {summary.in_transit ?? 0} in transit
            </p>
          </div>
          <div className={`${CARD_CLS} p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Completed Transfers</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#047857]">
              {summary.completed ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">Delivered in simulated network</p>
          </div>
          <div className={`${CARD_CLS} p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Projected Relief Value</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F766E]">
              {formatINR(summary.projected_relief_value_inr ?? 0)}
            </p>
            <UnitBreakdownBadges
              byUnit={summary.relief_by_unit}
              emptyText="0 shortage units"
              maxItems={3}
            />
            <HowCalculatedToggle
              description="Deduplicated value of active/proposed shortage relief by unit & INR."
              formula="SUM over active proposals without double-counting overlapping recipient SKUs"
            />
          </div>
        </div>
      )}

      {actionMsg && (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#047857]"
        >
          {actionMsg}
        </div>
      )}

      {/* Batch Eligibility Assessment Panel (Shown when deep-linked from Expiry Intelligence or when batch filtered) */}
      {batchAssessment && (
        <div
          className={`${CARD_CLS} border-l-4 ${
            batchAssessment.redistribution_eligible
              ? 'border-l-[#0F766E] bg-teal-50/30'
              : 'border-l-[#D97706] bg-amber-50/30'
          } p-4 text-xs`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-[#0F172A]">
                Batch Redistribution Assessment:{' '}
                {batchAssessment.found === false
                  ? batchAssessment.eligibility_status
                  : `${batchAssessment.medicine_name} (${batchAssessment.batch_number}) at ${batchAssessment.facility_name}`}
              </p>
              <p className="mt-0.5 font-medium text-[#0F766E]">
                Status: {batchAssessment.eligibility_status}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {batchAssessment.facility_id && (
                <Link
                  to={`/expiry?facilityId=${batchAssessment.facility_id}&batchId=${batchAssessment.batch_id}`}
                  className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-slate-50"
                >
                  Back to Expiry Batch
                </Link>
              )}
              <Button size="sm" variant="secondary" onClick={clearAllFilters}>
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                View All Proposals
              </Button>
            </div>
          </div>

          {batchAssessment.found !== false && (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-[#E2E8F0] bg-white px-2.5 py-1.5">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-[#475569]">
                    Batch On-Hand
                  </p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                    {Math.round(
                      batchAssessment.batch_on_hand_qty ?? batchAssessment.remaining_quantity ?? 0
                    )}{' '}
                    <span className="text-[11px] font-normal text-[#475569]">
                      {batchAssessment.unit}
                    </span>
                  </p>
                </div>
                <div className="rounded border border-[#E2E8F0] bg-white px-2.5 py-1.5">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-[#475569]">
                    Reserved (Approved)
                  </p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#2563EB]">
                    {Math.round(batchAssessment.batch_reserved_qty ?? 0)}{' '}
                    <span className="text-[11px] font-normal text-[#475569]">
                      {batchAssessment.unit}
                    </span>
                  </p>
                </div>
                <div className="rounded border border-[#E2E8F0] bg-white px-2.5 py-1.5">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-[#475569]">
                    Dispatched (In Transit)
                  </p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#7C3AED]">
                    {Math.round(batchAssessment.batch_in_transit_qty ?? 0)}{' '}
                    <span className="text-[11px] font-normal text-[#475569]">
                      {batchAssessment.unit}
                    </span>
                  </p>
                </div>
                <div className="rounded border border-[#E2E8F0] bg-white px-2.5 py-1.5">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-[#475569]">
                    Additional Transferable
                  </p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F766E]">
                    {Math.round(batchAssessment.eligible_redistribution_qty || 0)}{' '}
                    <span className="text-[11px] font-normal text-[#475569]">
                      {batchAssessment.unit}
                    </span>
                  </p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <p className="font-semibold text-[#0F172A]">Batch &amp; Donor Capacity</p>
                  <p className="mt-1 text-[#475569]">
                    Expires: <strong>{batchAssessment.expiry_date}</strong> (
                    {batchAssessment.days_until_expiry}d) · Unreserved:{' '}
                    <strong>
                      {Math.round(
                        batchAssessment.batch_unreserved_qty ??
                          batchAssessment.remaining_quantity ??
                          0
                      )}{' '}
                      {batchAssessment.unit}
                    </strong>{' '}
                    · Local demand:{' '}
                    <strong>
                      {batchAssessment.expected_consumption_before_expiry} {batchAssessment.unit}
                    </strong>
                  </p>
                  <p className="mt-1 text-[#475569]">
                    Predicted unreserved excess:{' '}
                    <strong>
                      {batchAssessment.estimated_unused_quantity} {batchAssessment.unit}
                    </strong>{' '}
                    · Donor usable: <strong>{batchAssessment.donor_usable_stock}</strong> (safety
                    buffer: {batchAssessment.donor_min_buffer})
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[#0F172A]">Eligibility Diagnosis</p>
                  <ul className="mt-1 list-inside list-disc space-y-0.5 text-[#475569]">
                    {(batchAssessment.eligibility_reasons || []).map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                  {batchAssessment.handling_restriction && (
                    <p className="mt-1.5 flex items-start gap-1 text-[11px] font-medium text-[#B45309]">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{batchAssessment.handling_restriction}</span>
                    </p>
                  )}
                </div>
                <div>
                  <p className="font-semibold text-[#0F172A]">
                    {items.length > 0 ? 'Matching Transfer Proposals' : 'Possible Next Actions'}
                  </p>
                  {items.length > 0 ? (
                    <p className="mt-1 text-[#047857]">
                      {items.length === 1
                        ? '1 validated proposal matched and opened for your safety review.'
                        : `${items.length} validated matching proposals displayed below for comparison.`}
                    </p>
                  ) : (
                    <ul className="mt-1 list-inside list-disc space-y-0.5 text-[#475569]">
                      {(batchAssessment.alternative_actions || []).map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  )}
                  {batchAssessment.failed_candidates?.length > 0 && items.length === 0 && (
                    <p className="mt-1 text-[11px] text-[#B91C1C]">
                      Constraint block: {batchAssessment.failed_candidates[0].facility_name} —{' '}
                      {batchAssessment.failed_candidates[0].reason}
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Search & Multi-Criteria Filters */}
      <div className={`${CARD_CLS} space-y-2.5 p-3`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[230px] flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
              aria-hidden="true"
            />
            <label htmlFor="redist-search" className="sr-only">
              Search redistribution proposals
            </label>
            <input
              id="redist-search"
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search medicine, strength, batch #, facility, code, or proposal ID..."
              className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
            />
          </div>
          {hasActiveFilters && (
            <Button variant="secondary" size="sm" onClick={clearAllFilters}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Clear Filters
            </Button>
          )}
          <span className="text-[11px] text-[#475569] tabular-nums">
            Showing {totalItems} of {data?.total_unfiltered ?? totalItems} proposals
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label htmlFor="redist-src" className="sr-only">
              Source facility
            </label>
            <select
              id="redist-src"
              value={donorFacilityId}
              onChange={(e) => {
                setDonorFacilityId(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
            >
              <option value="all">Source: All Facilities</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  From: {f.code} ({f.name})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="redist-dst" className="sr-only">
              Destination facility
            </label>
            <select
              id="redist-dst"
              value={recipientFacilityId}
              onChange={(e) => {
                setRecipientFacilityId(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
            >
              <option value="all">Dest: All Facilities</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  To: {f.code} ({f.name})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="redist-med" className="sr-only">
              Filter by medicine
            </label>
            <select
              id="redist-med"
              value={medicineFilter}
              onChange={(e) => {
                setMedicineFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
            >
              <option value="all">All Medicines</option>
              {medicinesCatalog.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.strength})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="redist-prio" className="sr-only">
              Risk priority
            </label>
            <select
              id="redist-prio"
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
            >
              <option value="all">All Risk Priorities</option>
              <option value="Critical">Critical Risk</option>
              <option value="High">High Risk</option>
              <option value="Moderate">Moderate Risk</option>
              <option value="Low">Low Risk</option>
            </select>
          </div>
          <div>
            <label htmlFor="redist-reason" className="sr-only">
              Redistribution driver type
            </label>
            <select
              id="redist-reason"
              value={reasonType}
              onChange={(e) => {
                setReasonType(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
            >
              <option value="all">All Drivers</option>
              <option value="expiry">Expiry-Driven Rescue</option>
              <option value="shortage">Shortage-Driven Relief</option>
            </select>
          </div>
          <div>
            <label htmlFor="redist-expwin" className="sr-only">
              Batch expiry window
            </label>
            <select
              id="redist-expwin"
              value={expiryWindow}
              onChange={(e) => {
                setExpiryWindow(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs"
            >
              <option value="all">Any Batch Expiry</option>
              <option value="30">Expires &le;30d</option>
              <option value="45">Expires &le;45d</option>
              <option value="60">Expires &le;60d</option>
            </select>
          </div>
        </div>
      </div>

      {/* Status Filter Tabs & Page Size Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'proposed', label: `Proposed (${summary.proposed ?? 0})` },
            {
              id: 'approved_reserved',
              label: `Approved & Reserved (${summary.approved_reserved ?? 0})`,
            },
            { id: 'in_transit', label: `In Transit (${summary.in_transit ?? 0})` },
            { id: 'completed', label: `Completed (${summary.completed ?? 0})` },
            { id: 'rejected', label: `Rejected (${summary.rejected ?? 0})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id);
                setPage(1);
                setSelectedId(null);
              }}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === tab.id
                  ? 'border-[#0F766E] bg-[#0F766E] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-[#475569]">
          <label htmlFor="redist-page-size" className="whitespace-nowrap">
            Rows per page
          </label>
          <select
            id="redist-page-size"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2 text-xs font-medium text-[#0F172A]"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
          </select>
        </div>
      </div>

      {/* Clear Action Guidance */}
      <p className="text-xs font-medium text-[#475569]">
        Review a proposed transfer to inspect safety checks, approve and simulate redistribution.
      </p>

      {loading ? (
        <LoadingState message="Evaluating redistribution constraints..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadProposals} />
      ) : !data || items.length === 0 ? (
        <EmptyState
          title="No redistribution proposals match these filters"
          description="Try clearing search/filters, switching status tabs, or recalculating proposals."
          action={
            hasActiveFilters ? (
              <Button size="sm" variant="secondary" onClick={clearAllFilters}>
                Clear Filters
              </Button>
            ) : null
          }
        />
      ) : (
        <div className={CARD_CLS}>
          {/* Desktop / Tablet Full-Width Table (All 8 Columns Visible Without Horizontal Scroll) */}
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="sticky top-0 z-10 w-[18%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Medicine
                  </th>
                  <th className="sticky top-0 z-10 w-[16%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Source → Destination
                  </th>
                  <th className="sticky top-0 z-10 w-[10%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Quantity
                  </th>
                  <th className="sticky top-0 z-10 w-[6%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    ETA
                  </th>
                  <th className="sticky top-0 z-10 w-[9%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Cost (INR)
                  </th>
                  <th className="sticky top-0 z-10 w-[12%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Shortage Relief
                  </th>
                  <th className="sticky top-0 z-10 w-[12%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Status
                  </th>
                  <th className="sticky top-0 z-10 w-[17%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {pagedItems.map((p) => {
                  const active = selectedId === p.id;
                  const rowAction = getRowActionConfig(p.status);
                  const reliefVal = Math.round(p.expected_shortage_reduction);
                  return (
                    <tr
                      key={p.id}
                      tabIndex={0}
                      onClick={() => openProposalDrawer(p)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openProposalDrawer(p);
                        }
                      }}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 focus-visible:bg-teal-50/40 focus-visible:outline-none ${
                        active ? 'bg-teal-50/60' : ''
                      }`}
                    >
                      <td className="px-2.5 py-2.5 align-top">
                        <div className="break-words font-medium text-[#0F172A]">
                          {p.medicine_name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 text-[11px] text-[#475569]">
                          <span>{p.strength}</span>
                          {p.recipient_risk_level === 'Critical' && (
                            <span className="font-semibold text-[#B91C1C]">· Urgent</span>
                          )}
                          {p.storage_requirement === 'controlled' && (
                            <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-[#B45309]">
                              Controlled
                            </span>
                          )}
                          {p.proposal_reason_type === 'expiry' && (
                            <span className="rounded bg-teal-50 px-1 text-[10px] font-semibold text-[#0F766E]">
                              Expiry Rescue
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 align-top">
                        <div className="font-medium text-[#0F172A]">
                          {p.donor_facility_code} <span className="text-[#475569]">→</span>{' '}
                          {p.recipient_facility_code}
                        </div>
                        <div className="break-words text-[11px] leading-snug text-[#475569]">
                          {p.donor_facility_name} → {p.recipient_facility_name}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium text-[#0F172A]">
                        {Math.round(p.quantity)} {p.unit}
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top tabular-nums text-[#475569]">
                        {p.estimated_arrival_hours}h
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium text-[#0F172A]">
                        {formatINR(p.estimated_transport_cost)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                        {reliefVal > 0 ? (
                          <>
                            <div className="font-semibold text-[#047857]">
                              {reliefVal} {p.unit}
                            </div>
                            <div className="text-[11px] text-[#047857]">relieved</div>
                          </>
                        ) : (
                          <>
                            <div className="font-semibold text-[#0F766E]">
                              {formatINR(p.estimated_wastage_saved_inr || 0)}
                            </div>
                            <div className="text-[11px] text-[#0F766E]">wastage saved</div>
                          </>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 align-top">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top">
                        <Button
                          size="sm"
                          variant={rowAction.variant}
                          onClick={(e) => handleRowButtonClick(e, p)}
                          className="whitespace-nowrap"
                        >
                          {rowAction.label}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Responsive Stacked Cards (< 768px) */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {pagedItems.map((p) => {
              const rowAction = getRowActionConfig(p.status);
              return (
                <div key={p.id} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A]">{p.medicine_name}</p>
                      <p className="text-xs text-[#475569]">{p.strength}</p>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="text-xs text-[#475569]">
                    <strong className="text-[#0F172A]">{p.donor_facility_code}</strong> →{' '}
                    <strong className="text-[#0F172A]">{p.recipient_facility_code}</strong> (
                    {p.donor_facility_name} to {p.recipient_facility_name})
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <span>
                      Qty:{' '}
                      <strong className="tabular-nums text-[#0F172A]">
                        {Math.round(p.quantity)} {p.unit}
                      </strong>
                    </span>
                    <span className="text-right">
                      ETA: <strong className="tabular-nums">{p.estimated_arrival_hours}h</strong>
                    </span>
                    <span>
                      Cost:{' '}
                      <strong className="tabular-nums">
                        {formatINR(p.estimated_transport_cost)}
                      </strong>
                    </span>
                    <span className="text-right font-semibold tabular-nums text-[#047857]">
                      {Math.round(p.expected_shortage_reduction) > 0
                        ? `${Math.round(p.expected_shortage_reduction)} ${p.unit} relieved`
                        : `${formatINR(p.estimated_wastage_saved_inr || 0)} rescued`}
                    </span>
                  </div>
                  <div className="flex justify-end pt-1">
                    <Button
                      size="sm"
                      variant={rowAction.variant}
                      onClick={(e) => handleRowButtonClick(e, p)}
                    >
                      {rowAction.label}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
            <span>
              Showing {startRow}–{endRow} of {totalItems} proposals
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Prev
              </Button>
              <span className="px-2 tabular-nums">
                Page {safePage} / {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Transfer Review & Approval Modal */}
      <DetailModal
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
            setDrawerFeedback('');
            if (urlProposalId) {
              const next = new URLSearchParams(searchParams);
              next.delete('proposalId');
              setSearchParams(next);
            }
          }
        }}
        title={selected ? `${selected.medicine_name} (${selected.strength})` : ''}
        subtitle={
          selected
            ? `${selected.dosage_form || 'Unit'} · Batch ${selected.batch_number} · Proposal ${selected.id}`
            : ''
        }
        headerBadge={selected ? <StatusBadge status={selected.status} /> : null}
        closeLabel="Close transfer details modal"
        footer={
          selected && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {selected.status === 'proposed' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => setPendingAction({ proposal: selected, action: 'approve' })}
                      >
                        Approve &amp; Reserve
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setPendingAction({ proposal: selected, action: 'reject' })}
                      >
                        Reject Proposal
                      </Button>
                    </>
                  )}
                  {selected.status === 'approved_reserved' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => setPendingAction({ proposal: selected, action: 'dispatch' })}
                      >
                        Simulate Dispatch
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setPendingAction({ proposal: selected, action: 'cancel' })}
                      >
                        Cancel Reservation
                      </Button>
                    </>
                  )}
                  {selected.status === 'in_transit' && (
                    <Button
                      size="sm"
                      onClick={() => setPendingAction({ proposal: selected, action: 'complete' })}
                    >
                      Confirm Delivery
                    </Button>
                  )}
                  {selected.status === 'completed' && (
                    <span className="text-xs font-semibold text-[#047857]">
                      ✓ Simulated Delivery Completed —{' '}
                      {Math.round(selected.expected_shortage_reduction) > 0
                        ? `${Math.round(selected.expected_shortage_reduction)} ${selected.unit} relieved`
                        : `${formatINR(selected.estimated_wastage_saved_inr || 0)} expiry wastage prevented`}
                    </span>
                  )}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSelectedId(null);
                    setDrawerFeedback('');
                  }}
                >
                  Close
                </Button>
              </div>
              <p className="text-[11px] text-[#475569]">
                Simulated logistics workflow only. No physical medicine transport is initiated.
              </p>
            </div>
          )
        }
      >
        {selected && (
          <div className="space-y-3.5">
            {drawerFeedback && (
              <div
                role="status"
                className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-[#047857]"
              >
                {drawerFeedback}
              </div>
            )}

            {/* Source -> Destination Route Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#475569]">
                  Source Facility
                </p>
                <p className="font-semibold text-[#0F172A]">
                  {selected.donor_facility_name}{' '}
                  <span className="font-mono text-[11px] text-[#475569]">
                    ({selected.donor_facility_code})
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F766E]">
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {Math.round(selected.quantity)} {selected.unit}
                </span>
              </div>
              <div className="min-w-0 text-right sm:text-left">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#475569]">
                  Destination Facility
                </p>
                <p className="font-semibold text-[#0F172A]">
                  {selected.recipient_facility_name}{' '}
                  <span className="font-mono text-[11px] text-[#475569]">
                    ({selected.recipient_facility_code})
                  </span>
                </p>
              </div>
            </div>

            {/* 4 Compact Summary KPI Cards */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Transfer Quantity</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                  {Math.round(selected.quantity)} {selected.unit}
                </p>
                <p className="text-[10px] text-[#475569]">Whole-package safe</p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Transport Cost</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                  {formatINR(selected.estimated_transport_cost)}
                </p>
                <p className="text-[10px] text-[#475569]">Route logistics estimate</p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Transit ETA</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                  {selected.estimated_arrival_hours} hours
                </p>
                <p className="text-[10px] text-[#475569]">Estimated dispatch time</p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Projected Benefit</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#047857]">
                  {Math.round(selected.expected_shortage_reduction) > 0
                    ? `+${Math.round(selected.expected_shortage_reduction)} ${selected.unit}`
                    : formatINR(selected.estimated_wastage_saved_inr || 0)}
                </p>
                <p className="text-[10px] text-[#475569]">
                  {Math.round(selected.expected_shortage_reduction) > 0
                    ? 'Shortage relieved'
                    : 'Expiry wastage saved'}
                </p>
              </div>
            </div>

            {/* Why This Transfer Is Recommended */}
            <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-[#0F172A]">Why This Transfer Is Recommended</p>
                <StatusBadge status={selected.recipient_risk_level || 'Moderate'} />
              </div>
              <p className="mt-1.5 leading-relaxed text-[#475569]">{selected.rationale}</p>
              <p className="mt-1.5 text-[11px] font-medium text-[#0F766E]">
                Recipient: {selected.recipient_facility_name} (
                {selected.recipient_days_until_stockout !== null &&
                selected.recipient_days_until_stockout !== undefined
                  ? `${selected.recipient_days_until_stockout} days left at ${selected.recipient_daily_demand}/day demand`
                  : `${selected.recipient_daily_demand}/day demand`}
                )
              </p>
            </div>

            {/* Donor vs Recipient Impact Side-by-Side */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs">
                <p className="font-semibold text-[#0F172A]">Donor Safe Capacity</p>
                <p className="mt-0.5 text-[11px] text-[#475569]">{selected.donor_facility_name}</p>
                <div className="mt-2 space-y-1 text-[#475569]">
                  <p>
                    Current usable:{' '}
                    <strong className="text-[#0F172A]">{selected.donor_current_usable}</strong>
                  </p>
                  <p>
                    Safe to send:{' '}
                    <strong className="text-[#0F172A]">
                      {Math.round(selected.quantity)} {selected.unit}
                    </strong>
                  </p>
                  <p>
                    Post-transfer:{' '}
                    <strong className="text-[#0F172A]">{selected.donor_stock_remaining}</strong>{' '}
                    (min buffer {selected.donor_min_buffer ?? selected.donor_safety_stock})
                  </p>
                  {selected.batch_on_hand_qty !== undefined && (
                    <p className="border-t border-slate-200/80 pt-1 text-[11px]">
                      Batch{' '}
                      <span className="font-mono text-[#0F172A]">{selected.batch_number}</span>:{' '}
                      {Math.round(selected.batch_on_hand_qty)} on hand ·{' '}
                      {Math.round(selected.batch_reserved_qty || 0)} reserved ·{' '}
                      {Math.round(selected.batch_in_transit_qty || 0)} in transit ·{' '}
                      {Math.round(selected.batch_unreserved_qty ?? 0)} unreserved
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs">
                <p className="font-semibold text-[#0F172A]">Recipient Need &amp; Relief</p>
                <p className="mt-0.5 text-[11px] text-[#475569]">
                  {selected.recipient_facility_name}
                </p>
                <div className="mt-2 space-y-1 text-[#475569]">
                  <p>
                    Current usable:{' '}
                    <strong className="text-[#0F172A]">{selected.recipient_current_usable}</strong>
                  </p>
                  <p>
                    Post-transfer:{' '}
                    <strong className="text-[#047857]">{selected.recipient_stock_after}</strong>
                  </p>
                  <p>
                    Shortage reduction:{' '}
                    <strong className="text-[#047857]">
                      {Math.round(selected.expected_shortage_reduction)} {selected.unit} relieved
                    </strong>
                  </p>
                  {selected.estimated_wastage_saved_inr > 0 && (
                    <p>
                      Expiry wastage saved:{' '}
                      <strong className="text-[#0F766E]">
                        {formatINR(selected.estimated_wastage_saved_inr)}
                      </strong>
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Handling & Compliance Requirements */}
            {selected.handling_restriction && (
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-[#92400E]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">
                    Handling &amp; Compliance Requirement
                    {selected.storage_requirement === 'controlled'
                      ? ' (Mandatory Dual-Sign Attestation)'
                      : ''}
                  </p>
                  <p className="mt-0.5">{selected.handling_restriction}</p>
                </div>
              </div>
            )}

            {/* Expandable Transportation & Batch Details */}
            <div className="rounded-md border border-[#E2E8F0]">
              <button
                type="button"
                aria-expanded={transportOpen}
                onClick={() => setTransportOpen((o) => !o)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
              >
                <span className="flex items-center gap-1.5">
                  <Package className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                  Transportation &amp; Batch Details ({selected.batch_number} · Exp{' '}
                  {selected.expiry_date})
                </span>
                {transportOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
              {transportOpen && (
                <div className="grid grid-cols-2 gap-2.5 border-t border-[#E2E8F0] px-3.5 py-3 text-xs text-[#475569] sm:grid-cols-3">
                  <div>
                    Transfer Qty:{' '}
                    <span className="font-medium text-[#0F172A]">
                      {Math.round(selected.quantity)} {selected.unit} (whole pkg)
                    </span>
                  </div>
                  <div>
                    Transit ETA:{' '}
                    <span className="font-medium text-[#0F172A]">
                      {selected.estimated_arrival_hours} hours
                    </span>
                  </div>
                  <div>
                    Batch: <span className="font-mono text-[#0F172A]">{selected.batch_number}</span>
                  </div>
                  <div>
                    Batch Expiry:{' '}
                    <span className="font-medium text-[#0F172A]">{selected.expiry_date}</span>
                  </div>
                  <div>
                    Route:{' '}
                    <span className="font-medium text-[#0F172A]">
                      {selected.donor_facility_code} → {selected.recipient_facility_code}
                    </span>
                  </div>
                  <div>
                    Transport Cost:{' '}
                    <span className="font-semibold text-[#0F172A]">
                      {formatINR(selected.estimated_transport_cost)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Expandable Safety Validation Results */}
            <div className="rounded-md border border-[#E2E8F0]">
              <button
                type="button"
                aria-expanded={checksOpen}
                onClick={() => setChecksOpen((o) => !o)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
              >
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                  Safety Validation Results ({selected.validation_checks?.length || 0} rules passed)
                </span>
                {checksOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
              {checksOpen && (
                <ul className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0] px-3.5 py-1.5 text-[11px]">
                  {(selected.validation_checks || []).map((c) => (
                    <li key={c.rule} className="flex items-start gap-2 py-2">
                      {c.passed ? (
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#DC2626]"
                          aria-hidden="true"
                        />
                      )}
                      <div>
                        <p className="font-medium text-[#0F172A]">{c.label}</p>
                        <p className="text-[#475569]">{c.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Contextual Links + Next Step Guidance */}
            <div className="flex flex-wrap gap-2 text-[11px]">
              <Link
                to={`/inventory?facilityId=${selected.donor_facility_id}&medicineId=${selected.medicine_id}`}
                className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
              >
                <span>Donor Inventory</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
              <Link
                to={`/inventory?facilityId=${selected.recipient_facility_id}&medicineId=${selected.medicine_id}`}
                className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
              >
                <span>Recipient Inventory</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
              <Link
                to={`/stockouts?facilityId=${selected.recipient_facility_id}&medicineId=${selected.medicine_id}`}
                className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
              >
                <span>Recipient Stockouts</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
              <Link
                to={`/expiry?facilityId=${selected.donor_facility_id}&batchId=${selected.batch_id}`}
                className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
              >
                <span>Source Batch Expiry</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-[11px] text-[#475569]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" aria-hidden="true" />
              <div>
                <span className="font-semibold text-[#0F172A]">What happens next: </span>
                {getNextStepGuidance(selected.status)}
              </div>
            </div>
          </div>
        )}
      </DetailModal>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(open) => !open && setPendingAction(null)}
        title={pendingAction ? ACTION_META[pendingAction.action].title : ''}
        description={pendingAction ? ACTION_META[pendingAction.action].desc : ''}
        confirmLabel={pendingAction ? ACTION_META[pendingAction.action].label : 'Confirm'}
        confirmVariant={pendingAction ? ACTION_META[pendingAction.action].variant : 'primary'}
        busy={busy}
        requireComplianceCheck={Boolean(
          pendingAction?.proposal?.storage_requirement === 'controlled' &&
          ['approve', 'dispatch', 'complete'].includes(pendingAction?.action)
        )}
        complianceLabel="I confirm Schedule X / controlled-substance custody verification and dual-sign authorization."
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
