import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronUp, RotateCcw, Search } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { DetailModal } from '../components/ui/DetailModal';
import { HowCalculatedToggle } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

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
      if (res.items && res.items.length > 0) {
        const urlMatch =
          urlMed &&
          res.items.find((i) => i.medicine_id === urlMed && (!urlFac || i.facility_id === urlFac));
        setSelectedItem((prev) => {
          if (urlMatch) return urlMatch;
          if (!prev) return res.items[0];
          const same = res.items.find(
            (i) => i.facility_id === prev.facility_id && i.medicine_id === prev.medicine_id
          );
          return same || res.items[0];
        });
        if (urlMatch) {
          setExpandedKey(`${urlMatch.facility_id}-${urlMatch.medicine_id}`);
        }
      } else {
        setSelectedItem(null);
      }
    } catch (err) {
      if (reqId === latestReqRef.current) {
        setError(err.message || 'Failed to compute stockout predictions');
      }
    } finally {
      if (reqId === latestReqRef.current) {
        setLoading(false);
      }
    }
  }, [horizon, facilityFilter, riskFilter, search, sortBy, page, urlMed, urlFac]);

  const clearFilters = () => {
    setFacilityFilter('all');
    setRiskFilter('all');
    setSearch('');
    setSortBy('risk');
    setPage(1);
    setExpandedKey(null);
    if (urlFac || urlMed || urlRisk || urlSearch) {
      setSearchParams({});
    }
  };

  const hasActiveFilters =
    Boolean(urlMed) || facilityFilter !== 'all' || riskFilter !== 'all' || search.trim() !== '';

  useEffect(() => {
    if (!sessionLoading) {
      loadStockouts();
    }
  }, [loadStockouts, refreshTick, sessionLoading]);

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

      {/* Compact Clickable Risk Summary Cards */}
      {data && (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          {[
            {
              risk: 'Critical',
              label: 'Critical Risk',
              val: data.summary.critical_count,
              color: 'text-[#B91C1C]',
            },
            {
              risk: 'High',
              label: 'High Risk',
              val: data.summary.high_count,
              color: 'text-[#C2410C]',
            },
            {
              risk: 'Moderate',
              label: 'Moderate Risk',
              val: data.summary.moderate_count,
              color: 'text-[#B45309]',
            },
            {
              risk: 'Low',
              label: 'Low Risk',
              val: data.summary.low_count,
              color: 'text-[#047857]',
            },
          ].map((c) => {
            const active = riskFilter === c.risk;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  setRiskFilter(active ? 'all' : c.risk);
                  setPage(1);
                }}
                className={`${CARD_CLS} flex flex-col justify-between px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                  active ? 'ring-2 ring-[#0F766E]' : ''
                }`}
              >
                <p className="text-xs font-medium text-[#475569]">{c.label}</p>
                <p className={`mt-1 text-xl font-semibold tabular-nums ${c.color}`}>{c.val}</p>
              </button>
            );
          })}
        </div>
      )}

      {/* Filter & Sort Bar */}
      <div className={`${CARD_CLS} flex flex-wrap items-center gap-2.5 p-3`}>
        <div className="relative min-w-[190px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
            aria-hidden="true"
          />
          <label htmlFor="stk-search" className="sr-only">
            Search predictions
          </label>
          <input
            id="stk-search"
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search medicine, code, formulation, or facility..."
            className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
          />
        </div>
        <div>
          <label htmlFor="stk-fac" className="sr-only">
            Facility filter
          </label>
          <select
            id="stk-fac"
            value={facilityFilter}
            onChange={(e) => {
              setFacilityFilter(e.target.value);
              setPage(1);
            }}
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
          <label htmlFor="stk-risk" className="sr-only">
            Risk filter
          </label>
          <select
            id="stk-risk"
            value={riskFilter}
            onChange={(e) => {
              setRiskFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
          >
            <option value="all">All Risk Levels</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Moderate">Moderate</option>
            <option value="Low">Low</option>
          </select>
        </div>
        <div>
          <label htmlFor="stk-sort" className="sr-only">
            Sort predictions
          </label>
          <select
            id="stk-sort"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
          >
            <option value="risk">Sort: Risk Priority</option>
            <option value="shortage">Sort: Largest Shortage</option>
            <option value="demand">Sort: Highest Demand</option>
            <option value="medicine">Sort: Medicine Name</option>
          </select>
        </div>
        {hasActiveFilters && (
          <Button variant="secondary" size="sm" onClick={clearFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
      </div>

      {loading ? (
        <LoadingState message="Running stockout forecasting models..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadStockouts} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          {/* Selected Medicine Consumption & Forecast Chart */}
          {selectedItem && (
            <section className={`${CARD_CLS} min-w-0 p-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {selectedItem.medicine_name} ({selectedItem.strength}) —{' '}
                    {selectedItem.facility_name}
                  </h2>
                  <p className="text-xs text-[#475569]">
                    Model: {selectedItem.model_used.replace(/_/g, ' ')} · Daily Est.:{' '}
                    {selectedItem.predicted_daily_demand} {selectedItem.unit}/day (80% range:{' '}
                    {selectedItem.daily_demand_lower}–{selectedItem.daily_demand_upper}) · Holdout
                    MAE: {selectedItem.validation_mae ?? 'N/A'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge status={selectedItem.risk_level} />
                  <button
                    type="button"
                    aria-expanded={chartExpanded}
                    aria-controls="selected-prediction-chart"
                    onClick={() => setChartExpanded((prev) => !prev)}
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
                  <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={selectedItem.chart_series}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickFormatter={(v) => v.slice(5)}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={false}
                      width={44}
                    />
                    <Tooltip
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '6px',
                        borderColor: '#E2E8F0',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                    <Line
                      type="monotone"
                      dataKey="historical"
                      name={`Historical (${selectedItem.unit}/day)`}
                      stroke="#0D9488"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="forecast"
                      name={`Predicted (${selectedItem.unit}/day)`}
                      stroke="#2563EB"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={false}
                      isAnimationActive={false}
                      connectNulls
                    />
                  </LineChart>
                </ResponsiveContainer>
                  </div>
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
          )}

          <p className="text-xs font-medium text-[#475569]">
            Click <strong className="text-[#0F172A]">View Prediction</strong> to inspect trend
            forecasts and methodology evidence, or{' '}
            <strong className="text-[#0F172A]">Explore Solutions</strong> for urgent risks.
          </p>

          {/* Predictions Table */}
          <div className={CARD_CLS}>
            <div className="hidden md:block">
              <table className="w-full table-fixed text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                    <th className="sticky top-0 z-10 w-[22%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                      Medicine &amp; Facility
                    </th>
                    <th className="sticky top-0 z-10 w-[11%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                      Usable Stock
                    </th>
                    <th className="sticky top-0 z-10 w-[9%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                      Daily Est.
                    </th>
                    <th className="sticky top-0 z-10 w-[8%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                      Days Left
                    </th>
                    <th className="sticky top-0 z-10 w-[11%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                      Shortfall
                    </th>
                    <th className="sticky top-0 z-10 w-[10%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                      Risk
                    </th>
                    <th className="sticky top-0 z-10 w-[29%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {data.items.map((row) => {
                    const rowKey = `${row.facility_id}-${row.medicine_id}`;
                    const isOpen = expandedKey === rowKey;
                    const isSelected =
                      selectedItem?.facility_id === row.facility_id &&
                      selectedItem?.medicine_id === row.medicine_id;

                    return (
                      <React.Fragment key={rowKey}>
                        <tr
                          onClick={() => setSelectedItem(row)}
                          className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                            isSelected ? 'bg-teal-50/50' : ''
                          }`}
                        >
                          <td className="px-2.5 py-2.5 align-top">
                            <div className="break-words font-medium text-[#0F172A]">
                              {row.medicine_name}
                            </div>
                            <div className="break-words text-[11px] text-[#475569]">
                              {row.facility_name} ({row.facility_code})
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium">
                            {row.usable_stock} {row.unit}
                          </td>
                          <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                            {row.predicted_daily_demand}/d
                          </td>
                          <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-semibold">
                            {row.days_until_stockout !== null
                              ? `${row.days_until_stockout}d`
                              : row.data_quality === 'insufficient'
                                ? 'Insuff. data'
                                : 'No demand'}
                          </td>
                          <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                            {row.actionable_shortage_units > 0
                              ? `${row.actionable_shortage_units} ${row.unit}`
                              : '0'}
                          </td>
                          <td className="px-2.5 py-2.5 align-top">
                            <StatusBadge status={row.risk_level} />
                          </td>
                          <td
                            className="px-2.5 py-2.5 text-right align-top"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex flex-col items-end gap-1.5">
                              <span className="break-words text-[11px] text-[#475569]">
                                {row.recommended_action}
                              </span>
                              <div className="flex flex-wrap justify-end gap-1.5">
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  aria-label={`View prediction for ${row.medicine_name} at ${row.facility_name}`}
                                  onClick={() => {
                                    setSelectedItem(row);
                                    setExpandedKey(isOpen ? null : rowKey);
                                  }}
                                  className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                                >
                                  View Prediction
                                </button>
                                {row.risk_level in { Critical: 1, High: 1 } && (
                                  <Link
                                    to={`/redistribution?recipientFacilityId=${encodeURIComponent(row.facility_id)}&medicineId=${encodeURIComponent(row.medicine_id)}`}
                                    className="inline-flex h-7 items-center rounded-md border border-[#0F766E] bg-[#0F766E] px-2 text-[11px] font-medium text-white transition-colors hover:bg-[#115E59]"
                                  >
                                    Explore Solutions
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
              {data.items.map((row) => {
                const rowKey = `${row.facility_id}-${row.medicine_id}`;
                const isOpen = expandedKey === rowKey;
                return (
                  <div
                    key={rowKey}
                    onClick={() => setSelectedItem(row)}
                    className="space-y-2 p-3.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-[#0F172A]">{row.medicine_name}</p>
                        <p className="text-[#475569]">
                          {row.facility_name} ({row.facility_code})
                        </p>
                      </div>
                      <StatusBadge status={row.risk_level} />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <span>
                        Usable:{' '}
                        <strong className="tabular-nums">
                          {row.usable_stock} {row.unit}
                        </strong>
                      </span>
                      <span className="text-right tabular-nums">
                        Daily: <strong>{row.predicted_daily_demand}/d</strong>
                      </span>
                      <span>
                        Days Left:{' '}
                        <strong className="tabular-nums">
                          {row.days_until_stockout !== null ? `${row.days_until_stockout}d` : 'N/A'}
                        </strong>
                      </span>
                      <span className="text-right tabular-nums">
                        Shortfall:{' '}
                        <strong>
                          {row.actionable_shortage_units > 0
                            ? `${row.actionable_shortage_units} ${row.unit}`
                            : '0'}
                        </strong>
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={`View prediction for ${row.medicine_name} at ${row.facility_name}`}
                        onClick={() => setExpandedKey(isOpen ? null : rowKey)}
                        className="text-[11px] font-medium text-[#0F766E] hover:underline"
                      >
                        View Prediction
                      </button>
                      {row.risk_level in { Critical: 1, High: 1 } && (
                        <Link
                          to="/redistribution"
                          className="rounded border border-[#0F766E] px-2 py-0.5 text-[11px] font-medium text-[#0F766E]"
                        >
                          Resolve
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
              <span>
                Page {data.page} of {data.total_pages} ({data.total} predictions)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= data.total_pages}
                  onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </div>

          {(() => {
            const detailRow = expandedKey
              ? (data.items || []).find(
                  (r) => `${r.facility_id}-${r.medicine_id}` === expandedKey
                ) || null
              : null;
            return (
              <DetailModal
                open={Boolean(detailRow)}
                onOpenChange={(open) => !open && setExpandedKey(null)}
                title={
                  detailRow
                    ? `Stockout Prediction — ${detailRow.medicine_name} (${detailRow.strength})`
                    : ''
                }
                subtitle={
                  detailRow ? `${detailRow.facility_name} · ${horizon}-day demand horizon` : ''
                }
                headerBadge={detailRow ? <StatusBadge status={detailRow.risk_level} /> : null}
                closeLabel="Close stockout prediction modal"
                footer={
                  detailRow && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Link
                          to={`/redistribution?recipientFacilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                          className="inline-flex h-8 items-center rounded-md bg-[#0F766E] px-3 font-medium text-white hover:bg-[#115E59]"
                        >
                          Check Transfer Solutions →
                        </Link>
                        <Link
                          to={`/procurement?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                          className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#2563EB] hover:bg-blue-50"
                        >
                          Check Procurement Plan →
                        </Link>
                        <Link
                          to={`/inventory?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                          className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#0F172A] hover:bg-slate-50"
                        >
                          Inspect Inventory Batches →
                        </Link>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => setExpandedKey(null)}>
                        Close
                      </Button>
                    </div>
                  )
                }
              >
                {detailRow && (
                  <div className="space-y-3.5 text-xs">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                        <p className="text-[11px] text-[#475569]">Usable Stock</p>
                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                          {detailRow.current_usable_stock} {detailRow.unit}
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                        <p className="text-[11px] text-[#475569]">Daily Demand</p>
                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                          {detailRow.predicted_daily_demand}/day
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                        <p className="text-[11px] text-[#475569]">Days Until Stockout</p>
                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#DC2626]">
                          {detailRow.days_until_stockout !== null
                            ? `${detailRow.days_until_stockout} days`
                            : 'Adequate'}
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                        <p className="text-[11px] text-[#475569]">{horizon}-Day Shortage Gap</p>
                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#B45309]">
                          {Math.round(detailRow.projected_shortage_quantity || 0)} {detailRow.unit}
                        </p>
                      </div>
                    </div>

                    <dl className="grid grid-cols-1 gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:grid-cols-2">
                      <div>
                        <dt className="font-semibold text-[#0F172A]">Risk</dt>
                        <dd className="mt-0.5 text-[#475569]">{detailRow.explanation.risk}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[#0F172A]">Reason</dt>
                        <dd className="mt-0.5 text-[#475569]">{detailRow.explanation.reason}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[#0F172A]">Recommended Action</dt>
                        <dd className="mt-0.5 text-[#475569]">
                          {detailRow.explanation.recommended_action}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[#0F172A]">Expected Impact</dt>
                        <dd className="mt-0.5 text-[#475569]">
                          {detailRow.explanation.expected_impact}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="font-semibold text-[#0F172A]">
                          Supporting Evidence &amp; Uncertainty
                        </dt>
                        <dd className="mt-0.5 text-[#475569]">
                          {detailRow.explanation.supporting_evidence} Forecast rate may contain
                          decimals; physical transfer &amp; procurement quantities use whole units.
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
              </DetailModal>
            );
          })()}
        </>
      )}
    </div>
  );
}
