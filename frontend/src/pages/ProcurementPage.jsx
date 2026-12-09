import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { formatINR } from '../utils/format';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { PageHeader } from '../components/ui/PageHeader';
import { ProcurementControlsBar } from '../components/procurement/ProcurementControlsBar';
import { ProcurementDetailModal } from '../components/procurement/ProcurementDetailModal';
import { ProcurementRecommendationsPanel } from '../components/procurement/ProcurementRecommendationsPanel';
import { ProcurementSummarySection } from '../components/procurement/ProcurementSummarySection';
import { PurchaseOrderTrackingPanel } from '../components/procurement/PurchaseOrderTrackingPanel';
import {
  computePoCounts,
  filterPurchaseOrders,
  filterRecommendations,
} from '../components/procurement/procurementConfig';

/**
 * Procurement Planning workspace coordinating 30-day order recommendations and incoming PO tracking.
 */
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
    if (!urlFac) setFacilityFilter(selectedFacility);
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

  const hasActiveFilters = useMemo(
    () =>
      [
        Boolean(urlMed),
        facilityFilter !== 'all',
        urgency !== 'all',
        poStatusFilter !== 'all',
        search.trim() !== '',
      ].some(Boolean),
    [urlMed, facilityFilter, urgency, poStatusFilter, search]
  );

  useEffect(() => {
    if (!sessionLoading) loadProcurement();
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
    () => filterRecommendations(data?.recommendations || [], search),
    [data?.recommendations, search]
  );

  const scopedPos = useMemo(
    () =>
      (data?.purchase_orders || []).filter((po) => {
        if (facilityFilter !== 'all' && po.facility_id !== facilityFilter) return false;
        if (urlMed && po.medicine_id !== urlMed) return false;
        return true;
      }),
    [data?.purchase_orders, facilityFilter, urlMed]
  );

  const poCounts = useMemo(() => computePoCounts(scopedPos), [scopedPos]);

  const filteredPos = useMemo(
    () => filterPurchaseOrders(scopedPos, poStatusFilter, search),
    [scopedPos, poStatusFilter, search]
  );

  const openTrackingTab = (status = 'all') => {
    setActiveTab('tracking');
    setPoStatusFilter(status);
  };

  const handleTabKeyDown = (e, current) => {
    const keyMap = {
      ArrowRight: current === 'recommendations' ? 'tracking' : 'recommendations',
      ArrowLeft: current === 'recommendations' ? 'tracking' : 'recommendations',
      Home: 'recommendations',
      End: 'tracking',
    };
    const next = keyMap[e.key];
    if (!next) return;
    e.preventDefault();
    setActiveTab(next);
    (next === 'recommendations' ? recTabRef : trackTabRef).current?.focus();
  };

  const detailRec = useMemo(
    () =>
      expandedKey
        ? filteredRecs.find((r) => `${r.facility_id}-${r.medicine_id}` === expandedKey) || null
        : null,
    [expandedKey, filteredRecs]
  );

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
        <ProcurementSummarySection
          summary={data.summary}
          poCounts={poCounts}
          activeTab={activeTab}
          poStatusFilter={poStatusFilter}
          onOpenTrackingTab={openTrackingTab}
        />
      )}

      <ProcurementControlsBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onTabKeyDown={handleTabKeyDown}
        recTabRef={recTabRef}
        trackTabRef={trackTabRef}
        recCount={filteredRecs.length}
        scopedPosCount={scopedPos.length}
        delayedCount={poCounts.delayed}
        confirmedCount={poCounts.confirmed}
        search={search}
        onSearchChange={setSearch}
        facilityFilter={facilityFilter}
        onFacilityChange={setFacilityFilter}
        facilities={facilities}
        urgency={urgency}
        onUrgencyChange={setUrgency}
        poStatusFilter={poStatusFilter}
        onPoStatusChange={setPoStatusFilter}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
      />

      {activeTab === 'recommendations' ? (
        <ProcurementRecommendationsPanel
          loading={loading}
          error={error}
          onRetry={loadProcurement}
          filteredRecs={filteredRecs}
          expandedKey={expandedKey}
          onToggleExpand={setExpandedKey}
          onSelectPendingPo={setPendingPo}
        />
      ) : (
        <PurchaseOrderTrackingPanel
          loading={loading}
          error={error}
          onRetry={loadProcurement}
          filteredPos={filteredPos}
          scopedPosCount={scopedPos.length}
          poCounts={poCounts}
          poStatusFilter={poStatusFilter}
          onShowDelayedOnly={() => setPoStatusFilter('delayed')}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
        />
      )}

      <ProcurementDetailModal
        detailRec={detailRec}
        onClose={() => setExpandedKey(null)}
        onSimulatePo={(rec) => {
          setExpandedKey(null);
          setPendingPo(rec);
        }}
      />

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
