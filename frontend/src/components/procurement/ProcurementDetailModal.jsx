import React from 'react';
import { Link } from 'react-router-dom';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { DetailModal } from '../ui/DetailModal';

/**
 * Centered detail modal showing full rationale and contextual links for a procurement plan item.
 */
export function ProcurementDetailModal({ detailRec, onClose, onSimulatePo }) {
  return (
    <DetailModal
      open={Boolean(detailRec)}
      onOpenChange={(open) => !open && onClose()}
      title={detailRec ? `Procurement Plan — ${detailRec.medicine_name}` : ''}
      subtitle={
        detailRec
          ? `${detailRec.facility_name} · Order by ${detailRec.suggested_order_date} · Lead time ${detailRec.supplier_lead_time_days}d`
          : ''
      }
      headerBadge={detailRec ? <StatusBadge status={detailRec.urgency} /> : null}
      closeLabel="Close procurement details modal"
      footer={
        detailRec && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button size="sm" onClick={() => onSimulatePo(detailRec)}>
                Simulate PO
              </Button>
              <Link
                to={`/stockouts?facilityId=${detailRec.facility_id}&medicineId=${detailRec.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#0F766E] hover:bg-teal-50"
              >
                View Stockout Prediction →
              </Link>
              <Link
                to={`/redistribution?recipientFacilityId=${detailRec.facility_id}&medicineId=${detailRec.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 font-medium text-[#2563EB] hover:bg-blue-50"
              >
                Check Redistribution Offsets →
              </Link>
            </div>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        )
      }
    >
      {detailRec && (
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Recommended Order</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                {Math.round(detailRec.recommended_quantity)} {detailRec.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Estimated Cost</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F766E]">
                {formatINR(detailRec.estimated_cost)}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Usable Stock</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                {detailRec.current_usable_stock} {detailRec.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Redistribution Offset</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#2563EB]">
                {Math.round(detailRec.redistribution_offset_quantity || 0)} {detailRec.unit}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[#475569]">
            <p className="font-semibold text-[#0F172A]">Full Rationale</p>
            <p className="mt-1 leading-relaxed">{detailRec.rationale}</p>
            <div className="mt-2.5 flex flex-wrap gap-3 text-[11px]">
              <Link
                to={`/inventory?facilityId=${detailRec.facility_id}&medicineId=${detailRec.medicine_id}`}
                className="font-medium text-[#0F766E] hover:underline"
              >
                View Facility Inventory →
              </Link>
            </div>
          </div>
        </div>
      )}
    </DetailModal>
  );
}
