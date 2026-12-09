import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { DetailModal } from '../ui/DetailModal';

/**
 * Centered modal displaying FEFO consumption math, eligibility checks, and partner options for a batch.
 */
export function ExpiryBatchModal({ selectedBatch, onClose }) {
  return (
    <DetailModal
      open={Boolean(selectedBatch)}
      onOpenChange={(open) => !open && onClose()}
      title={
        selectedBatch
          ? `Batch Review — ${selectedBatch.medicine_name} (${selectedBatch.strength})`
          : ''
      }
      subtitle={
        selectedBatch
          ? `${selectedBatch.facility_name} · Batch ${selectedBatch.batch_number} · Expires ${selectedBatch.expiry_date}`
          : ''
      }
      headerBadge={selectedBatch ? <StatusBadge status={selectedBatch.expiry_risk} /> : null}
      closeLabel="Close batch review modal"
      footer={
        selectedBatch && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/inventory?facilityId=${selectedBatch.facility_id}&medicineId=${selectedBatch.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-slate-50"
              >
                Inspect in Inventory →
              </Link>
              {selectedBatch.days_until_expiry >= 0 && (
                <Link
                  to={`/redistribution?medicineId=${encodeURIComponent(selectedBatch.medicine_id)}&batchId=${encodeURIComponent(selectedBatch.batch_id)}&donorFacilityId=${encodeURIComponent(selectedBatch.facility_id)}`}
                  className="inline-flex h-8 items-center rounded-md bg-[#0F766E] px-3 text-xs font-medium text-white hover:bg-[#115E59]"
                >
                  {selectedBatch.redistribution_eligible
                    ? 'Explore Redistribution →'
                    : 'Inspect Eligibility Assessment →'}
                </Link>
              )}
            </div>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        )
      }
    >
      {selectedBatch && (
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Batch On-Hand</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                {Math.round(selectedBatch.batch_on_hand_qty ?? selectedBatch.remaining_quantity)}{' '}
                {selectedBatch.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Reserved / In Transit</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#2563EB]">
                {Math.round(selectedBatch.batch_reserved_qty || 0)} res ·{' '}
                {Math.round(selectedBatch.batch_in_transit_qty || 0)} transit
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Unreserved Excess</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#B45309]">
                {selectedBatch.estimated_unused_quantity} {selectedBatch.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Whole Transferable</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F766E]">
                {Math.round(selectedBatch.transferable_surplus_qty || 0)} {selectedBatch.unit}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="font-semibold text-[#0F172A]">FEFO Consumption Math</p>
              <p className="mt-1 text-[#475569]">
                Unreserved available:{' '}
                <strong>
                  {selectedBatch.available_quantity} {selectedBatch.unit}
                </strong>{' '}
                · Expected local demand ({selectedBatch.donor_daily_demand}/d over{' '}
                {Math.max(0, selectedBatch.days_until_expiry)}d):{' '}
                <strong>
                  {selectedBatch.expected_consumption_before_expiry} {selectedBatch.unit}
                </strong>{' '}
                · Potential wastage:{' '}
                <strong className="text-[#DC2626]">
                  {formatINR(selectedBatch.potential_wastage_value)}
                </strong>
                .
              </p>
              <p className="mt-1.5 text-[#475569]">
                Donor usable:{' '}
                <strong>
                  {selectedBatch.donor_usable_stock} {selectedBatch.unit}
                </strong>{' '}
                (safety floor: {selectedBatch.donor_min_buffer} {selectedBatch.unit})
              </p>
            </div>

            <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="font-semibold text-[#0F172A]">
                Eligibility Status: {selectedBatch.eligibility_status}
              </p>
              <ul className="mt-1.5 list-inside list-disc space-y-0.5 text-[11px] text-[#475569]">
                {(selectedBatch.eligibility_reasons || []).map((r, idx) => (
                  <li key={idx}>{r}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="rounded-md border border-[#E2E8F0] bg-white p-3">
            <p className="font-semibold text-[#0F172A]">
              {selectedBatch.redistribution_eligible
                ? 'Eligible Partner Destination'
                : 'Handling & Next Actions'}
            </p>
            {selectedBatch.eligible_recipients?.length > 0 ? (
              <p className="mt-1 text-[#475569]">
                Best partner:{' '}
                <strong className="text-[#0F172A]">
                  {selectedBatch.eligible_recipients[0].facility_name}
                </strong>{' '}
                (max {Math.round(selectedBatch.eligible_recipients[0].max_transfer_qty)}{' '}
                {selectedBatch.unit}, ETA {selectedBatch.eligible_recipients[0].transit_hours}h,{' '}
                {formatINR(selectedBatch.eligible_recipients[0].transport_cost_inr)}, rescues{' '}
                <strong className="text-[#047857]">
                  {formatINR(selectedBatch.eligible_wastage_savings_inr)}
                </strong>
                ).
              </p>
            ) : (
              <p className="mt-1 text-[#475569]">
                {(selectedBatch.alternative_actions || []).join(' ') || selectedBatch.explanation}
              </p>
            )}
            {selectedBatch.handling_restriction && (
              <p className="mt-2 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50 p-2 text-[11px] font-medium text-[#92400E]">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{selectedBatch.handling_restriction}</span>
              </p>
            )}
          </div>
        </div>
      )}
    </DetailModal>
  );
}
