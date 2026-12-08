import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RotateCcw, Search } from 'lucide-react';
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
  const [data, setData] = useState(null);
  const [expandedKey, setExpandedKey] = useState(urlFac && urlMed ? `${urlFac}-${urlMed}` : null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingPo, setPendingPo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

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
    setSearch('');
    setExpandedKey(null);
    if (urlFac || urlMed) {
      setSearchParams({});
    }
  };
  const hasActiveFilters =
    Boolean(urlMed) || facilityFilter !== 'all' || urgency !== 'all' || search.trim() !== '';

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

  const filteredRecs = (data?.recommendations || []).filter((r) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return `${r.medicine_name} ${r.facility_name} ${r.supplier_name}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Procurement Planning"
        subtitle="Order quantities calculated in INR only after prioritizing feasible inter-facility redistribution."
      />

      {notice && (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#047857]"
        >
          {notice}
        </div>
      )}

      {data && (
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
      )}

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
        {hasActiveFilters && (
          <Button variant="secondary" size="sm" onClick={clearFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
      </div>

      <p className="text-xs font-medium text-[#475569]">
        Recommended quantities subtract feasible inter-facility transfers first. Select{' '}
        <strong className="text-[#0F172A]">Review Procurement</strong> before simulating a purchase
        order.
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

      {/* Existing Confirmed / Delayed Purchase Orders */}
      {data?.purchase_orders?.length > 0 && (
        <section className={`${CARD_CLS} p-4`}>
          <h2 className="mb-3 text-sm font-semibold text-[#0F172A]">
            Tracked Incoming &amp; Simulated Purchase Orders
          </h2>
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="w-[18%] py-2 pr-2.5">Medicine</th>
                  <th className="w-[18%] px-2.5 py-2">Facility</th>
                  <th className="w-[18%] px-2.5 py-2">Supplier</th>
                  <th className="w-[12%] px-2.5 py-2 text-right">Qty</th>
                  <th className="w-[11%] px-2.5 py-2 text-right">Total (INR)</th>
                  <th className="w-[13%] px-2.5 py-2">Delivery</th>
                  <th className="w-[10%] px-2.5 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {data.purchase_orders.map((po) => (
                  <tr key={po.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="break-words py-2 pr-2.5 font-medium">{po.medicine_name}</td>
                    <td className="break-words px-2.5 py-2">{po.facility_name}</td>
                    <td className="break-words px-2.5 py-2 text-[#475569]">{po.supplier_name}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">
                      {po.quantity} {po.unit}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums">
                      {formatINR(po.total_cost)}
                    </td>
                    <td className="px-2.5 py-2 tabular-nums">
                      {po.expected_delivery_date}
                      {po.delay_days > 0 && (
                        <span className="ml-1 font-medium text-[#DC2626]">(+{po.delay_days}d)</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 font-medium capitalize">{po.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {data.purchase_orders.map((po) => (
              <div key={po.id} className="space-y-1 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#0F172A]">{po.medicine_name}</span>
                  <span className="font-medium capitalize text-[#0F766E]">{po.status}</span>
                </div>
                <p className="text-[#475569]">
                  {po.facility_name} · {po.supplier_name}
                </p>
                <div className="flex justify-between tabular-nums">
                  <span>
                    {po.quantity} {po.unit} · {formatINR(po.total_cost)}
                  </span>
                  <span>{po.expected_delivery_date}</span>
                </div>
              </div>
            ))}
          </div>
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
