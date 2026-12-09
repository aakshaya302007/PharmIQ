import React from 'react';
import { formatINR } from '../../utils/format';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../ui/ExplainabilityCard';
import { CARD_CLS } from './redistributionConfig';

/**
 * Displays the four Smart Redistribution summary KPI cards.
 */
export function RedistributionSummaryCards({ summary }) {
  const approvedActiveCount = (summary.approved_reserved || 0) + (summary.in_transit || 0);

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      <div className={`${CARD_CLS} p-3.5`}>
        <p className="text-xs font-medium text-[#475569]">Pending Approvals</p>
        <p className="mt-1 text-xl font-semibold tabular-nums text-[#B45309]">
          {summary.proposed ?? 0}
        </p>
        <p className="mt-0.5 text-[11px] text-[#475569]">
          Ready for safety check &amp; approval
        </p>
      </div>
      <div className={`${CARD_CLS} p-3.5`}>
        <p className="text-xs font-medium text-[#475569]">Approved Transfers</p>
        <p className="mt-1 text-xl font-semibold tabular-nums text-[#2563EB]">
          {approvedActiveCount}
        </p>
        <p className="mt-0.5 text-[11px] text-[#475569]">
          {summary.approved_reserved ?? 0} reserved · {summary.in_transit ?? 0} in transit
        </p>
      </div>
      <div className={`${CARD_CLS} p-3.5`}>
        <p className="text-xs font-medium text-[#475569]">Completed Transfers</p>
        <p className="mt-1 text-xl font-semibold tabular-nums text-[#047857]">
          {summary.completed ?? 0}
        </p>
        <p className="mt-0.5 text-[11px] text-[#475569]">Delivered in simulated network</p>
      </div>
      <div className={`${CARD_CLS} p-3.5`}>
        <p className="text-xs font-medium text-[#475569]">Projected Relief Value</p>
        <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F766E]">
          {formatINR(summary.projected_relief_value_inr ?? 0)}
        </p>
        <UnitBreakdownBadges
          byUnit={summary.relief_by_unit}
          emptyText="0 shortage units"
          maxItems={3}
        />
        <HowCalculatedToggle
          description="Deduplicated value of active/proposed shortage relief by unit & INR."
          formula="SUM over active proposals without double-counting overlapping recipient SKUs"
        />
      </div>
    </div>
  );
}
