import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { HowCalculatedToggle } from '../ui/ExplainabilityCard';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const RISK_COLORS = {
  Critical: '#DC2626',
  High: '#EA580C',
  Moderate: '#D97706',
  Low: '#059669',
};

/**
 * Network Overview tab containing clickable Stockout Risk Distribution and Facility Health charts.
 */
export function AnalyticsOverviewTab({
  totalSkus,
  riskDist,
  selectedRisk,
  onSelectRisk,
  activeRiskObj,
  facilitiesHealth,
  chartMeta,
  onNavigateRisk,
  onSelectFacilityAndOpenHealth,
  onOpenHealthTab,
}) {
  return (
    <div
      id="panel-analytics-overview"
      role="tabpanel"
      aria-labelledby="tab-analytics-overview"
      className="space-y-4"
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className={`${CARD_CLS} min-w-0 p-4`}>
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Stockout Risk Distribution ({totalSkus || 0} Active SKUs)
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

          <div className="mb-3 flex flex-wrap gap-1.5">
            {riskDist.map((r) => (
              <button
                key={r.name}
                type="button"
                onClick={() => onSelectRisk(r.name)}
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
              <BarChart data={riskDist} layout="vertical" margin={{ top: 4, right: 64, left: 8, bottom: 0 }}>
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
                  onClick={(entry) => entry?.name && onNavigateRisk(entry.name)}
                >
                  {riskDist.map((entry) => (
                    <Cell key={entry.name} fill={entry.color || RISK_COLORS[entry.name] || '#0D9488'} />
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
                <XAxis dataKey="facility" tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} />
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
                  onClick={(entry) => entry?.facility_id && onSelectFacilityAndOpenHealth(entry.facility_id, false)}
                />
                <Bar
                  dataKey="expiry_health_pct"
                  name="Expiry Safe (%)"
                  fill="#0D9488"
                  barSize={20}
                  isAnimationActive={false}
                  radius={[4, 4, 0, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => entry?.facility_id && onSelectFacilityAndOpenHealth(entry.facility_id, false)}
                />
                <Bar
                  dataKey="overall_safety_pct"
                  name="Composite Safe (%)"
                  fill="#059669"
                  barSize={20}
                  isAnimationActive={false}
                  radius={[4, 4, 0, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => entry?.facility_id && onSelectFacilityAndOpenHealth(entry.facility_id, true)}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenHealthTab}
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
  );
}
