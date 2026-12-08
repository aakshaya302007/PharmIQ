import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RotateCcw, Search, ShieldAlert } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { formatINR } from '../utils/format';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { DetailModal } from '../components/ui/DetailModal';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export function ExpiryPage() {
  const { selectedFacility, facilities, refreshTick, loading: sessionLoading } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlFac = searchParams.get('facilityId');
  const urlBatch = searchParams.get('batchId');
  const urlMed = searchParams.get('medicineId');
  const [facilityFilter, setFacilityFilter] = useState(urlFac || selectedFacility);
  const [windowDays, setWindowDays] = useState(45);
  const [riskFilter, setRiskFilter] = useState('all');
  const [eligFilter, setEligFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [expandedId, setExpandedId] = useState(urlBatch || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!urlFac) {
      setFacilityFilter(selectedFacility);
    }
  }, [selectedFacility, urlFac]);

  useEffect(() => {
    if (urlBatch) {
      setExpandedId(urlBatch);
    }
  }, [urlBatch]);

  const loadExpiry = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getExpiry({ window_days: windowDays, facility_id: facilityFilter });
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load expiry intelligence');
    } finally {
      setLoading(false);
    }
  }, [windowDays, facilityFilter]);

  useEffect(() => {
    if (!sessionLoading) {
      loadExpiry();
    }
  }, [loadExpiry, refreshTick, sessionLoading]);

  const allBatches = useMemo(() => data?.batches || [], [data]);
  const filteredBatches = useMemo(() => {
    return allBatches.filter((b) => {
      if (urlMed && b.medicine_id !== urlMed) return false;
      if (riskFilter !== 'all' && b.expiry_risk !== riskFilter) return false;
      if (eligFilter === 'eligible' && !b.redistribution_eligible) return false;
      if (eligFilter === 'ineligible' && b.redistribution_eligible) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay =
          `${b.medicine_name} ${b.medicine_code} ${b.strength} ${b.formulation} ${b.batch_number} ${b.batch_id} ${b.facility_name} ${b.facility_code} ${b.eligibility_status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allBatches, urlMed, riskFilter, eligFilter, search]);

  const selectedBatch = useMemo(
    () => (expandedId ? allBatches.find((b) => b.batch_id === expandedId) || null : null),
    [allBatches, expandedId]
  );

  const hasActiveFilters =
    Boolean(urlMed) ||
    Boolean(urlBatch) ||
    facilityFilter !== 'all' ||
    riskFilter !== 'all' ||
    eligFilter !== 'all' ||
    search.trim() !== '';

  const clearFilters = () => {
    setFacilityFilter('all');
    setRiskFilter('all');
    setEligFilter('all');
    setSearch('');
    setExpandedId(null);
    if (urlFac || urlBatch || urlMed) {
      setSearchParams({});
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Expiry Intelligence"
        subtitle="FEFO batch timelines, statistical unused estimates vs. whole-unit transferable surplus, and constraint-checked eligibility."
        actions={
          <>
            <label htmlFor="exp-fac" className="sr-only">
              Facility filter
            </label>
            <select
              id="exp-fac"
              value={facilityFilter}
              onChange={(e) => setFacilityFilter(e.target.value)}
              className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
            >
              <option value="all">All Facilities</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>

            <label htmlFor="exp-win" className="sr-only">
              Expiry window
            </label>
            <select
              id="exp-win"
              value={windowDays}
              onChange={(e) => setWindowDays(Number(e.target.value))}
              className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
            >
              <option value={30}>Next 30 days</option>
              <option value={45}>Next 45 days</option>
              <option value={60}>Next 60 days</option>
              <option value={90}>Next 90 days</option>
            </select>
          </>
        }
      />

      {data && (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
            <div>
              <p className="text-xs font-medium text-[#475569]">Near-Expiry vs. Expired Batches</p>
              <p className="mt-1.5 text-2xl font-semibold text-[#B45309] tabular-nums">
                {data.summary.near_expiry_batches}{' '}
                <span className="text-xs font-normal text-[#475569]">active near-expiry</span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#DC2626]">
                {data.summary.expired_batches} already expired (quarantined, 0 usable)
              </p>
            </div>
            <HowCalculatedToggle
              description="Active batches expiring within 45d (Near-Expiry) vs. batches past expiry_date (Expired)."
              formula="Near-Expiry: 0 <= days_until_expiry <= 45; Expired: days_until_expiry < 0 (excluded from usable stock)"
            />
          </div>

          <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
            <div>
              <p className="text-xs font-medium text-[#475569]">Potential Wastage (INR)</p>
              <p className="mt-1.5 text-2xl font-semibold text-[#DC2626] tabular-nums">
                {formatINR(data.summary.total_potential_wastage_value)}
              </p>
              <p className="mt-0.5 text-[11px] text-[#475569]">
                Predicted unused stock remaining before expiry × unit cost
              </p>
            </div>
            <HowCalculatedToggle
              description="Statistical FEFO unused estimate (decimals permitted) plus expired quarantined stock value."
              formula="unused = max(0, avail - min(avail, daily_demand × effective_days_after_earlier_FEFO)); value = unused × unit_cost"
            />
          </div>

          <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
            <div>
              <p className="text-xs font-medium text-[#475569]">Eligible FEFO Redistribution</p>
              <p className="mt-1.5 text-2xl font-semibold text-[#0F766E] tabular-nums">
                {formatINR(data.summary.eligible_wastage_savings_inr || 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-[#475569]">
                Whole-package rescue value across partner hospitals:
              </p>
              <UnitBreakdownBadges
                byUnit={data.summary.eligible_by_unit}
                emptyText="0 eligible units"
              />
            </div>
            <HowCalculatedToggle
              description="Whole-number quantities passing ALL 7 backend constraints (donor safety floor, >=3d shelf life, lane, storage/cold-chain, recipient consumption)."
              formula="eligible_qty = floor(min(unused, donor_usable - safety_buffer, batch_avail, recipient_consumable))"
              note="Predicted unused stock can be decimal (e.g. 14.67); physical transfers floor down (14 whole ampoules)."
            />
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className={`${CARD_CLS} flex flex-wrap items-center gap-2.5 p-3`}>
        <div className="relative min-w-[210px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
            aria-hidden="true"
          />
          <label htmlFor="exp-search" className="sr-only">
            Search expiring batches
          </label>
          <input
            id="exp-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search medicine, batch #, facility, or eligibility reason..."
            className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
          />
        </div>
        <div>
          <label htmlFor="exp-risk" className="sr-only">
            Filter by expiry risk
          </label>
          <select
            id="exp-risk"
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
          >
            <option value="all">All Risk Tiers</option>
            <option value="Expired">Expired (Quarantined)</option>
            <option value="Critical">Critical</option>
            <option value="Warning">Warning</option>
            <option value="Monitor">Monitor</option>
          </select>
        </div>
        <div>
          <label htmlFor="exp-elig" className="sr-only">
            Filter by redistribution eligibility
          </label>
          <select
            id="exp-elig"
            value={eligFilter}
            onChange={(e) => setEligFilter(e.target.value)}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
          >
            <option value="all">All Eligibility States</option>
            <option value="eligible">Eligible for Redistribution</option>
            <option value="ineligible">Not Eligible / Local Consumption</option>
          </select>
        </div>
        {hasActiveFilters && (
          <Button variant="secondary" size="sm" onClick={clearFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
        <span className="ml-auto text-[11px] text-[#475569] tabular-nums">
          Showing {filteredBatches.length} of {allBatches.length} batches
        </span>
      </div>

      <p className="text-xs font-medium text-[#475569]">
        Click <strong className="text-[#0F172A]">Review Batch</strong> to inspect FEFO local
        consumption, donor safety floor, and eligibility reasons, or{' '}
        <strong className="text-[#0F172A]">Explore Redistribution</strong> to assess and review
        matching transfers.
      </p>

      {loading ? (
        <LoadingState message="Analyzing batch expiry timelines and redistribution constraints..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadExpiry} />
      ) : filteredBatches.length === 0 ? (
        <EmptyState
          title="No matching batches found"
          description="Try clearing filters or widening the expiry window."
          action={
            hasActiveFilters ? (
              <Button size="sm" variant="secondary" onClick={clearFilters}>
                Clear Filters
              </Button>
            ) : null
          }
        />
      ) : (
        <div className={CARD_CLS}>
          {/* Desktop Table (All columns fit without horizontal scroll) */}
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="sticky top-0 z-10 w-[18%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Medicine &amp; Batch
                  </th>
                  <th className="sticky top-0 z-10 w-[15%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Facility
                  </th>
                  <th className="sticky top-0 z-10 w-[14%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Expiry Timeline
                  </th>
                  <th className="sticky top-0 z-10 w-[10%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Remaining
                  </th>
                  <th className="sticky top-0 z-10 w-[11%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Unused (INR)
                  </th>
                  <th className="sticky top-0 z-10 w-[9%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Risk
                  </th>
                  <th className="sticky top-0 z-10 w-[23%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Eligibility &amp; Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredBatches.map((b) => {
                  const isOpen = expandedId === b.batch_id;
                  const timelinePct = Math.max(
                    0,
                    Math.min(100, (b.days_until_expiry / windowDays) * 100)
                  );
                  const exploreUrl = `/redistribution?medicineId=${encodeURIComponent(b.medicine_id)}&batchId=${encodeURIComponent(b.batch_id)}&donorFacilityId=${encodeURIComponent(b.facility_id)}`;
                  return (
                    <React.Fragment key={b.batch_id}>
                      <tr className="transition-colors hover:bg-slate-50/80">
                        <td className="px-2.5 py-2.5 align-top">
                          <div className="break-words font-medium text-[#0F172A]">
                            {b.medicine_name}{' '}
                            <span className="text-[11px] font-normal text-[#475569]">
                              ({b.strength})
                            </span>
                          </div>
                          <div className="break-all font-mono text-[11px] text-[#475569]">
                            {b.batch_number}
                          </div>
                          {b.storage_requirement === 'controlled' && (
                            <span className="mt-0.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                              Controlled Handling
                            </span>
                          )}
                          {b.storage_requirement === 'cold_chain' && (
                            <span className="mt-0.5 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                              Cold Chain (2–8°C)
                            </span>
                          )}
                        </td>
                        <td className="break-words px-2.5 py-2.5 align-top text-[#0F172A]">
                          {b.facility_name}
                        </td>
                        <td className="px-2.5 py-2.5 align-top tabular-nums">
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span>{b.expiry_date}</span>
                            <span className="font-medium">
                              {b.days_until_expiry < 0
                                ? `${Math.abs(b.days_until_expiry)}d ago`
                                : `${b.days_until_expiry}d`}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              style={{ width: `${timelinePct}%` }}
                              className={
                                b.days_until_expiry < 0 || b.expiry_risk === 'Critical'
                                  ? 'h-full bg-[#DC2626]'
                                  : b.expiry_risk === 'Warning'
                                    ? 'h-full bg-[#D97706]'
                                    : 'h-full bg-[#0D9488]'
                              }
                            />
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                          {b.remaining_quantity} {b.unit}
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium">
                          <div>
                            {b.estimated_unused_quantity} {b.unit}
                          </div>
                          <div className="text-[11px] text-[#475569]">
                            {formatINR(b.potential_wastage_value)}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 align-top">
                          <StatusBadge status={b.expiry_risk} />
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top">
                          <div className="flex flex-col items-end gap-1.5">
                            <span
                              className={`break-words text-[11px] font-medium ${
                                b.redistribution_eligible ? 'text-[#0F766E]' : 'text-[#475569]'
                              }`}
                            >
                              {b.recommended_action}
                            </span>
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-label={`Review batch ${b.batch_number}`}
                                onClick={() => setExpandedId(isOpen ? null : b.batch_id)}
                                className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                              >
                                Review Batch
                              </button>
                              {b.days_until_expiry >= 0 && b.redistribution_eligible && (
                                <Link
                                  to={exploreUrl}
                                  className="inline-flex h-7 items-center rounded-md border border-[#0F766E] bg-[#0F766E] px-2 text-[11px] font-medium text-white transition-colors hover:bg-[#115E59]"
                                >
                                  Explore Redistribution
                                </Link>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {filteredBatches.map((b) => {
              const isOpen = expandedId === b.batch_id;
              const exploreUrl = `/redistribution?medicineId=${encodeURIComponent(b.medicine_id)}&batchId=${encodeURIComponent(b.batch_id)}&donorFacilityId=${encodeURIComponent(b.facility_id)}`;
              return (
                <div key={b.batch_id} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A]">{b.medicine_name}</p>
                      <p className="font-mono text-[11px] text-[#475569]">{b.batch_number}</p>
                      <p className="text-[#475569]">{b.facility_name}</p>
                    </div>
                    <StatusBadge status={b.expiry_risk} />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <span>
                      Remaining:{' '}
                      <strong className="tabular-nums">
                        {b.remaining_quantity} {b.unit}
                      </strong>
                    </span>
                    <span className="text-right tabular-nums">
                      Expiry: <strong>{b.expiry_date}</strong>
                    </span>
                    <span>
                      Est. Wastage:{' '}
                      <strong className="tabular-nums text-[#DC2626]">
                        {formatINR(b.potential_wastage_value)}
                      </strong>
                    </span>
                    <span className="text-right text-[#475569]">{b.eligibility_status}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`Review batch ${b.batch_number}`}
                      onClick={() => setExpandedId(isOpen ? null : b.batch_id)}
                      className="rounded border border-[#E2E8F0] px-2 py-1 text-[11px] font-medium text-[#0F172A]"
                    >
                      Review Batch
                    </button>
                    {b.days_until_expiry >= 0 && b.redistribution_eligible && (
                      <Link
                        to={exploreUrl}
                        className="rounded border border-[#0F766E] bg-[#0F766E] px-2 py-1 text-[11px] font-medium text-white"
                      >
                        Explore Redistribution
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <DetailModal
        open={Boolean(selectedBatch)}
        onOpenChange={(open) => !open && setExpandedId(null)}
        title={
          selectedBatch
            ? `Batch Review — ${selectedBatch.medicine_name} (${selectedBatch.strength})`
            : ''
        }
        subtitle={
          selectedBatch
            ? `${selectedBatch.facility_name} · Batch ${selectedBatch.batch_number} · Expires ${selectedBatch.expiry_date}`
            : ''
        }
        headerBadge={selectedBatch ? <StatusBadge status={selectedBatch.expiry_risk} /> : null}
        closeLabel="Close batch review modal"
        footer={
          selectedBatch && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={`/inventory?facilityId=${selectedBatch.facility_id}&medicineId=${selectedBatch.medicine_id}`}
                  className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-slate-50"
                >
                  Inspect in Inventory →
                </Link>
                {selectedBatch.days_until_expiry >= 0 && (
                  <Link
                    to={`/redistribution?medicineId=${encodeURIComponent(selectedBatch.medicine_id)}&batchId=${encodeURIComponent(selectedBatch.batch_id)}&donorFacilityId=${encodeURIComponent(selectedBatch.facility_id)}`}
                    className="inline-flex h-8 items-center rounded-md bg-[#0F766E] px-3 text-xs font-medium text-white hover:bg-[#115E59]"
                  >
                    {selectedBatch.redistribution_eligible
                      ? 'Explore Redistribution →'
                      : 'Inspect Eligibility Assessment →'}
                  </Link>
                )}
              </div>
              <Button variant="secondary" size="sm" onClick={() => setExpandedId(null)}>
                Close
              </Button>
            </div>
          )
        }
      >
        {selectedBatch && (
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Batch On-Hand</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                  {Math.round(selectedBatch.batch_on_hand_qty ?? selectedBatch.remaining_quantity)}{' '}
                  {selectedBatch.unit}
                </p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Reserved / In Transit</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#2563EB]">
                  {Math.round(selectedBatch.batch_reserved_qty || 0)} res ·{' '}
                  {Math.round(selectedBatch.batch_in_transit_qty || 0)} transit
                </p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Unreserved Excess</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#B45309]">
                  {selectedBatch.estimated_unused_quantity} {selectedBatch.unit}
                </p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[11px] text-[#475569]">Whole Transferable</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F766E]">
                  {Math.round(selectedBatch.transferable_surplus_qty || 0)} {selectedBatch.unit}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#0F172A]">FEFO Consumption Math</p>
                <p className="mt-1 text-[#475569]">
                  Unreserved available:{' '}
                  <strong>
                    {selectedBatch.available_quantity} {selectedBatch.unit}
                  </strong>{' '}
                  · Expected local demand ({selectedBatch.donor_daily_demand}/d over{' '}
                  {Math.max(0, selectedBatch.days_until_expiry)}d):{' '}
                  <strong>
                    {selectedBatch.expected_consumption_before_expiry} {selectedBatch.unit}
                  </strong>{' '}
                  · Potential wastage:{' '}
                  <strong className="text-[#DC2626]">
                    {formatINR(selectedBatch.potential_wastage_value)}
                  </strong>
                  .
                </p>
                <p className="mt-1.5 text-[#475569]">
                  Donor usable:{' '}
                  <strong>
                    {selectedBatch.donor_usable_stock} {selectedBatch.unit}
                  </strong>{' '}
                  (safety floor: {selectedBatch.donor_min_buffer} {selectedBatch.unit})
                </p>
              </div>

              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#0F172A]">
                  Eligibility Status: {selectedBatch.eligibility_status}
                </p>
                <ul className="mt-1.5 list-inside list-disc space-y-0.5 text-[11px] text-[#475569]">
                  {(selectedBatch.eligibility_reasons || []).map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="rounded-md border border-[#E2E8F0] bg-white p-3">
              <p className="font-semibold text-[#0F172A]">
                {selectedBatch.redistribution_eligible
                  ? 'Eligible Partner Destination'
                  : 'Handling & Next Actions'}
              </p>
              {selectedBatch.eligible_recipients?.length > 0 ? (
                <p className="mt-1 text-[#475569]">
                  Best partner:{' '}
                  <strong className="text-[#0F172A]">
                    {selectedBatch.eligible_recipients[0].facility_name}
                  </strong>{' '}
                  (max {Math.round(selectedBatch.eligible_recipients[0].max_transfer_qty)}{' '}
                  {selectedBatch.unit}, ETA {selectedBatch.eligible_recipients[0].transit_hours}h,{' '}
                  {formatINR(selectedBatch.eligible_recipients[0].transport_cost_inr)}, rescues{' '}
                  <strong className="text-[#047857]">
                    {formatINR(selectedBatch.eligible_wastage_savings_inr)}
                  </strong>
                  ).
                </p>
              ) : (
                <p className="mt-1 text-[#475569]">
                  {(selectedBatch.alternative_actions || []).join(' ') || selectedBatch.explanation}
                </p>
              )}
              {selectedBatch.handling_restriction && (
                <p className="mt-2 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50 p-2 text-[11px] font-medium text-[#92400E]">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{selectedBatch.handling_restriction}</span>
                </p>
              )}
            </div>
          </div>
        )}
      </DetailModal>
    </div>
  );
}
