import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  PackageCheck,
  RotateCcw,
  Search,
  Truck,
} from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { formatINR } from '../utils/format';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DetailModal } from '../components/ui/DetailModal';
import { HowCalculatedToggle } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export function ProcurementPage() {
  const { selectedFacility, facilities, refreshTick, loading: sessionLoading } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlFac = searchParams.get('facilityId');
  const urlMed = searchParams.get('medicineId');
  const [facilityFilter, setFacilityFilter] = useState(urlFac || selectedFacility);
  const [urgency, setUrgency] = useState('all');
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState(() =>
    searchParams.get('tab') === 'tracking' ? 'tracking' : 'recommendations'
  );
  const [poStatusFilter, setPoStatusFilter] = useState(() => {
    const s = searchParams.get('poStatus');
    return s === 'confirmed' || s === 'delayed' ? s : 'all';
  });
  const [data, setData] = useState(null);
  const [expandedKey, setExpandedKey] = useState(urlFac && urlMed ? `${urlFac}-${urlMed}` : null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingPo, setPendingPo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const recTabRef = useRef(null);
  const trackTabRef = useRef(null);

  useEffect(() => {
    if (!urlFac) {
      setFacilityFilter(selectedFacility);
    }
  }, [selectedFacility, urlFac]);

  const loadProcurement = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getProcurement({
        facility_id: facilityFilter,
        medicine_id: urlMed || undefined,
        urgency,
      });
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load procurement plan');
    } finally {
      setLoading(false);
    }
  }, [facilityFilter, urlMed, urgency]);

  const clearFilters = () => {
    setFacilityFilter('all');
    setUrgency('all');
    setPoStatusFilter('all');
    setSearch('');
    setExpandedKey(null);
    if (urlFac || urlMed || searchParams.get('tab') || searchParams.get('poStatus')) {
      setSearchParams({});
    }
  };
  const hasActiveFilters =
    Boolean(urlMed) ||
    facilityFilter !== 'all' ||
    urgency !== 'all' ||
    poStatusFilter !== 'all' ||
    search.trim() !== '';

  useEffect(() => {
    if (!sessionLoading) {
      loadProcurement();
    }
  }, [loadProcurement, refreshTick, sessionLoading]);

  const handleConfirmPo = async () => {
    if (!pendingPo) return;
    setBusy(true);
    setNotice('');
    try {
      await api.simulateProcurement({
        facility_id: pendingPo.facility_id,
        medicine_id: pendingPo.medicine_id,
        quantity: pendingPo.recommended_quantity,
        confirm: true,
      });
      setNotice(
        `Simulated purchase order created for ${Math.round(pendingPo.recommended_quantity)} ${pendingPo.unit} of ${pendingPo.medicine_name} (${formatINR(pendingPo.estimated_cost)}).`
      );
      setPendingPo(null);
      await loadProcurement();
    } catch (err) {
      setError(err.message || 'Failed to create simulated PO');
      setPendingPo(null);
    } finally {
      setBusy(false);
    }
  };

  const filteredRecs = useMemo(
    () =>
      (data?.recommendations || []).filter((r) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return `${r.medicine_name} ${r.facility_name} ${r.supplier_name}`.toLowerCase().includes(q);
      }),
    [data?.recommendations, search]
  );

  // Scope purchase orders consistently with active facility / medicine filters
  const scopedPos = useMemo(
    () =>
      (data?.purchase_orders || []).filter((po) => {
        if (facilityFilter !== 'all' && po.facility_id !== facilityFilter) return false;
        if (urlMed && po.medicine_id !== urlMed) return false;
        return true;
      }),
    [data?.purchase_orders, facilityFilter, urlMed]
  );

  const poCounts = useMemo(() => {
    const incoming = scopedPos.filter((po) => po.status !== 'cancelled' && po.status !== 'delivered');
    const delayed = incoming.filter(
      (po) => po.status === 'delayed' || Number(po.delay_days || 0) > 0
    );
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
  }, [scopedPos]);

  const filteredPos = useMemo(
    () =>
      scopedPos.filter((po) => {
        const isDelayed = po.status === 'delayed' || Number(po.delay_days || 0) > 0;
        if (poStatusFilter === 'delayed' && !isDelayed) return false;
        if (poStatusFilter === 'confirmed' && (po.status !== 'confirmed' || isDelayed)) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return `${po.medicine_name} ${po.facility_name} ${po.supplier_name} ${po.id}`
          .toLowerCase()
          .includes(q);
      }),
    [scopedPos, poStatusFilter, search]
  );

  const openTrackingTab = (status = 'all') => {
    setActiveTab('tracking');
    setPoStatusFilter(status);
  };

  const handleTabKeyDown = (e, current) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = current === 'recommendations' ? 'tracking' : 'recommendations';
      setActiveTab(next);
      if (next === 'recommendations') {
        recTabRef.current?.focus();
      } else {
        trackTabRef.current?.focus();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab('recommendations');
      recTabRef.current?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveTab('tracking');
      trackTabRef.current?.focus();
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Procurement Planning"
        subtitle="Order quantities calculated in INR only after prioritizing feasible inter-facility redistribution."
      />

      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#047857]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => openTrackingTab('all')}
            className="rounded border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#047857] hover:bg-emerald-100/60"
          >
            View in Purchase Order Tracking →
          </button>
        </div>
      )}

      {data && (
        <>
          {/* Procurement Planning KPI Row */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
              <p className="text-xs font-medium text-[#475569]">Recommended Orders</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">
                {data.summary.total_recommendations}
              </p>
            </div>
            <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
              <p className="text-xs font-medium text-[#475569]">Immediate Urgency</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[#DC2626]">
                {data.summary.immediate_count}
              </p>
            </div>
            <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
              <div>
                <p className="text-xs font-medium text-[#475569]">Estimated Cost (INR)</p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {formatINR(data.summary.total_estimated_cost)}
                </p>
              </div>
              <HowCalculatedToggle
                description="Net 30-day external order cost after active PO & transfer deductions."
                formula="ceil(max(0, 30d_target - usable - POs - redist) / 5) × 5 × unit_cost"
              />
            </div>
            <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
              <p className="text-xs font-medium text-[#475569]">Offset by Redistribution</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F766E]">
                {Math.round(data.summary.redistribution_savings_units)} units
              </p>
            </div>
          </div>

          {/* Incoming Purchase Order Summary Strip (Above Tabs for Immediate Visibility) */}
          <div
            aria-label="Incoming purchase order summary"
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <button
              type="button"
              onClick={() => openTrackingTab('all')}
              className={`${CARD_CLS} flex items-center justify-between p-3.5 text-left transition-colors hover:border-[#0D9488] hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                activeTab === 'tracking' && poStatusFilter === 'all'
                  ? 'ring-2 ring-[#0F766E]'
                  : ''
              }`}
            >
              <div>
                <p className="text-xs font-medium text-[#475569]">Total Incoming Orders</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F172A]">
                  {poCounts.totalIncoming}
                </p>
                <p className="mt-0.5 text-[11px] text-[#475569]">
                  {formatINR(poCounts.totalIncomingValue)} tracked in pipeline
                </p>
              </div>
              <span className="rounded-lg bg-slate-100 p-2 text-[#0F172A]">
                <Truck className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => openTrackingTab('confirmed')}
              className={`${CARD_CLS} flex items-center justify-between p-3.5 text-left transition-colors hover:border-[#047857] hover:bg-emerald-50/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                activeTab === 'tracking' && poStatusFilter === 'confirmed'
                  ? 'ring-2 ring-[#047857]'
                  : ''
              }`}
            >
              <div>
                <p className="text-xs font-medium text-[#475569]">Confirmed Orders</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-[#047857]">
                  {poCounts.confirmed}
                </p>
                <p className="mt-0.5 text-[11px] text-[#475569]">On-schedule supplier dispatch</p>
              </div>
              <span className="rounded-lg bg-emerald-50 p-2 text-[#047857]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => openTrackingTab('delayed')}
              className={`${CARD_CLS} flex items-center justify-between p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                poCounts.delayed > 0
                  ? 'border-red-200 bg-red-50/40 hover:border-[#DC2626] hover:bg-red-50/70'
                  : 'hover:border-slate-300 hover:bg-slate-50/70'
              } ${activeTab === 'tracking' && poStatusFilter === 'delayed' ? 'ring-2 ring-[#B91C1C]' : ''}`}
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold text-[#0F172A]">Delayed Orders</p>
                  {poCounts.delayed > 0 && (
                    <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                      +{poCounts.maxDelayDays}d max
                    </span>
                  )}
                </div>
                <p
                  className={`mt-1 text-xl font-semibold tabular-nums ${
                    poCounts.delayed > 0 ? 'text-[#B91C1C]' : 'text-[#0F172A]'
                  }`}
                >
                  {poCounts.delayed}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-[#B91C1C]">
                  {poCounts.delayed > 0
                    ? 'Click to filter delayed deliveries →'
                    : 'No supplier delays detected'}
                </p>
              </div>
              <span
                className={`rounded-lg p-2 ${
                  poCounts.delayed > 0
                    ? 'bg-red-100 text-[#B91C1C]'
                    : 'bg-slate-100 text-[#475569]'
                }`}
              >
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          </div>
        </>
      )}

      {/* Prominent Top View Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0]">
        <div
          role="tablist"
          aria-label="Procurement views"
          className="flex flex-wrap items-center gap-1"
        >
          <button
            ref={recTabRef}
            id="tab-procurement-recommendations"
            type="button"
            role="tab"
            aria-selected={activeTab === 'recommendations'}
            aria-controls="panel-procurement-recommendations"
            tabIndex={activeTab === 'recommendations' ? 0 : -1}
            onKeyDown={(e) => handleTabKeyDown(e, 'recommendations')}
            onClick={() => setActiveTab('recommendations')}
            className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
              activeTab === 'recommendations'
                ? 'border-[#0F766E] text-[#0F766E]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Procurement Recommendations</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] tabular-nums text-[#0F172A]">
              {filteredRecs.length}
            </span>
          </button>

          <button
            ref={trackTabRef}
            id="tab-purchase-order-tracking"
            type="button"
            role="tab"
            aria-selected={activeTab === 'tracking'}
            aria-controls="panel-purchase-order-tracking"
            tabIndex={activeTab === 'tracking' ? 0 : -1}
            onKeyDown={(e) => handleTabKeyDown(e, 'tracking')}
            onClick={() => setActiveTab('tracking')}
            className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
              activeTab === 'tracking'
                ? 'border-[#0F766E] text-[#0F766E]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Purchase Order Tracking</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] tabular-nums text-[#0F172A]">
              {scopedPos.length}
            </span>
            {poCounts.delayed > 0 && (
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#B91C1C]">
                {poCounts.delayed} Delayed
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Filter Row */}
      <div className={`${CARD_CLS} flex flex-wrap items-center gap-2.5 p-3`}>
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
            aria-hidden="true"
          />
          <label htmlFor="proc-search" className="sr-only">
            Search procurement
          </label>
          <input
            id="proc-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search medicine, facility, supplier..."
            className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
          />
        </div>
        <div>
          <label htmlFor="proc-fac" className="sr-only">
            Facility filter
          </label>
          <select
            id="proc-fac"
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
        </div>
        {activeTab === 'recommendations' ? (
          <div>
            <label htmlFor="proc-urg" className="sr-only">
              Urgency filter
            </label>
            <select
              id="proc-urg"
              value={urgency}
              onChange={(e) => setUrgency(e.target.value)}
              className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
            >
              <option value="all">All Urgencies</option>
              <option value="Immediate">Immediate</option>
              <option value="Urgent">Urgent</option>
              <option value="Planned">Planned</option>
            </select>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Order status filter">
            {[
              { id: 'all', label: `All (${scopedPos.length})` },
              { id: 'confirmed', label: `Confirmed (${poCounts.confirmed})` },
              { id: 'delayed', label: `Delayed (${poCounts.delayed})` },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPoStatusFilter(opt.id)}
                className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  poStatusFilter === opt.id
                    ? opt.id === 'delayed'
                      ? 'border-[#B91C1C] bg-red-50 text-[#B91C1C]'
                      : 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                    : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
        {hasActiveFilters && (
          <Button variant="secondary" size="sm" onClick={clearFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
      </div>

      {activeTab === 'recommendations' ? (
        <div
          id="panel-procurement-recommendations"
          role="tabpanel"
          aria-labelledby="tab-procurement-recommendations"
          className="space-y-4"
        >
          <p className="text-xs font-medium text-[#475569]">
            Recommended quantities subtract feasible inter-facility transfers first. Select{' '}
            <strong className="text-[#0F172A]">Review Procurement</strong> before simulating a
            purchase order.
          </p>

          {loading ? (
            <LoadingState message="Calculating optimal procurement quantities..." />
          ) : error ? (
            <ErrorState message={error} onRetry={loadProcurement} />
          ) : filteredRecs.length === 0 ? (
            <EmptyState
              title="No procurement orders needed"
              description="Current stock and redistributions cover 30-day demand."
            />
          ) : (
            <div className={CARD_CLS}>
          {/* Desktop Table (Fits cleanly without horizontal scroll) */}
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="sticky top-0 z-10 w-[21%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Medicine &amp; Facility
                  </th>
                  <th className="sticky top-0 z-10 w-[10%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Rec. Qty
                  </th>
                  <th className="sticky top-0 z-10 w-[10%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Est. Cost
                  </th>
                  <th className="sticky top-0 z-10 w-[6%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Lead
                  </th>
                  <th className="sticky top-0 z-10 w-[10%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Urgency
                  </th>
                  <th className="sticky top-0 z-10 w-[18%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Reason
                  </th>
                  <th className="sticky top-0 z-10 w-[25%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredRecs.map((r) => {
                  const key = `${r.facility_id}-${r.medicine_id}`;
                  const isOpen = expandedKey === key;
                  return (
                    <React.Fragment key={key}>
                      <tr className="transition-colors hover:bg-slate-50/80">
                        <td className="px-2.5 py-2.5 align-top">
                          <div className="break-words font-medium text-[#0F172A]">
                            {r.medicine_name}
                          </div>
                          <div className="break-words text-[11px] text-[#475569]">
                            {r.facility_name} · Order by {r.suggested_order_date}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-semibold text-[#0F172A]">
                          {Math.round(r.recommended_quantity)} {r.unit}
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                          {formatINR(r.estimated_cost)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                          {r.supplier_lead_time_days}d
                        </td>
                        <td className="px-2.5 py-2.5 align-top">
                          <StatusBadge status={r.urgency} />
                        </td>
                        <td className="break-words px-2.5 py-2.5 align-top text-[#475569]">
                          {r.redistribution_offset_quantity > 0
                            ? `Reduced by ${Math.round(r.redistribution_offset_quantity)} ${r.unit} via redistribution first.`
                            : `30-day replenishment above ${r.current_usable_stock} ${r.unit} usable stock.`}
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={`Review procurement for ${r.medicine_name}`}
                              onClick={() => setExpandedKey(isOpen ? null : key)}
                              className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                            >
                              Review Procurement
                            </button>
                            <Button size="sm" onClick={() => setPendingPo(r)}>
                              Simulate PO
                            </Button>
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
            {filteredRecs.map((r) => {
              const key = `${r.facility_id}-${r.medicine_id}`;
              const isOpen = expandedKey === key;
              return (
                <div key={key} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-[#0F172A]">{r.medicine_name}</p>
                      <p className="text-[#475569]">
                        {r.facility_name} · Order by {r.suggested_order_date}
                      </p>
                    </div>
                    <StatusBadge status={r.urgency} />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <span>
                      Qty:{' '}
                      <strong className="tabular-nums">
                        {Math.round(r.recommended_quantity)} {r.unit}
                      </strong>
                    </span>
                    <span className="text-right tabular-nums">
                      Est.: <strong>{formatINR(r.estimated_cost)}</strong>
                    </span>
                  </div>
                  <p className="text-[#475569]">
                    {r.redistribution_offset_quantity > 0
                      ? `Reduced by ${Math.round(r.redistribution_offset_quantity)} ${r.unit} via redistribution first.`
                      : `30-day replenishment above ${r.current_usable_stock} ${r.unit} usable stock.`}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`Review procurement for ${r.medicine_name}`}
                      onClick={() => setExpandedKey(isOpen ? null : key)}
                      className="text-[11px] font-medium text-[#0F766E] hover:underline"
                    >
                      Review Procurement
                    </button>
                    <Button variant="secondary" size="sm" onClick={() => setPendingPo(r)}>
                      Simulate PO
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
        </div>
      ) : (
        <section
          id="panel-purchase-order-tracking"
          role="tabpanel"
          aria-labelledby="tab-purchase-order-tracking"
          className="space-y-3.5"
        >
          {poCounts.delayed > 0 && (
            <div
              aria-label="Delivery delay warning"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3.5 py-2.5 text-xs text-[#991B1B]"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <span>
                  <strong>{poCounts.delayed}</strong> delayed incoming purchase order
                  {poCounts.delayed === 1 ? '' : 's'} detected (up to{' '}
                  <strong>+{poCounts.maxDelayDays} days</strong> supplier delay). Forecasted
                  shortfalls automatically account for revised delivery dates.
                </span>
              </div>
              {poStatusFilter !== 'delayed' && (
                <button
                  type="button"
                  onClick={() => setPoStatusFilter('delayed')}
                  className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B91C1C] hover:bg-red-50"
                >
                  Show Delayed Only
                </button>
              )}
            </div>
          )}

          {loading ? (
            <LoadingState message="Loading tracked purchase orders..." />
          ) : error ? (
            <ErrorState message={error} onRetry={loadProcurement} />
          ) : filteredPos.length === 0 ? (
            <EmptyState
              title="No matching purchase orders"
              description="No incoming or simulated purchase orders match the current filters."
              action={
                hasActiveFilters ? (
                  <Button size="sm" variant="secondary" onClick={clearFilters}>
                    Clear Filters
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className={`${CARD_CLS} p-4`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  Tracked Incoming &amp; Simulated Purchase Orders
                </h2>
                <span className="text-[11px] text-[#475569] tabular-nums">
                  Showing {filteredPos.length} of {scopedPos.length} orders
                </span>
              </div>
              <div className="hidden md:block">
                <table className="w-full table-fixed text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                      <th className="w-[18%] py-2 pr-2.5">Medicine</th>
                      <th className="w-[17%] px-2.5 py-2">Facility</th>
                      <th className="w-[17%] px-2.5 py-2">Supplier</th>
                      <th className="w-[11%] px-2.5 py-2 text-right">Qty</th>
                      <th className="w-[11%] px-2.5 py-2 text-right">Total (INR)</th>
                      <th className="w-[15%] px-2.5 py-2">Delivery</th>
                      <th className="w-[11%] px-2.5 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {filteredPos.map((po) => {
                      const isDelayed = po.status === 'delayed' || Number(po.delay_days || 0) > 0;
                      return (
                        <tr
                          key={po.id}
                          className={`transition-colors ${
                            isDelayed
                              ? 'bg-red-50/35 hover:bg-red-50/60'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="break-words py-2.5 pr-2.5 font-medium text-[#0F172A]">
                            <div>{po.medicine_name}</div>
                            {po.is_simulated ? (
                              <span className="text-[10px] font-normal text-[#475569]">
                                Simulated PO
                              </span>
                            ) : null}
                          </td>
                          <td className="break-words px-2.5 py-2.5">{po.facility_name}</td>
                          <td className="break-words px-2.5 py-2.5 text-[#475569]">
                            {po.supplier_name}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            {po.quantity} {po.unit}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums font-medium text-[#0F172A]">
                            {formatINR(po.total_cost)}
                          </td>
                          <td className="px-2.5 py-2.5 tabular-nums">
                            <div className="inline-flex items-center gap-1 text-[#0F172A]">
                              <Clock className="h-3 w-3 shrink-0 text-[#475569]" aria-hidden="true" />
                              <span>{po.expected_delivery_date}</span>
                            </div>
                            {Number(po.delay_days || 0) > 0 && (
                              <div className="mt-0.5">
                                <span className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                                  +{po.delay_days}d delay
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5">
                            <StatusBadge status={isDelayed ? 'delayed' : po.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="divide-y divide-[#E2E8F0] md:hidden">
                {filteredPos.map((po) => {
                  const isDelayed = po.status === 'delayed' || Number(po.delay_days || 0) > 0;
                  return (
                    <div
                      key={po.id}
                      className={`space-y-1.5 py-3 text-xs ${
                        isDelayed ? 'rounded-md bg-red-50/40 px-2.5' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-[#0F172A]">{po.medicine_name}</span>
                        <StatusBadge status={isDelayed ? 'delayed' : po.status} />
                      </div>
                      <p className="text-[#475569]">
                        {po.facility_name} · {po.supplier_name}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                        <span>
                          {po.quantity} {po.unit} · <strong>{formatINR(po.total_cost)}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span>{po.expected_delivery_date}</span>
                          {Number(po.delay_days || 0) > 0 && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                              +{po.delay_days}d delay
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {(() => {
        const detailRec = expandedKey
          ? filteredRecs.find((r) => `${r.facility_id}-${r.medicine_id}` === expandedKey) || null
          : null;
        return (
          <DetailModal
            open={Boolean(detailRec)}
            onOpenChange={(open) => !open && setExpandedKey(null)}
            title={detailRec ? `Procurement Plan — ${detailRec.medicine_name}` : ''}
            subtitle={
              detailRec
                ? `${detailRec.facility_name} · Order by ${detailRec.suggested_order_date} · Lead time ${detailRec.supplier_lead_time_days}d`
                : ''
            }
            headerBadge={detailRec ? <StatusBadge status={detailRec.urgency} /> : null}
            closeLabel="Close procurement details modal"
            footer={
              detailRec && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Button
                      size="sm"
                      onClick={() => {
                        setExpandedKey(null);
                        setPendingPo(detailRec);
                      }}
                    >
                      Simulate PO
                    </Button>
                    <Link
                      to={`/stockouts?facilityId=${detailRec.facility_id}&medicineId=${detailRec.medicine_id}`}
                      className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#0F766E] hover:bg-teal-50"
                    >
                      View Stockout Prediction →
                    </Link>
                    <Link
                      to={`/redistribution?recipientFacilityId=${detailRec.facility_id}&medicineId=${detailRec.medicine_id}`}
                      className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#2563EB] hover:bg-blue-50"
                    >
                      Check Redistribution Offsets →
                    </Link>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => setExpandedKey(null)}>
                    Close
                  </Button>
                </div>
              )
            }
          >
            {detailRec && (
              <div className="space-y-3.5 text-xs">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Recommended Order</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                      {Math.round(detailRec.recommended_quantity)} {detailRec.unit}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Estimated Cost</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F766E]">
                      {formatINR(detailRec.estimated_cost)}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Usable Stock</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                      {detailRec.current_usable_stock} {detailRec.unit}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Redistribution Offset</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#2563EB]">
                      {Math.round(detailRec.redistribution_offset_quantity || 0)} {detailRec.unit}
                    </p>
                  </div>
                </div>

                <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[#475569]">
                  <p className="font-semibold text-[#0F172A]">Full Rationale</p>
                  <p className="mt-1 leading-relaxed">{detailRec.rationale}</p>
                  <div className="mt-2.5 flex flex-wrap gap-3 text-[11px]">
                    <Link
                      to={`/inventory?facilityId=${detailRec.facility_id}&medicineId=${detailRec.medicine_id}`}
                      className="font-medium text-[#0F766E] hover:underline"
                    >
                      View Facility Inventory →
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </DetailModal>
        );
      })()}

      <ConfirmDialog
        open={Boolean(pendingPo)}
        onOpenChange={(open) => !open && setPendingPo(null)}
        title="Confirm Simulated Purchase Order"
        description={
          pendingPo
            ? `Creates a simulated order for ${Math.round(pendingPo.recommended_quantity)} ${pendingPo.unit} of ${pendingPo.medicine_name} at ${pendingPo.facility_name} (${formatINR(pendingPo.estimated_cost)}). No external supplier is contacted.`
            : ''
        }
        confirmLabel="Create Simulated PO"
        busy={busy}
        onConfirm={handleConfirmPo}
      />
    </div>
  );
}
