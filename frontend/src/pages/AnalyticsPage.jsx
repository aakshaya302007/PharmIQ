import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, Building2, Download, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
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
import { formatINR } from '../utils/format';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const RISK_COLORS = {
  Critical: '#DC2626',
  High: '#EA580C',
  Moderate: '#D97706',
  Low: '#059669',
};

export function AnalyticsPage() {
  const { refreshTick, loading: sessionLoading } = useSession();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedRisk, setSelectedRisk] = useState(null);
  const [selectedFacId, setSelectedFacId] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');
  const tabRefs = useRef({});

  const analyticsTabs = [
    { id: 'overview', label: 'Network Overview', icon: BarChart3 },
    { id: 'health', label: 'Facility Health & Risk Drivers', icon: Building2 },
    { id: 'trends', label: 'Demand & Consumption Trends', icon: TrendingUp },
  ];

  const handleTabKeyDown = (e, index) => {
    const count = analyticsTabs.length;
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (index + 1) % count;
    else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + count) % count;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = count - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const nextId = analyticsTabs[nextIdx].id;
      setActiveTab(nextId);
      tabRefs.current[nextId]?.focus();
    }
  };

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!sessionLoading) {
      loadAnalytics();
    }
  }, [loadAnalytics, refreshTick, sessionLoading]);

  const handleExportCsv = async () => {
    try {
      const csv = await api.exportAnalyticsCsv();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pharmiq_supply_report_inr.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Failed to export CSV');
    }
  };

  if (loading || sessionLoading)
    return <LoadingState message="Compiling supply-chain analytics..." />;
  if (error) return <ErrorState message={error} onRetry={loadAnalytics} />;
  if (!data) return <EmptyState />;

  const chartMeta = data.chart_explanations || {};
  const riskDist = (data.risk_distribution || []).map((r) => ({
    ...r,
    labelWithPct: `${r.count} (${r.percentage ?? 0}%)`,
  }));
  const facilitiesHealth = data.facility_inventory_health || [];
  const activeFacObj =
    facilitiesHealth.find((f) => f.facility_id === selectedFacId) || facilitiesHealth[0] || null;
  const activeRiskObj = selectedRisk ? riskDist.find((r) => r.name === selectedRisk) : null;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports & Analytics"
        subtitle="Explainable supply intelligence: projected vs. completed simulated outcomes, unit-safe breakdowns, and backend formulas (INR)."
        actions={
          <Button variant="secondary" size="sm" onClick={handleExportCsv}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV (INR)
          </Button>
        }
      />

      {/* Explainable KPI Cards (Projected vs Completed, INR Equivalents & Unit-Specific Breakdowns) */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#475569]">Projected Shortage Relief</p>
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                Projected
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-semibold text-[#2563EB] tabular-nums">
              {formatINR(data.redistribution_opportunities.projected_relief_value_inr || 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">
              Across {data.redistribution_opportunities.proposed_count} pending +{' '}
              {data.redistribution_opportunities.approved_or_transit_count} active transfer(s)
            </p>
            <UnitBreakdownBadges
              byUnit={data.redistribution_opportunities.projected_relief_by_unit}
              emptyText="0 pending relief units"
            />
          </div>
          <div>
            <HowCalculatedToggle
              description="INR stock value & unit-level shortage relief of pending/active transfers."
              formula="SUM over distinct (recipient, medicine) pairs of MIN(proposed_relief, 14d_shortage) × unit_cost"
              note="Overlapping proposals for the same hospital & medicine are capped to prevent double-counting."
            />
            <Link
              to="/redistribution"
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] hover:underline"
            >
              <span>Inspect proposals</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#475569]">Completed Simulated Relief</p>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#047857]">
                Completed
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-semibold text-[#047857] tabular-nums">
              {formatINR(data.completed_simulated_outcomes.shortages_prevented_value_inr || 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">
              {data.completed_simulated_outcomes.completed_transfers} delivered simulated
              transfer(s)
            </p>
            <UnitBreakdownBadges
              byUnit={data.completed_simulated_outcomes.shortages_prevented_by_unit}
              emptyText="No completed transfers yet"
            />
          </div>
          <div>
            <HowCalculatedToggle
              description="Actual shortage relief delivered after explicit human Confirm Delivery."
              formula="SUM(shortage_prevented_units × unit_cost) across status = 'completed' transfers"
              note="Strictly separated from Projected Shortage Relief so unapproved transfers are never counted as realized."
            />
            <Link
              to="/redistribution?status=completed"
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] hover:underline"
            >
              <span>View completed transfers</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#475569]">Simulated Wastage Prevented</p>
              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                FEFO
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-semibold text-[#0F766E] tabular-nums">
              {formatINR(data.completed_simulated_outcomes.wastage_prevented_value_inr)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">
              Remaining 60d wastage risk:{' '}
              <strong className="text-[#DC2626]">
                {formatINR(data.expiry_summary.total_potential_wastage_value)}
              </strong>
            </p>
          </div>
          <div>
            <HowCalculatedToggle
              description="Near-expiry (<=45d) stock value rescued by completed transfers vs. unrescued 60d risk."
              formula="Prevented = SUM(completed qty × unit_cost); Remaining = SUM(max(0, avail - FEFO_local_demand) × unit_cost)"
              note="Expired batches are quarantined (0 usable) and counted in Remaining Wastage Risk."
            />
            <Link
              to="/expiry"
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] hover:underline"
            >
              <span>Inspect expiry batches</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#475569]">Procurement Requirement (INR)</p>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#334155]">
                30d Net
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-semibold text-[#0F172A] tabular-nums">
              {formatINR(data.procurement_summary.total_estimated_cost)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">
              {data.procurement_summary.total_recommendations} orders (
              {data.procurement_summary.immediate_count} immediate)
            </p>
            <UnitBreakdownBadges byUnit={data.procurement_summary.by_unit} maxItems={3} />
          </div>
          <div>
            <HowCalculatedToggle
              description="Net 30-day external purchase cost remaining after subtracting active POs and feasible transfers."
              formula="net_gap = (daily_demand × 30 + safety_stock) - usable - POs - redist_offset; lot = ceil(gap/5)×5 × unit_cost"
              note="Never double-counts overlapping transfers; minimum threshold gate max(5, 3 × daily_demand)."
            />
            <Link
              to="/procurement"
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] hover:underline"
            >
              <span>Open procurement plan</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* Accessible Section Tabs */}
      <div className="border-b border-[#E2E8F0]">
        <div
          role="tablist"
          aria-label="Analytics sections"
          className="flex flex-wrap gap-1 sm:gap-2"
        >
          {analyticsTabs.map((tab, idx) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`tab-analytics-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`panel-analytics-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                  isSelected
                    ? 'border-[#0F766E] text-[#0F766E]'
                    : 'border-transparent text-[#475569] hover:border-slate-300 hover:text-[#0F172A]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.id === 'health' && (
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#334155]">
                    {facilitiesHealth.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Panel 1: Network Overview */}
      {activeTab === 'overview' && (
        <div
          id="panel-analytics-overview"
          role="tabpanel"
          aria-labelledby="tab-analytics-overview"
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Stockout Risk Distribution */}
            <section className={`${CARD_CLS} min-w-0 p-4`}>
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Stockout Risk Distribution ({data.total_skus || 0} Active SKUs)
              </h2>
              <p className="text-xs text-[#475569]">
                14-day stockout risk classification. Click any tier to inspect records.
              </p>
            </div>
            <Link
              to="/stockouts"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
            >
              <span>Full Forecast Table</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {/* Interactive Color-Coded Tier Chips with Exact Counts & Percentages */}
          <div className="mb-3 flex flex-wrap gap-1.5">
            {riskDist.map((r) => (
              <button
                key={r.name}
                type="button"
                onClick={() => setSelectedRisk((prev) => (prev === r.name ? null : r.name))}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  selectedRisk === r.name
                    ? 'border-[#0F172A] bg-slate-100 text-[#0F172A]'
                    : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: RISK_COLORS[r.name] }}
                  aria-hidden="true"
                />
                <span>
                  {r.name}: <strong className="text-[#0F172A]">{r.count}</strong> ({r.percentage}%)
                </span>
              </button>
            ))}
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={riskDist}
                layout="vertical"
                margin={{ top: 4, right: 64, left: 8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  allowDecimals={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#0F172A', fontWeight: 500 }}
                  tickLine={false}
                  axisLine={false}
                  width={68}
                />
                <Tooltip
                  formatter={(value, _name, item) => [
                    `${value} SKUs (${item?.payload?.percentage ?? 0}%)`,
                    'Count',
                  ]}
                  contentStyle={{ fontSize: '12px', borderRadius: '6px' }}
                />
                <Bar
                  dataKey="count"
                  name="Facility-Medicine SKUs"
                  barSize={24}
                  isAnimationActive={false}
                  radius={[0, 4, 4, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => {
                    if (entry?.name) {
                      navigate(`/stockouts?riskLevel=${encodeURIComponent(entry.name)}`);
                    }
                  }}
                >
                  {riskDist.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={entry.color || RISK_COLORS[entry.name] || '#0D9488'}
                    />
                  ))}
                  <LabelList
                    dataKey="labelWithPct"
                    position="right"
                    style={{ fontSize: '11px', fill: '#0F172A', fontWeight: 600 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {activeRiskObj && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-[#0F172A]">
                  {activeRiskObj.name}: {activeRiskObj.count} of {activeRiskObj.total_skus} SKUs (
                  {activeRiskObj.percentage}%)
                </p>
                <p className="text-[11px] text-[#475569]">Rule: {activeRiskObj.threshold_rule}</p>
              </div>
              <Link
                to={`/stockouts?riskLevel=${encodeURIComponent(activeRiskObj.name)}`}
                className="shrink-0 rounded border border-[#0F766E] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-teal-50"
              >
                Open {activeRiskObj.name} SKUs →
              </Link>
            </div>
          )}

          <HowCalculatedToggle
            description={chartMeta.risk_distribution?.description}
            dataSource={chartMeta.risk_distribution?.data_source}
            formula={chartMeta.risk_distribution?.methodology}
            forecastPeriod={chartMeta.risk_distribution?.forecast_period}
            unit={chartMeta.risk_distribution?.unit}
            appliedFilters={chartMeta.risk_distribution?.applied_filters}
            thresholds="Critical <= 4.0d or shortage <= 7.0d | High <= 7.0d or < safety stock | Moderate <= 14.0d or < reorder point | Low > 14.0d"
          />
        </section>

        {/* Facility Inventory Health */}
        <section className={`${CARD_CLS} min-w-0 p-4`}>
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Facility Inventory Health (Stockout vs. Expiry vs. Composite)
              </h2>
              <p className="text-xs text-[#475569]">
                Click a facility bar or row to inspect risk-contributing medicines.
              </p>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={facilitiesHealth} margin={{ top: 14, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="facility"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={false}
                  unit="%"
                  width={42}
                />
                <Tooltip
                  formatter={(value, name) => [`${value}%`, name]}
                  labelFormatter={(_label, payload) =>
                    payload?.[0]?.payload?.facility_name || _label
                  }
                  contentStyle={{ fontSize: '12px', borderRadius: '6px' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
                <Bar
                  dataKey="stockout_health_pct"
                  name="Stockout Safe (%)"
                  fill="#2563EB"
                  barSize={20}
                  isAnimationActive={false}
                  radius={[4, 4, 0, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => entry?.facility_id && setSelectedFacId(entry.facility_id)}
                />
                <Bar
                  dataKey="expiry_health_pct"
                  name="Expiry Safe (%)"
                  fill="#0D9488"
                  barSize={20}
                  isAnimationActive={false}
                  radius={[4, 4, 0, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => entry?.facility_id && setSelectedFacId(entry.facility_id)}
                />
                <Bar
                  dataKey="overall_safety_pct"
                  name="Composite Safe (%)"
                  fill="#059669"
                  barSize={20}
                  isAnimationActive={false}
                  radius={[4, 4, 0, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => {
                    if (entry?.facility_id) {
                      setSelectedFacId(entry.facility_id);
                      setActiveTab('health');
                    }
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('health')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
            >
              <span>Inspect facility breakdown &amp; risk drivers</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <HowCalculatedToggle
            description={chartMeta.facility_inventory_health?.description}
            dataSource={chartMeta.facility_inventory_health?.data_source}
            formula={chartMeta.facility_inventory_health?.methodology}
            forecastPeriod={chartMeta.facility_inventory_health?.forecast_period}
            unit={chartMeta.facility_inventory_health?.unit}
            appliedFilters={chartMeta.facility_inventory_health?.applied_filters}
            note="A 100% Stockout Safe score does not guarantee zero near-expiry exposure; inspect Expiry Safe % and Composite Safe % side-by-side."
          />
        </section>
      </div>
        </div>
      )}

      {/* Tab Panel 2: Facility Health & Risk Drivers */}
      {activeTab === 'health' && (
        <div
          id="panel-analytics-health"
          role="tabpanel"
          aria-labelledby="tab-analytics-health"
        >
      <section className={`${CARD_CLS} p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Facility Health Breakdown &amp; Risk Drivers
            </h2>
            <p className="text-xs text-[#475569]">
              Exact SKU counts (safe / total) across stockout risk, 60-day FEFO expiry exposure, and
              overall composite safety.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                <th className="px-3 py-2">Facility</th>
                <th className="px-3 py-2 text-right">Stockout Safe</th>
                <th className="px-3 py-2 text-right">Expiry Safe (60d)</th>
                <th className="px-3 py-2 text-right">Composite Safe</th>
                <th className="px-3 py-2 text-right">Wastage Risk</th>
                <th className="px-3 py-2 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {facilitiesHealth.map((fh) => {
                const isSel = activeFacObj?.facility_id === fh.facility_id;
                return (
                  <tr
                    key={fh.facility_id}
                    className={`transition-colors hover:bg-slate-50 ${isSel ? 'bg-teal-50/40' : ''}`}
                  >
                    <td className="px-3 py-2 font-medium text-[#0F172A]">
                      {fh.facility_name}{' '}
                      <span className="text-[#475569]">({fh.facility_code})</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="font-semibold text-[#2563EB]">
                        {fh.stockout_health_pct}%
                      </span>{' '}
                      <span className="text-[11px] text-[#475569]">
                        ({fh.stockout_safe_count}/{fh.total_items})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="font-semibold text-[#0F766E]">{fh.expiry_health_pct}%</span>{' '}
                      <span className="text-[11px] text-[#475569]">
                        ({fh.expiry_safe_count}/{fh.total_items})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="font-semibold text-[#047857]">{fh.overall_safety_pct}%</span>{' '}
                      <span className="text-[11px] text-[#475569]">
                        ({fh.overall_safe_count}/{fh.total_items})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-[#DC2626]">
                      {formatINR(fh.wastage_risk_inr)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedFacId(fh.facility_id)}
                        className="rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-teal-50"
                      >
                        {isSel ? 'Viewing Risks' : `View Risks (${(fh.risk_medicines || []).length})`}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {activeFacObj && (
          <div className="mt-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-[#0F172A]">
                Risk Contributors at {activeFacObj.facility_name} (
                {(activeFacObj.risk_medicines || []).length} SKU records flagged)
              </p>
              <div className="flex gap-2">
                <Link
                  to={`/stockouts?facilityId=${activeFacObj.facility_id}`}
                  className="text-[11px] font-medium text-[#0F766E] hover:underline"
                >
                  Stockouts at {activeFacObj.facility_code} →
                </Link>
                <Link
                  to={`/expiry?facilityId=${activeFacObj.facility_id}`}
                  className="text-[11px] font-medium text-[#0F766E] hover:underline"
                >
                  Expiry at {activeFacObj.facility_code} →
                </Link>
              </div>
            </div>
            {activeFacObj.risk_medicines.length === 0 ? (
              <p className="text-[#047857]">
                All monitored SKUs at {activeFacObj.facility_name} pass both stockout safety and
                60-day FEFO expiry checks.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {activeFacObj.risk_medicines.slice(0, 9).map((m) => (
                  <div
                    key={m.medicine_id}
                    className="flex flex-col justify-between rounded border border-[#E2E8F0] bg-white p-2.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-1.5">
                        <p className="font-medium text-[#0F172A]">
                          {m.medicine_name} ({m.strength})
                        </p>
                        <StatusBadge status={m.stockout_risk} />
                      </div>
                      <p className="mt-1 text-[11px] text-[#475569]">
                        Usable: {m.usable_stock} {m.unit} · Days left:{' '}
                        {m.days_until_stockout !== null ? `${m.days_until_stockout}d` : 'N/A'} ·
                        Expiry: {m.expiry_risk}
                      </p>
                    </div>
                    <div className="mt-2 flex gap-2 text-[11px]">
                      <Link
                        to={`/stockouts?facilityId=${activeFacObj.facility_id}&medicineId=${m.medicine_id}`}
                        className="font-medium text-[#0F766E] hover:underline"
                      >
                        Stockout Detail
                      </Link>
                      <Link
                        to={`/inventory?facilityId=${activeFacObj.facility_id}&medicineId=${m.medicine_id}`}
                        className="font-medium text-[#475569] hover:text-[#0F172A] hover:underline"
                      >
                        Inventory
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
        </div>
      )}

      {/* Tab Panel 3: Demand & Consumption Trends */}
      {activeTab === 'trends' && (
        <div
          id="panel-analytics-trends"
          role="tabpanel"
          aria-labelledby="tab-analytics-trends"
        >
      <section className={`${CARD_CLS} min-w-0 p-4`}>
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Aggregate Network Unit Index Trend
            </h2>
            <p className="text-xs text-[#475569]">
              Composite volume index across all monitored SKUs (use Overview or Stockouts for
              single-medicine package units).
            </p>
          </div>
          <Link
            to="/"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
          >
            <span>Filter by Single Medicine in Overview</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={data.consumption_trends}
              margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: '#475569' }}
                tickLine={false}
                tickFormatter={(v) => v.slice(5)}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#475569' }}
                tickLine={false}
                axisLine={false}
                width={48}
              />
              <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px' }} />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
              <Line
                type="monotone"
                dataKey="historical"
                name="Historical Index"
                stroke="#0D9488"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="forecast"
                name="Forecast Index"
                stroke="#2563EB"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <HowCalculatedToggle
          description={chartMeta.consumption_trends?.description}
          dataSource={chartMeta.consumption_trends?.data_source}
          formula={chartMeta.consumption_trends?.methodology}
          forecastPeriod={chartMeta.consumption_trends?.forecast_period}
          unit={chartMeta.consumption_trends?.unit}
          appliedFilters={chartMeta.consumption_trends?.applied_filters}
        />
      </section>
        </div>
      )}
    </div>
  );
}
