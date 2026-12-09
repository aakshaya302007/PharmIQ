import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building2, CalendarClock, Clock, AlertOctagon, Pill, Sparkles } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { formatINR, formatShortTime } from '../utils/format';
import { GuidedDemoModal } from '../components/GuidedDemoModal';
import {
  FacilityHealthCard,
  OverviewSecondarySummaries,
  PriorityActionsCard,
} from '../components/overview/OverviewSections';
import { Button } from '../components/ui/Button';
import { DemandForecastLineChart } from '../components/ui/DemandForecastLineChart';
import { HowCalculatedToggle } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

function buildOverviewKpis(kpis, expirySummary) {
  return [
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
      value: formatINR(expirySummary?.total_potential_wastage_value || 0),
      sub: `${kpis.near_expiry_batches} batches within 45d`,
      Icon: CalendarClock,
      accent: 'text-[#B45309] bg-amber-50/80',
    },
  ];
}

/**
 * Supply Network Overview dashboard presenting executive KPIs, demand forecasts, and urgent alerts.
 */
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
      setData(await api.getDashboard(selectedFacility, selectedMedicine));
    } catch (err) {
      setError(err.message || 'Failed to load dashboard overview');
    } finally {
      setLoading(false);
    }
  }, [selectedFacility, selectedMedicine]);

  useEffect(() => {
    if (!sessionLoading) loadOverview();
  }, [loadOverview, refreshTick, sessionLoading]);

  if (sessionLoading || loading) {
    return <LoadingState message="Computing supply network overview..." />;
  }
  if (error) return <ErrorState message={error} onRetry={loadOverview} />;
  if (!data) return <EmptyState />;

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

  const kpiCards = buildOverviewKpis(kpis, expiry_summary);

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

          <DemandForecastLineChart
            data={demand_outlook}
            historicalName="Historical Consumption"
            forecastName="Predicted Demand"
            containerClassName="h-[176px] w-full flex-1"
          />
          <HowCalculatedToggle
            description="Trailing 14-day consumption ledger paired with 14-day ahead forecasted daily demand."
            formula="Ridge Regression (alpha=2.0 on trend, weekday, 7d mean, lag-7) vs. 14d Moving Average via 80/20 holdout MAE"
            unit={demand_outlook_unit_label}
            appliedFilters={`Facility: ${selectedFacility === 'all' ? 'All Facilities' : selectedFacility} · Medicine: ${selectedMedicine === 'all' ? 'Composite Index' : selectedMedicine}`}
          />
        </section>

        <PriorityActionsCard
          priorityActions={priority_actions}
          pendingRedistributions={kpis.pending_redistributions}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <FacilityHealthCard facilityHealth={facility_health} />
        <OverviewSecondarySummaries
          redistributionSummary={redistribution_summary}
          expirySummary={expiry_summary}
        />
      </div>

      <GuidedDemoModal open={demoOpen} onOpenChange={setDemoOpen} />
    </div>
  );
}
