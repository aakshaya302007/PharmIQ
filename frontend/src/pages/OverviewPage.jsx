import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CalendarClock,
  Clock,
  Pill,
  Sparkles,
} from 'lucide-react';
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
import { formatINR, formatShortTime } from '../utils/format';
import { GuidedDemoModal } from '../components/GuidedDemoModal';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export function OverviewPage() {
  const { selectedFacility, refreshTick, loading: sessionLoading } = useSession();
  const [selectedMedicine, setSelectedMedicine] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [demoOpen, setDemoOpen] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getDashboard(selectedFacility, selectedMedicine);
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard overview');
    } finally {
      setLoading(false);
    }
  }, [selectedFacility, selectedMedicine]);

  useEffect(() => {
    if (!sessionLoading) {
      loadOverview();
    }
  }, [loadOverview, refreshTick, sessionLoading]);

  if (sessionLoading || loading) {
    return <LoadingState message="Computing supply network overview..." />;
  }
  if (error) {
    return <ErrorState message={error} onRetry={loadOverview} />;
  }
  if (!data) {
    return <EmptyState />;
  }

  const {
    last_updated,
    kpis,
    demand_outlook,
    demand_outlook_unit_label,
    medicine_options,
    priority_actions,
    facility_health,
    expiry_summary,
    redistribution_summary,
    simulated_outcomes,
  } = data;

  const kpiCards = [
    {
      label: 'Facilities Monitored',
      value: kpis.facilities_monitored,
      sub: 'Active supply network sites',
      Icon: Building2,
      accent: 'text-[#0F766E] bg-teal-50/80',
    },
    {
      label: 'Medicines Monitored',
      value: kpis.medicines_monitored,
      sub: 'Active essential formulations',
      Icon: Pill,
      accent: 'text-[#2563EB] bg-blue-50/80',
    },
    {
      label: 'Critical Stockout Risks',
      value: kpis.critical_stockout_risks,
      sub: `${kpis.high_stockout_risks} additional high-risk`,
      Icon: AlertOctagon,
      accent: 'text-[#B91C1C] bg-red-50/80',
    },
    {
      label: 'Near-Expiry Exposure',
      value: formatINR(expiry_summary?.total_potential_wastage_value || 0),
      sub: `${kpis.near_expiry_batches} batches within 45d`,
      Icon: CalendarClock,
      accent: 'text-[#B45309] bg-amber-50/80',
    },
  ];

  return (
    <div className="space-y-3">
      <PageHeader
        title="Supply Network Overview"
        subtitle="Preventive stockout prediction, expiry rescue, and inter-facility redistribution intelligence."
        actions={
          <>
            {last_updated && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#475569]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Updated {formatShortTime(last_updated)}
              </span>
            )}
            <Button size="sm" onClick={() => setDemoOpen(true)}>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Start Guided Demo
            </Button>
          </>
        }
      />

      {simulated_outcomes.completed_transfers_count > 0 && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#047857]">
          Completed Simulated Impact: {simulated_outcomes.completed_transfers_count} transfer(s)
          completed · {Math.round(simulated_outcomes.shortages_prevented_units)} units shortage
          prevented · {formatINR(simulated_outcomes.wastage_prevented_value)} wastage saved
        </div>
      )}

      {/* 4 Compact Equal-Height KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map(({ label, value, sub, Icon, accent }) => (
          <div
            key={label}
            className={`${CARD_CLS} flex h-full flex-col justify-between p-3 transition-colors hover:border-slate-300`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#475569]">{label}</span>
              <span className={`rounded-md p-1.5 ${accent}`}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-1.5">
              <p className="text-2xl font-semibold tracking-tight text-[#0F172A] tabular-nums">
                {value}
              </p>
              <p className="mt-0.5 text-[11px] text-[#475569]">{sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Primary Decision Grid: Demand Outlook + Priority Actions */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <section
          aria-label="Demand outlook chart"
          className={`${CARD_CLS} flex min-w-0 flex-col p-3.5 lg:col-span-7`}
        >
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">Demand Outlook</h2>
              <p className="text-xs text-[#475569]">{demand_outlook_unit_label}</p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="overview-med-select" className="sr-only">
                Filter demand chart by medicine
              </label>
              <select
                id="overview-med-select"
                value={selectedMedicine}
                onChange={(e) => setSelectedMedicine(e.target.value)}
                className="h-7 max-w-[185px] rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] text-[#0F172A]"
              >
                <option value="all">Network Unit Index (All)</option>
                {(medicine_options || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.unit})
                  </option>
                ))}
              </select>
              <Link
                to="/stockouts"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
              >
                <span>Forecasts</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="h-[176px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={demand_outlook} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
                  width={48}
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
                  name="Historical Consumption"
                  stroke="#0D9488"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="forecast"
                  name="Predicted Demand"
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
          <HowCalculatedToggle
            description="Trailing 14-day consumption ledger paired with 14-day ahead forecasted daily demand."
            formula="Ridge Regression (alpha=2.0 on trend, weekday, 7d mean, lag-7) vs. 14d Moving Average via 80/20 holdout MAE"
            unit={demand_outlook_unit_label}
            appliedFilters={`Facility: ${selectedFacility === 'all' ? 'All Facilities' : selectedFacility} · Medicine: ${selectedMedicine === 'all' ? 'Composite Index' : selectedMedicine}`}
          />
        </section>

        <section
          aria-label="Priority supply actions"
          className={`${CARD_CLS} flex flex-col p-3.5 lg:col-span-5`}
        >
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">Priority Actions</h2>
              <p className="text-xs text-[#475569]">Immediate stockout, expiry &amp; transfer items</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                to="/expiry"
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Expiry
              </Link>
              <Link
                to="/redistribution"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
              >
                <span>Transfers ({kpis.pending_redistributions})</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {priority_actions.length === 0 ? (
            <EmptyState
              title="No urgent alerts"
              description="All monitored medicines have adequate coverage."
            />
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {priority_actions.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2.5 py-2 transition-colors hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={item.severity} />
                      <p className="truncate text-xs font-semibold text-[#0F172A]">{item.title}</p>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[#475569]">{item.subtitle}</p>
                  </div>
                  <Link
                    to={item.route}
                    className="shrink-0 rounded-md border border-[#0F766E] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F766E] transition-colors hover:bg-teal-50"
                  >
                    {item.route.startsWith('/redistribution') ? 'Review Transfer' : 'Review Alert'}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Compact Decision Summaries: Facility Health Bars + Redistribution + Expiry */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Horizontal Facility Health Bars */}
        <section aria-label="Facility inventory health" className={`${CARD_CLS} p-3.5 lg:col-span-5`}>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#0F172A]">Facility Inventory Health</h2>
            </div>
            <Link
              to="/inventory"
              className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
            >
              Manage Stock
            </Link>
          </div>
          <div className="space-y-3">
            {facility_health.map((fh) => {
              const tot = fh.total_items || 1;
              const critPct = (fh.critical / tot) * 100;
              const highPct = (fh.high / tot) * 100;
              const modPct = (fh.moderate / tot) * 100;
              const lowPct = (fh.low / tot) * 100;
              return (
                <div key={fh.facility_id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <Link
                      to={`/stockouts?facilityId=${fh.facility_id}`}
                      className="truncate font-medium text-[#0F172A] hover:text-[#0F766E] hover:underline"
                    >
                      {fh.facility_name}{' '}
                      <span className="text-[#475569]">({fh.facility_code})</span>
                    </Link>
                    <span className="shrink-0 tabular-nums text-[11px] text-[#475569]">
                      {fh.healthy_pct}% stockout safe (
                      {fh.stockout_safe_count ?? fh.low + fh.moderate}/{tot}) ·{' '}
                      {fh.expiry_health_pct ?? fh.healthy_pct}% expiry safe
                    </span>
                  </div>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    {lowPct > 0 && (
                      <div
                        style={{ width: `${lowPct}%` }}
                        className="bg-[#059669]"
                        title="Low risk"
                      />
                    )}
                    {modPct > 0 && (
                      <div
                        style={{ width: `${modPct}%` }}
                        className="bg-[#2563EB]"
                        title="Moderate"
                      />
                    )}
                    {highPct > 0 && (
                      <div
                        style={{ width: `${highPct}%` }}
                        className="bg-[#D97706]"
                        title="High risk"
                      />
                    )}
                    {critPct > 0 && (
                      <div
                        style={{ width: `${critPct}%` }}
                        className="bg-[#DC2626]"
                        title="Critical"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <HowCalculatedToggle
            description="Separates 14-day Stockout Health ((Low + Moderate) / Total SKUs) from 60-day FEFO Expiry Health."
            formula="Stockout Health = stockout_safe_count ÷ total_skus × 100"
            note="Click any facility name to inspect its stockout predictions, or visit Reports & Analytics for composite SKU safety."
          />
        </section>

        {/* Redistribution Opportunities */}
        <section
          aria-label="Redistribution opportunities"
          className={`${CARD_CLS} flex flex-col justify-between p-3.5 lg:col-span-4`}
        >
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  Redistribution Opportunities
                </h2>
              </div>
              <Link
                to="/redistribution"
                className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
              >
                Open
              </Link>
            </div>
            <p className="text-xs text-[#475569]">
              <strong>{redistribution_summary?.pending_count || 0}</strong> constraint-validated
              transfers ready:
            </p>
            <UnitBreakdownBadges byUnit={redistribution_summary?.relief_by_unit} maxItems={3} />
            <ul className="mt-2.5 divide-y divide-[#E2E8F0]">
              {(redistribution_summary?.top_proposals || []).map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2 text-xs">
                  <div className="min-w-0">
                    <Link
                      to={`/redistribution?proposalId=${p.id}`}
                      className="block truncate font-medium text-[#0F172A] hover:text-[#0F766E] hover:underline"
                    >
                      {p.medicine_name}
                    </Link>
                    <p className="text-[11px] text-[#475569]">
                      {p.donor_code} → {p.recipient_code} · {Math.round(p.quantity)} {p.unit}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums text-[11px] font-medium text-[#0F766E]">
                    {formatINR(p.transport_cost_inr)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Expiry Risk Summary */}
        <section
          aria-label="Expiry risk summary"
          className={`${CARD_CLS} flex flex-col justify-between p-3.5 lg:col-span-3`}
        >
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#0F172A]">Expiry Risk Summary</h2>
              </div>
              <Link
                to="/expiry"
                className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
              >
                Inspect
              </Link>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="rounded-md bg-[#F5F7FA] p-2.5">
                <p className="text-[#475569]">At-Risk Value (45d)</p>
                <p className="mt-0.5 text-base font-semibold text-[#B91C1C] tabular-nums">
                  {formatINR(expiry_summary?.total_potential_wastage_value || 0)}
                </p>
              </div>
              <div className="rounded-md bg-[#F5F7FA] p-2.5">
                <p className="text-[#475569]">Eligible FEFO Rescue</p>
                <p className="mt-0.5 text-base font-semibold text-[#0F766E] tabular-nums">
                  {Math.round(expiry_summary?.eligible_redistribution_units || 0)} units
                </p>
              </div>
            </div>
          </div>
          <Link
            to="/expiry"
            className="mt-3 inline-flex items-center justify-center rounded-md border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-slate-50"
          >
            Review Expiring Batches
          </Link>
        </section>
      </div>

      <GuidedDemoModal open={demoOpen} onOpenChange={setDemoOpen} />
    </div>
  );
}
