import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Play, RotateCcw } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { formatINR } from '../utils/format';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const PRESETS = [
  {
    id: 'demand_increase',
    label: 'Sudden Demand Increase (+50%)',
    params: {
      scenario_type: 'demand_increase',
      demand_multiplier: 1.5,
      supplier_delay_days: 0,
      inventory_reduction_pct: 0,
    },
  },
  {
    id: 'supplier_delay',
    label: 'Supplier Delivery Delay (+7 days)',
    params: {
      scenario_type: 'supplier_delay',
      demand_multiplier: 1.0,
      supplier_delay_days: 7,
      inventory_reduction_pct: 0,
    },
  },
  {
    id: 'emergency_surge',
    label: 'Emergency Demand Surge (2.2x)',
    params: {
      scenario_type: 'emergency_surge',
      demand_multiplier: 2.2,
      supplier_delay_days: 3,
      inventory_reduction_pct: 0,
    },
  },
  {
    id: 'reduced_inventory',
    label: 'Reduced Inventory (-35%)',
    params: {
      scenario_type: 'reduced_inventory',
      demand_multiplier: 1.0,
      supplier_delay_days: 0,
      inventory_reduction_pct: 35,
    },
  },
  {
    id: 'near_expiry_surplus',
    label: 'Near-Expiry Surplus (15d Shelf Life)',
    params: {
      scenario_type: 'near_expiry_surplus',
      demand_multiplier: 1.0,
      supplier_delay_days: 0,
      inventory_reduction_pct: 0,
      near_expiry_days_override: 15,
    },
  },
  {
    id: 'transport_disruption',
    label: 'Transportation Disruption (Lakeside)',
    params: {
      scenario_type: 'transport_disruption',
      demand_multiplier: 1.0,
      supplier_delay_days: 0,
      inventory_reduction_pct: 0,
      blocked_lane_facility_id: 'FAC-02',
    },
  },
  {
    id: 'official_example',
    label: 'Official Validation Scenario (Facilities A/B/C)',
    params: {
      scenario_type: 'official_example',
      demand_multiplier: 1.0,
      supplier_delay_days: 0,
      inventory_reduction_pct: 0,
    },
  },
];

