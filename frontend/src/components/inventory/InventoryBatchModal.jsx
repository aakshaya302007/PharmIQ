import React from 'react';
import { Link } from 'react-router-dom';
import { formatINR, formatINRPrecise } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { DetailModal } from '../ui/DetailModal';

/**
 * Centered modal displaying FEFO batch breakdown and navigation shortcuts for an inventory SKU.
 */
export function InventoryBatchModal({ detailRow, onClose, onAddBatch }) {
  return (
    <DetailModal
      open={Boolean(detailRow)}
      onOpenChange={(open) => !open && onClose()}
      title={detailRow ? `Batch Breakdown — ${detailRow.medicine_name} (${detailRow.strength})` : ''}
      subtitle={
        detailRow
          ? `${detailRow.facility_name} · ${detailRow.batches.length} batches · Safety Stock: ${detailRow.safety_stock} ${detailRow.unit}`
          : ''
      }
      headerBadge={detailRow ? <StatusBadge status={detailRow.stock_status} /> : null}
      closeLabel="Close batch details modal"
      footer={
        detailRow && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/stockouts?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F766E] hover:bg-teal-50"
              >
                Stockout Forecast →
              </Link>
              <Link
                to={`/expiry?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#2563EB] hover:bg-blue-50"
              >
                Expiry Analysis →
              </Link>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => onAddBatch(detailRow)}>
                Add Batch
              </Button>
              <Button size="sm" variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        )
      }
    >
      {detailRow && (
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Available Usable</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                {detailRow.usable_quantity} {detailRow.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Reserved Stock</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#2563EB]">
                {detailRow.reserved_quantity} {detailRow.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Expired Excluded</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#DC2626]">
                {detailRow.expired_quantity} {detailRow.unit}
              </p>
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <p className="text-[11px] text-[#475569]">Usable Valuation</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F766E]">
                {formatINR(detailRow.valuation_inr)}
              </p>
            </div>
          </div>

          <div className="rounded-md border border-[#E2E8F0] bg-white">
            <table className="w-full table-fixed text-left text-[11px]">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-slate-50/70 text-[#475569]">
                  <th className="w-[18%] px-2.5 py-2 font-medium">Batch #</th>
                  <th className="w-[13%] px-2.5 py-2 font-medium">Expiry</th>
                  <th className="w-[14%] px-2.5 py-2 font-medium">Storage</th>
                  <th className="w-[11%] px-2.5 py-2 text-right font-medium">Unit Cost</th>
                  <th className="w-[11%] px-2.5 py-2 text-right font-medium">On Hand</th>
                  <th className="w-[11%] px-2.5 py-2 text-right font-medium">Reserved</th>
                  <th className="w-[11%] px-2.5 py-2 text-right font-medium">Usable</th>
                  <th className="w-[11%] px-2.5 py-2 font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {detailRow.batches.map((b) => (
                  <tr key={b.batch_id}>
                    <td className="break-all px-2.5 py-2 font-mono text-[#0F172A]">{b.batch_number}</td>
                    <td className="px-2.5 py-2 tabular-nums">{b.expiry_date}</td>
                    <td className="px-2.5 py-2 capitalize">
                      {b.storage_condition.replace('_', ' ')}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums">
                      {formatINRPrecise(b.unit_cost)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{b.quantity_on_hand}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{b.quantity_reserved}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums font-medium">
                      {b.available_quantity}
                    </td>
                    <td className="px-2.5 py-2">
                      <StatusBadge status={b.is_expired ? 'Expired' : 'Healthy'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </DetailModal>
  );
}
