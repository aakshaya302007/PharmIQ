import React from 'react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { DetailModal } from '../ui/DetailModal';

/**
 * Centered modal displaying stockout forecast drivers, supporting evidence, and action shortcuts.
 */
export function StockoutDetailModal({ detailRow, horizon, onClose }) {
  return (
    <DetailModal
      open={Boolean(detailRow)}
      onOpenChange={(open) => !open && onClose()}
      title={
        detailRow ? `Stockout Prediction — ${detailRow.medicine_name} (${detailRow.strength})` : ''
      }
      subtitle={detailRow ? `${detailRow.facility_name} · ${horizon}-day demand horizon` : ''}
      headerBadge={detailRow ? <StatusBadge status={detailRow.risk_level} /> : null}
      closeLabel="Close stockout prediction modal"
      footer={
        detailRow && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Link
                to={`/redistribution?recipientFacilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md bg-[#0F766E] px-3 font-medium text-white hover:bg-[#115E59]"
              >
                Check Transfer Solutions →
              </Link>
              <Link
                to={`/procurement?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#2563EB] hover:bg-blue-50"
              >
                Check Procurement Plan →
              </Link>
              <Link
                to={`/inventory?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#0F172A] hover:bg-slate-50"
              >
                Inspect Inventory Batches →
              </Link>
            </div>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        )
      }
    >
      {detailRow && (
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Usable Stock</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                {detailRow.current_usable_stock} {detailRow.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Daily Demand</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                {detailRow.predicted_daily_demand}/day
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Days Until Stockout</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#DC2626]">
                {detailRow.days_until_stockout !== null
                  ? `${detailRow.days_until_stockout} days`
                  : 'Adequate'}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">{horizon}-Day Shortage Gap</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#B45309]">
                {Math.round(detailRow.projected_shortage_quantity || 0)} {detailRow.unit}
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-[#0F172A]">Risk</dt>
              <dd className="mt-0.5 text-[#475569]">{detailRow.explanation.risk}</dd>
            </div>
            <div>
              <dt className="font-semibold text-[#0F172A]">Reason</dt>
              <dd className="mt-0.5 text-[#475569]">{detailRow.explanation.reason}</dd>
            </div>
            <div>
              <dt className="font-semibold text-[#0F172A]">Recommended Action</dt>
              <dd className="mt-0.5 text-[#475569]">{detailRow.explanation.recommended_action}</dd>
            </div>
            <div>
              <dt className="font-semibold text-[#0F172A]">Expected Impact</dt>
              <dd className="mt-0.5 text-[#475569]">{detailRow.explanation.expected_impact}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-semibold text-[#0F172A]">Supporting Evidence &amp; Uncertainty</dt>
              <dd className="mt-0.5 text-[#475569]">
                {detailRow.explanation.supporting_evidence} Forecast rate may contain decimals;
                physical transfer &amp; procurement quantities use whole units.
              </dd>
            </div>
          </dl>
        </div>
      )}
    </DetailModal>
  );
}
