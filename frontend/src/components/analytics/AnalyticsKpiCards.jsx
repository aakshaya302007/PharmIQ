import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../ui/ExplainabilityCard';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

/**
 * Four explainable top-level KPI cards separating projected vs completed INR impact.
 */
export function AnalyticsKpiCards({ data }) {
  const redOpp = data.redistribution_opportunities;
  const completed = data.completed_simulated_outcomes;
  const expirySum = data.expiry_summary;
  const procSum = data.procurement_summary;

  return (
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
            {formatINR(redOpp.projected_relief_value_inr || 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#475569]">
            Across {redOpp.proposed_count} pending + {redOpp.approved_or_transit_count} active
            transfer(s)
          </p>
          <UnitBreakdownBadges
            byUnit={redOpp.projected_relief_by_unit}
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
            {formatINR(completed.shortages_prevented_value_inr || 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#475569]">
            {completed.completed_transfers} delivered simulated transfer(s)
          </p>
          <UnitBreakdownBadges
            byUnit={completed.shortages_prevented_by_unit}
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
            {formatINR(completed.wastage_prevented_value_inr)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#475569]">
            Remaining 60d wastage risk:{' '}
            <strong className="text-[#DC2626]">
              {formatINR(expirySum.total_potential_wastage_value)}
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
            {formatINR(procSum.total_estimated_cost)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#475569]">
            {procSum.total_recommendations} orders ({procSum.immediate_count} immediate)
          </p>
          <UnitBreakdownBadges byUnit={procSum.by_unit} maxItems={3} />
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
  );
}