export function SimulatorPage() {
  const { facilities, triggerRefresh } = useSession();
  const [scenarioType, setScenarioType] = useState('demand_increase');
  const [facilityId, setFacilityId] = useState('');
  const [demandMultiplier, setDemandMultiplier] = useState(1.5);
  const [supplierDelay, setSupplierDelay] = useState(0);
  const [invReduction, setInvReduction] = useState(0);
  const [nearExpiryDays, setNearExpiryDays] = useState('');
  const [blockedFacility, setBlockedFacility] = useState('');
  const [horizonDays, setHorizonDays] = useState(14);

  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const impactSectionRef = useRef(null);
  const shouldFocusImpactRef = useRef(false);

  const focusImpactSection = () => {
    const el = impactSectionRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (result && shouldFocusImpactRef.current) {
      shouldFocusImpactRef.current = false;
      const raf = requestAnimationFrame(() => focusImpactSection());
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [result]);

  const selectPreset = (preset) => {
    setScenarioType(preset.params.scenario_type);
    setDemandMultiplier(preset.params.demand_multiplier ?? 1.0);
    setSupplierDelay(preset.params.supplier_delay_days ?? 0);
    setInvReduction(preset.params.inventory_reduction_pct ?? 0);
    setNearExpiryDays(
      preset.params.near_expiry_days_override ? String(preset.params.near_expiry_days_override) : ''
    );
    setBlockedFacility(preset.params.blocked_lane_facility_id || '');
  };

  const handleRun = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api.applyScenario({
        scenario_type: scenarioType,
        facility_id: facilityId || null,
        demand_multiplier: Number(demandMultiplier),
        supplier_delay_days: Number(supplierDelay),
        inventory_reduction_pct: Number(invReduction),
        blocked_lane_facility_id: blockedFacility || null,
        near_expiry_days_override: nearExpiryDays ? Number(nearExpiryDays) : null,
        horizon_days: Number(horizonDays),
      });
      shouldFocusImpactRef.current = true;
      setResult(res);
      await triggerRefresh();
    } catch (err) {
      setError(err.message || 'Simulation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setError('');
    try {
      await api.resetScenario();
      setResult(null);
      await triggerRefresh();
    } catch (err) {
      setError(err.message || 'Reset failed');
    } finally {
      setBusy(false);
    }
  };

  const metricRows = result
    ? [
        {
          label: 'Critical Stockout Risks',
          before: result.before.critical_risks,
          after: result.after.critical_risks,
        },
        {
          label: 'High Stockout Risks',
          before: result.before.high_risks,
          after: result.after.high_risks,
        },
        {
          label: 'Projected Shortage (Units)',
          before: result.before.total_projected_shortage_units,
          after: result.after.total_projected_shortage_units,
        },
        {
          label: 'Redistribution Proposals',
          before: result.before.redistribution_recommendations,
          after: result.after.redistribution_recommendations,
        },
        {
          label: 'Procurement Orders Needed',
          before: result.before.procurement_recommendations,
          after: result.after.procurement_recommendations,
        },
        {
          label: 'Procurement Cost (INR)',
          before: formatINR(result.before.procurement_estimated_cost),
          after: formatINR(result.after.procurement_estimated_cost),
        },
        {
          label: 'Near-Expiry Batches',
          before: result.before.near_expiry_batches,
          after: result.after.near_expiry_batches,
        },
        {
          label: 'Potential Wastage (INR)',
          before: formatINR(result.before.potential_wastage_value),
          after: formatINR(result.after.potential_wastage_value),
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Scenario Simulator"
        subtitle="Stress-test demand surges, supplier delays, wastage, and route disruptions isolated to your current session."
      />

      {/* Preset Chips */}
      <div className={`${CARD_CLS} p-3.5`}>
        <p className="mb-2 text-xs font-medium text-[#475569]">Scenario Presets</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPreset(p)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                scenarioType === p.id
                  ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                  : 'border-[#E2E8F0] bg-[#F5F7FA] text-[#0F172A] hover:border-[#0D9488]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Parameter Form */}
      <form onSubmit={handleRun} className={`${CARD_CLS} space-y-4 p-4`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="sim-fac" className="block text-xs font-medium text-[#475569]">
              Target Facility
            </label>
            <select
              id="sim-fac"
              value={facilityId}
              onChange={(e) => setFacilityId(e.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
            >
              <option value="">Network-Wide (All)</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-mult" className="block text-xs font-medium text-[#475569]">
              Demand Multiplier ({demandMultiplier}x)
            </label>
            <input
              id="sim-mult"
              type="number"
              step="0.1"
              min="0.5"
              max="5"
              value={demandMultiplier}
              onChange={(e) => setDemandMultiplier(e.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-[#E2E8F0] px-2.5 text-xs"
            />
          </div>

          <div>
            <label htmlFor="sim-delay" className="block text-xs font-medium text-[#475569]">
              Supplier Delay (Days)
            </label>
            <input
              id="sim-delay"
              type="number"
              min="0"
              max="30"
              value={supplierDelay}
              onChange={(e) => setSupplierDelay(e.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-[#E2E8F0] px-2.5 text-xs"
            />
          </div>

          <div>
            <label htmlFor="sim-red" className="block text-xs font-medium text-[#475569]">
              Inventory Reduction (%)
            </label>
            <input
              id="sim-red"
              type="number"
              min="0"
              max="90"
              value={invReduction}
              onChange={(e) => setInvReduction(e.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-[#E2E8F0] px-2.5 text-xs"
            />
          </div>

          <div>
            <label htmlFor="sim-block" className="block text-xs font-medium text-[#475569]">
              Disrupted Transport Node
            </label>
            <select
              id="sim-block"
              value={blockedFacility}
              onChange={(e) => setBlockedFacility(e.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
            >
              <option value="">None</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-exp" className="block text-xs font-medium text-[#475569]">
              Near-Expiry Override (Days)
            </label>
            <input
              id="sim-exp"
              type="number"
              min="5"
              max="60"
              placeholder="Optional"
              value={nearExpiryDays}
              onChange={(e) => setNearExpiryDays(e.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-[#E2E8F0] px-2.5 text-xs placeholder:text-[#64748B]"
            />
          </div>

          <div>
            <label htmlFor="sim-horizon" className="block text-xs font-medium text-[#475569]">
              Forecast Horizon
            </label>
            <select
              id="sim-horizon"
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
            >
              <option value={7}>7 Days</option>
              <option value={14}>14 Days</option>
              <option value={30}>30 Days</option>
            </select>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {busy ? 'Simulating...' : 'Run Simulation'}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={handleReset}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Simulation
            </Button>
          </div>
          {result && (
            <button
              type="button"
              onClick={focusImpactSection}
              className="inline-flex items-center gap-1 rounded-md border border-[#0F766E] bg-white px-3 py-1.5 text-xs font-medium text-[#0F766E] hover:bg-teal-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
            >
              <span>View Impact</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </form>

      {/* Before-and-After Comparison Table */}
      {result && (
        <section
          id="simulation-impact"
          ref={impactSectionRef}
          tabIndex={-1}
          aria-labelledby="simulation-impact-heading"
          className={`${CARD_CLS} scroll-mt-4 space-y-3 p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="simulation-impact-heading" className="text-sm font-semibold text-[#0F172A]">
              Before vs. After Simulation Impact ({result.scenario_type.replace(/_/g, ' ')})
            </h2>
            <div className="flex flex-wrap gap-2">
              <Link
                to="/stockouts"
                className="rounded-md border border-[#0F766E] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-teal-50"
              >
                Explore Stockouts
              </Link>
              <Link
                to="/redistribution"
                className="rounded-md border border-[#0F766E] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-teal-50"
              >
                Review Redistributions
              </Link>
            </div>
          </div>
          <div>
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="w-[46%] py-2 pr-3">Supply-Chain Metric</th>
                  <th className="w-[27%] px-2 py-2 text-right">Baseline (Before)</th>
                  <th className="w-[27%] pl-2 py-2 text-right">Simulated (After)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {metricRows.map((m) => (
                  <tr key={m.label} className="transition-colors hover:bg-slate-50/70">
                    <td className="break-words py-2 pr-3 font-medium text-[#0F172A]">{m.label}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#475569]">{m.before}</td>
                    <td className="pl-2 py-2 text-right tabular-nums font-semibold text-[#0F172A]">
                      {m.after}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
