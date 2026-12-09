import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { StockoutDetailModal } from '../components/stockouts/StockoutDetailModal';
import { StockoutsFiltersSection } from '../components/stockouts/StockoutsFiltersSection';
import { StockoutsTable } from '../components/stockouts/StockoutsTable';
import { StatusBadge } from '../components/ui/Badge';
import { DemandForecastLineChart } from '../components/ui/DemandForecastLineChart';
import { HowCalculatedToggle } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

function selectActivePredictionItem(items, prev, urlMed, urlFac) {
  if (!items || items.length === 0) return { nextItem: null, urlMatchKey: null };
  const urlMatch =
    urlMed && items.find((i) => i.medicine_id === urlMed && (!urlFac || i.facility_id === urlFac));
  if (urlMatch) {
    return { nextItem: urlMatch, urlMatchKey: `${urlMatch.facility_id}-${urlMatch.medicine_id}` };
  }
  if (!prev) return { nextItem: items[0], urlMatchKey: null };
  const same = items.find(
    (i) => i.facility_id === prev.facility_id && i.medicine_id === prev.medicine_id
  );
  return { nextItem: same || items[0], urlMatchKey: null };
}

function StockoutsChartCard({ selectedItem, horizon, chartExpanded, onToggleChart }) {
  if (!selectedItem) return null;

  return (
    <section className={`${CARD_CLS} min-w-0 p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            {selectedItem.medicine_name} ({selectedItem.strength}) — {selectedItem.facility_name}
          </h2>
          <p className="text-xs text-[#475569]">
            Model: {selectedItem.model_used.replace(/_/g, ' ')} · Daily Est.:{' '}
            {selectedItem.predicted_daily_demand} {selectedItem.unit}/day (80% range:{' '}
            {selectedItem.daily_demand_lower}–{selectedItem.daily_demand_upper}) · Holdout MAE:{' '}
            {selectedItem.validation_mae ?? 'N/A'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StatusBadge status={selectedItem.risk_level} />
          <button
            type="button"
            aria-expanded={chartExpanded}
            aria-controls="selected-prediction-chart"
            onClick={onToggleChart}
            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
          >
            {chartExpanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Collapse Chart</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show Chart</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div
        id="selected-prediction-chart"
        hidden={!chartExpanded}
        className={chartExpanded ? 'mt-2.5' : ''}
      >
        {chartExpanded && (
          <DemandForecastLineChart
            data={selectedItem.chart_series}
            historicalName={`Historical (${selectedItem.unit}/day)`}
            forecastName={`Predicted (${selectedItem.unit}/day)`}
            yAxisWidth={44}
          />
        )}
      </div>
      <HowCalculatedToggle
        description={`Daily consumption trend & ${horizon}-day depletion projection for ${selectedItem.medicine_name} at ${selectedItem.facility_name}.`}
        dataSource="Session 120-day consumption ledger + non-expired usable batches + incoming POs"
        formula={`Model: ${selectedItem.model_used} (holdout MAE ${selectedItem.validation_mae ?? 'N/A'} vs. baseline ${selectedItem.baseline_mae ?? 'N/A'}). Shortfall = max(0, ceil(daily_demand × ${horizon} - usable - incoming_POs)).`}
        forecastPeriod={`${horizon}-day horizon`}
        unit={`${selectedItem.unit}/day`}
        thresholds="Critical <= 4.0d or shortage <= 7.0d | High <= 7.0d or < safety | Moderate <= 14.0d or < reorder | Low > 14.0d"
      />
    </section>
  );
}

/**
 * Stockout Predictions workspace displaying time-series ML forecasts, risk summary tiers, and drilldowns.
 */
export function StockoutsPage() {
  const { selectedFacility, facilities, refreshTick, loading: sessionLoading } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlFac = searchParams.get('facilityId');
  const urlMed = searchParams.get('medicineId');
  const urlRisk = searchParams.get('riskLevel');
  const urlSearch = searchParams.get('search') || '';

  const [facilityFilter, setFacilityFilter] = useState(urlFac || selectedFacility);
  const [horizon, setHorizon] = useState(14);
  const [riskFilter, setRiskFilter] = useState(urlRisk || 'all');
  const [sortBy, setSortBy] = useState('risk');
  const [search, setSearch] = useState(urlSearch);
  const [page, setPage] = useState(1);

  const [data, setData] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [chartExpanded, setChartExpanded] = useState(true);
  const [expandedKey, setExpandedKey] = useState(urlFac && urlMed ? `${urlFac}-${urlMed}` : null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const latestReqRef = useRef(0);

  useEffect(() => {
    if (!urlFac) {
      setFacilityFilter(selectedFacility);
      setPage(1);
    }
  }, [selectedFacility, urlFac]);

  useEffect(() => {
    if (urlRisk) setRiskFilter(urlRisk);
    if (urlFac) setFacilityFilter(urlFac);
    if (urlSearch) setSearch(urlSearch);
  }, [urlRisk, urlFac, urlSearch]);

  const loadStockouts = useCallback(async () => {
    const reqId = ++latestReqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await api.getStockouts({
        horizon,
        facility_id: facilityFilter,
        medicine_id: urlMed || undefined,
        risk_level: riskFilter,
        search,
        sort_by: sortBy,
        page,
        page_size: 15,
      });
      if (reqId !== latestReqRef.current) return;
      setData(res);
      setSelectedItem((prev) => {
        const { nextItem, urlMatchKey } = selectActivePredictionItem(res.items, prev, urlMed, urlFac);
        if (urlMatchKey) setExpandedKey(urlMatchKey);
        return nextItem;
      });
    } catch (err) {
      if (reqId === latestReqRef.current) {
        setError(err.message || 'Failed to compute stockout predictions');
      }
    } finally {
      if (reqId === latestReqRef.current) setLoading(false);
    }
  }, [horizon, facilityFilter, riskFilter, search, sortBy, page, urlMed, urlFac]);

  const clearFilters = () => {
    setFacilityFilter('all');
    setRiskFilter('all');
    setSearch('');
    setSortBy('risk');
    setPage(1);
    setExpandedKey(null);
    if (urlFac || urlMed || urlRisk || urlSearch) setSearchParams({});
  };

  const hasActiveFilters = useMemo(
    () =>
      [Boolean(urlMed), facilityFilter !== 'all', riskFilter !== 'all', search.trim() !== ''].some(
        Boolean
      ),
    [urlMed, facilityFilter, riskFilter, search]
  );

  useEffect(() => {
    if (!sessionLoading) loadStockouts();
  }, [loadStockouts, refreshTick, sessionLoading]);

  const detailRow = useMemo(
    () =>
      expandedKey
        ? (data?.items || []).find((r) => `${r.facility_id}-${r.medicine_id}` === expandedKey) || null
        : null,
    [data?.items, expandedKey]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stockout Predictions"
        subtitle="scikit-learn Ridge vs. 14-day moving average validated on time-ordered consumption data."
        actions={
          <div
            className="inline-flex rounded-md border border-[#E2E8F0] bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            role="group"
            aria-label="Forecast horizon"
          >
            {[7, 14, 30].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setHorizon(h);
                  setPage(1);
                }}
                className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                  horizon === h ? 'bg-[#0F766E] text-white' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {h}-Day
              </button>
            ))}
          </div>
        }
      />

      <StockoutsFiltersSection
        data={data}
        riskFilter={riskFilter}
        onRiskClick={(nextRisk) => {
          setRiskFilter(nextRisk);
          setPage(1);
        }}
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        facilityFilter={facilityFilter}
        onFacilityChange={(val) => {
          setFacilityFilter(val);
          setPage(1);
        }}
        facilities={facilities}
        onRiskSelectChange={(val) => {
          setRiskFilter(val);
          setPage(1);
        }}
        sortBy={sortBy}
        onSortChange={(val) => {
          setSortBy(val);
          setPage(1);
        }}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
      />

      {loading ? (
        <LoadingState message="Running stockout forecasting models..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadStockouts} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          <StockoutsChartCard
            selectedItem={selectedItem}
            horizon={horizon}
            chartExpanded={chartExpanded}
            onToggleChart={() => setChartExpanded((prev) => !prev)}
          />

          <p className="text-xs font-medium text-[#475569]">
            Click <strong className="text-[#0F172A]">View Prediction</strong> to inspect trend
            forecasts and methodology evidence, or{' '}
            <strong className="text-[#0F172A]">Explore Solutions</strong> for urgent risks.
          </p>

          <StockoutsTable
            data={data}
            selectedItem={selectedItem}
            onSelectItem={setSelectedItem}
            expandedKey={expandedKey}
            onToggleExpand={setExpandedKey}
            page={page}
            onPageChange={setPage}
          />

          <StockoutDetailModal
            detailRow={detailRow}
            horizon={horizon}
            onClose={() => setExpandedKey(null)}
          />
        </>
      )}
    </div>
  );
}
