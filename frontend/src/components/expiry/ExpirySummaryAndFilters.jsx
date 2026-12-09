import React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { Button } from '../ui/Button';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../ui/ExplainabilityCard';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

/**
 * Summary KPI cards and search/risk/eligibility filter toolbar for Expiry Intelligence.
 */
export function ExpirySummaryAndFilters({
  summary,
  search,
  onSearchChange,
  riskFilter,
  onRiskChange,
  eligFilter,
  onEligChange,
  hasActiveFilters,
  onClearFilters,
  filteredCount,
  totalCount,
}) {
  return (
    <>
      {summary && (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
            <div>
              <p className="text-xs font-medium text-[#475569]">Near-Expiry vs. Expired Batches</p>
              <p className="mt-1.5 text-2xl font-semibold text-[#B45309] tabular-nums">
                {summary.near_expiry_batches}{' '}
                <span className="text-xs font-normal text-[#475569]">active near-expiry</span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#DC2626]">
                {summary.expired_batches} already expired (quarantined, 0 usable)
              </p>
            </div>
            <HowCalculatedToggle
              description="Active batches expiring within 45d (Near-Expiry) vs. batches past expiry_date (Expired)."
              formula="Near-Expiry: 0 <= days_until_expiry <= 45; Expired: days_until_expiry < 0 (excluded from usable stock)"
            />
          </div>

          <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
            <div>
              <p className="text-xs font-medium text-[#475569]">Potential Wastage (INR)</p>
              <p className="mt-1.5 text-2xl font-semibold text-[#DC2626] tabular-nums">
                {formatINR(summary.total_potential_wastage_value)}
              </p>
              <p className="mt-0.5 text-[11px] text-[#475569]">
                Predicted unused stock remaining before expiry × unit cost
              </p>
            </div>
            <HowCalculatedToggle
              description="Statistical FEFO unused estimate (decimals permitted) plus expired quarantined stock value."
              formula="unused = max(0, avail - min(avail, daily_demand × effective_days_after_earlier_FEFO)); value = unused × unit_cost"
            />
          </div>

          <div className={`${CARD_CLS} flex flex-col justify-between p-4`}>
            <div>
              <p className="text-xs font-medium text-[#475569]">Eligible FEFO Redistribution</p>
              <p className="mt-1.5 text-2xl font-semibold text-[#0F766E] tabular-nums">
                {formatINR(summary.eligible_wastage_savings_inr || 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-[#475569]">
                Whole-package rescue value across partner hospitals:
              </p>
              <UnitBreakdownBadges byUnit={summary.eligible_by_unit} emptyText="0 eligible units" />
            </div>
            <HowCalculatedToggle
              description="Whole-number quantities passing ALL 7 backend constraints (donor safety floor, >=3d shelf life, lane, storage/cold-chain, recipient consumption)."
              formula="eligible_qty = floor(min(unused, donor_usable - safety_buffer, batch_avail, recipient_consumable))"
              note="Predicted unused stock can be decimal (e.g. 14.67); physical transfers floor down (14 whole ampoules)."
            />
          </div>
        </div>
      )}

      <div className={`${CARD_CLS} flex flex-wrap items-center gap-2.5 p-3`}>
        <div className="relative min-w-[210px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
            aria-hidden="true"
          />
          <label htmlFor="exp-search" className="sr-only">
            Search expiring batches
          </label>
          <input
            id="exp-search"
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search medicine, batch #, facility, or eligibility reason..."
            className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
          />
        </div>
        <div>
          <label htmlFor="exp-risk" className="sr-only">
            Filter by expiry risk
          </label>
          <select
            id="exp-risk"
            value={riskFilter}
            onChange={(e) => onRiskChange(e.target.value)}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
          >
            <option value="all">All Risk Tiers</option>
            <option value="Expired">Expired (Quarantined)</option>
            <option value="Critical">Critical</option>
            <option value="Warning">Warning</option>
            <option value="Monitor">Monitor</option>
          </select>
        </div>
        <div>
          <label htmlFor="exp-elig" className="sr-only">
            Filter by redistribution eligibility
          </label>
          <select
            id="exp-elig"
            value={eligFilter}
            onChange={(e) => onEligChange(e.target.value)}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
          >
            <option value="all">All Eligibility States</option>
            <option value="eligible">Eligible for Redistribution</option>
            <option value="ineligible">Not Eligible / Local Consumption</option>
          </select>
        </div>
        {hasActiveFilters && (
          <Button variant="secondary" size="sm" onClick={onClearFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
        <span className="ml-auto text-[11px] text-[#475569] tabular-nums">
          Showing {filteredCount} of {totalCount} batches
        </span>
      </div>
    </>
  );
}
