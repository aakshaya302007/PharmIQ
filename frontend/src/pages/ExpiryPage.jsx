import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { ExpiryBatchesTable } from '../components/expiry/ExpiryBatchesTable';
import { ExpiryBatchModal } from '../components/expiry/ExpiryBatchModal';
import { ExpirySummaryAndFilters } from '../components/expiry/ExpirySummaryAndFilters';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

/**
 * Expiry Intelligence page tracking FEFO batch risk, potential wastage, and redistribution eligibility.
 */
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
    if (!urlFac) setFacilityFilter(selectedFacility);
  }, [selectedFacility, urlFac]);

  useEffect(() => {
    if (urlBatch) setExpandedId(urlBatch);
  }, [urlBatch]);

  const loadExpiry = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api.getExpiry({ window_days: windowDays, facility_id: facilityFilter }));
    } catch (err) {
      setError(err.message || 'Failed to load expiry intelligence');
    } finally {
      setLoading(false);
    }
  }, [windowDays, facilityFilter]);

  useEffect(() => {
    if (!sessionLoading) loadExpiry();
  }, [loadExpiry, refreshTick, sessionLoading]);

  const allBatches = useMemo(() => data?.batches || [], [data]);
  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allBatches.filter((b) => {
      if (urlMed && b.medicine_id !== urlMed) return false;
      if (riskFilter !== 'all' && b.expiry_risk !== riskFilter) return false;
      if (eligFilter === 'eligible' && !b.redistribution_eligible) return false;
      if (eligFilter === 'ineligible' && b.redistribution_eligible) return false;
      if (!q) return true;
      const hay =
        `${b.medicine_name} ${b.medicine_code} ${b.strength} ${b.formulation} ${b.batch_number} ${b.batch_id} ${b.facility_name} ${b.facility_code} ${b.eligibility_status}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allBatches, urlMed, riskFilter, eligFilter, search]);

  const selectedBatch = useMemo(
    () => (expandedId ? allBatches.find((b) => b.batch_id === expandedId) || null : null),
    [allBatches, expandedId]
  );

  const hasActiveFilters = useMemo(
    () =>
      [
        Boolean(urlMed),
        Boolean(urlBatch),
        facilityFilter !== 'all',
        riskFilter !== 'all',
        eligFilter !== 'all',
        search.trim() !== '',
      ].some(Boolean),
    [urlMed, urlBatch, facilityFilter, riskFilter, eligFilter, search]
  );

  const clearFilters = () => {
    setFacilityFilter('all');
    setRiskFilter('all');
    setEligFilter('all');
    setSearch('');
    setExpandedId(null);
    if (urlFac || urlBatch || urlMed) setSearchParams({});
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

      <ExpirySummaryAndFilters
        summary={data?.summary}
        search={search}
        onSearchChange={setSearch}
        riskFilter={riskFilter}
        onRiskChange={setRiskFilter}
        eligFilter={eligFilter}
        onEligChange={setEligFilter}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
        filteredCount={filteredBatches.length}
        totalCount={allBatches.length}
      />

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
        <ExpiryBatchesTable
          batches={filteredBatches}
          windowDays={windowDays}
          expandedId={expandedId}
          onToggleExpand={setExpandedId}
        />
      )}

      <ExpiryBatchModal selectedBatch={selectedBatch} onClose={() => setExpandedId(null)} />
    </div>
  );
}
