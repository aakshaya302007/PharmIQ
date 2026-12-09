import React from 'react';
import { AlertTriangle, CheckCircle2, Truck } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { HowCalculatedToggle } from '../ui/ExplainabilityCard';
import { CARD_CLS } from './procurementConfig';

/**
 * Renders top procurement KPI cards and clickable incoming purchase-order pipeline cards.
 */
export function ProcurementSummarySection({
  summary,
  poCounts,
  activeTab,
  poStatusFilter,
  onOpenTrackingTab,
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
          <p className="text-xs font-medium text-[#475569]">Recommended Orders</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{summary.total_recommendations}</p>
        </div>
        <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
          <p className="text-xs font-medium text-[#475569]">Immediate Urgency</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#DC2626]">
            {summary.immediate_count}
          </p>
        </div>
        <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
          <div>
            <p className="text-xs font-medium text-[#475569]">Estimated Cost (INR)</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {formatINR(summary.total_estimated_cost)}
            </p>
          </div>
          <HowCalculatedToggle
            description="Net 30-day external order cost after active PO & transfer deductions."
            formula="ceil(max(0, 30d_target - usable - POs - redist) / 5) × 5 × unit_cost"
          />
        </div>
        <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
          <p className="text-xs font-medium text-[#475569]">Offset by Redistribution</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F766E]">
            {Math.round(summary.redistribution_savings_units)} units
          </p>
        </div>
      </div>

      <div aria-label="Incoming purchase order summary" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onOpenTrackingTab('all')}
          className={`${CARD_CLS} flex items-center justify-between p-3.5 text-left transition-colors hover:border-[#0D9488] hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
            activeTab === 'tracking' && poStatusFilter === 'all' ? 'ring-2 ring-[#0F766E]' : ''
          }`}
        >
          <div>
            <p className="text-xs font-medium text-[#475569]">Total Incoming Orders</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F172A]">
              {poCounts.totalIncoming}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">
              {formatINR(poCounts.totalIncomingValue)} tracked in pipeline
            </p>
          </div>
          <span className="rounded-lg bg-slate-100 p-2 text-[#0F172A]">
            <Truck className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenTrackingTab('confirmed')}
          className={`${CARD_CLS} flex items-center justify-between p-3.5 text-left transition-colors hover:border-[#047857] hover:bg-emerald-50/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
            activeTab === 'tracking' && poStatusFilter === 'confirmed'
              ? 'ring-2 ring-[#047857]'
              : ''
          }`}
        >
          <div>
            <p className="text-xs font-medium text-[#475569]">Confirmed Orders</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#047857]">
              {poCounts.confirmed}
            </p>
            <p className="mt-0.5 text-[11px] text-[#475569]">On-schedule supplier dispatch</p>
          </div>
          <span className="rounded-lg bg-emerald-50 p-2 text-[#047857]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenTrackingTab('delayed')}
          className={`${CARD_CLS} flex items-center justify-between p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
            poCounts.delayed > 0
              ? 'border-red-200 bg-red-50/40 hover:border-[#DC2626] hover:bg-red-50/70'
              : 'hover:border-slate-300 hover:bg-slate-50/70'
          } ${activeTab === 'tracking' && poStatusFilter === 'delayed' ? 'ring-2 ring-[#B91C1C]' : ''}`}
        >
          <div>
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-semibold text-[#0F172A]">Delayed Orders</p>
              {poCounts.delayed > 0 && (
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                  +{poCounts.maxDelayDays}d max
                </span>
              )}
            </div>
            <p
              className={`mt-1 text-xl font-semibold tabular-nums ${
                poCounts.delayed > 0 ? 'text-[#B91C1C]' : 'text-[#0F172A]'
              }`}
            >
              {poCounts.delayed}
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[#B91C1C]">
              {poCounts.delayed > 0 ? 'Click to filter delayed deliveries →' : 'No supplier delays detected'}
            </p>
          </div>
          <span
            className={`rounded-lg p-2 ${
              poCounts.delayed > 0 ? 'bg-red-100 text-[#B91C1C]' : 'bg-slate-100 text-[#475569]'
            }`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      </div>
    </>
  );
}
