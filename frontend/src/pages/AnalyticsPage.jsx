import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, Building2, Download, TrendingUp } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { AnalyticsHealthTab } from '../components/analytics/AnalyticsHealthTab';
import { AnalyticsKpiCards } from '../components/analytics/AnalyticsKpiCards';
import { AnalyticsOverviewTab } from '../components/analytics/AnalyticsOverviewTab';
import { Button } from '../components/ui/Button';
import { DemandForecastLineChart } from '../components/ui/DemandForecastLineChart';
import { HowCalculatedToggle } from '../components/ui/ExplainabilityCard';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const ANALYTICS_TABS = [
  { id: 'overview', label: 'Network Overview', icon: BarChart3 },
  { id: 'health', label: 'Facility Health & Risk Drivers', icon: Building2 },
  { id: 'trends', label: 'Demand & Consumption Trends', icon: TrendingUp },
];

function AnalyticsTrendsTab({ consumptionTrends, meta }) {
  return (
    <div id="panel-analytics-trends" role="tabpanel" aria-labelledby="tab-analytics-trends">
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
        <DemandForecastLineChart
          data={consumptionTrends}
          historicalName="Historical Index"
          forecastName="Forecast Index"
          containerClassName="h-56 w-full"
          margin={{ top: 6, right: 12, left: 0, bottom: 0 }}
          showAxisLine={false}
          connectForecastNulls={false}
        />
        <HowCalculatedToggle
          description={meta?.description}
          dataSource={meta?.data_source}
          formula={meta?.methodology}
          forecastPeriod={meta?.forecast_period}
          unit={meta?.unit}
          appliedFilters={meta?.applied_filters}
        />
      </section>
    </div>
  );
}

function AnalyticsTabBar({
  activeTab,
  onSelectTab,
  onTabKeyDown,
  tabRefs,
  facilitiesCount,
}) {
  return (
    <div className="border-b border-[#E2E8F0]">
      <div role="tablist" aria-label="Analytics sections" className="flex flex-wrap gap-1 sm:gap-2">
        {ANALYTICS_TABS.map((tab, idx) => {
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
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(e) => onTabKeyDown(e, idx)}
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
                  {facilitiesCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Reports & Analytics page providing network risk distribution, facility health drivers, and demand trends.
 */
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

  const handleTabKeyDown = (e, index) => {
    const count = ANALYTICS_TABS.length;
    const keyNext = {
      ArrowRight: (index + 1) % count,
      ArrowLeft: (index - 1 + count) % count,
      Home: 0,
      End: count - 1,
    }[e.key];
    if (keyNext === undefined) return;
    e.preventDefault();
    const nextId = ANALYTICS_TABS[keyNext].id;
    setActiveTab(nextId);
    tabRefs.current[nextId]?.focus();
  };

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api.getAnalytics());
    } catch (err) {
      setError(err.message || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!sessionLoading) loadAnalytics();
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

  if (loading || sessionLoading) return <LoadingState message="Compiling supply-chain analytics..." />;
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

      <AnalyticsKpiCards data={data} />

      <AnalyticsTabBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onTabKeyDown={handleTabKeyDown}
        tabRefs={tabRefs}
        facilitiesCount={facilitiesHealth.length}
      />

      {activeTab === 'overview' && (
        <AnalyticsOverviewTab
          totalSkus={data.total_skus}
          riskDist={riskDist}
          selectedRisk={selectedRisk}
          onSelectRisk={(name) => setSelectedRisk((prev) => (prev === name ? null : name))}
          activeRiskObj={activeRiskObj}
          facilitiesHealth={facilitiesHealth}
          chartMeta={chartMeta}
          onNavigateRisk={(name) => navigate(`/stockouts?riskLevel=${encodeURIComponent(name)}`)}
          onSelectFacilityAndOpenHealth={(facId, switchTab) => {
            setSelectedFacId(facId);
            if (switchTab) setActiveTab('health');
          }}
          onOpenHealthTab={() => setActiveTab('health')}
        />
      )}

      {activeTab === 'health' && (
        <AnalyticsHealthTab
          facilitiesHealth={facilitiesHealth}
          activeFacObj={activeFacObj}
          onSelectFacility={setSelectedFacId}
        />
      )}

      {activeTab === 'trends' && (
        <AnalyticsTrendsTab
          consumptionTrends={data.consumption_trends}
          meta={chartMeta.consumption_trends}
        />
      )}
    </div>
  );
}
