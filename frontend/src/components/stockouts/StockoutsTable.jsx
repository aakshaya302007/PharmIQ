import React from 'react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const TH_CLS = 'sticky top-0 z-10 bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]';

function formatDaysUntilStockout(row) {
  if (row.days_until_stockout !== null) return `${row.days_until_stockout}d`;
  return row.data_quality === 'insufficient' ? 'Insuff. data' : 'No demand';
}

function isUrgentTier(riskLevel) {
  return riskLevel === 'Critical' || riskLevel === 'High';
}

/**
 * Desktop predictions table, mobile stacked cards, and pagination controls.
 */
export function StockoutsTable({
  data,
  selectedItem,
  onSelectItem,
  expandedKey,
  onToggleExpand,
  page,
  onPageChange,
}) {
  return (
    <div className={CARD_CLS}>
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left text-xs">
          <thead>
            <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
              <th className={`${TH_CLS} w-[22%]`}>Medicine &amp; Facility</th>
              <th className={`${TH_CLS} w-[11%] text-right`}>Usable Stock</th>
              <th className={`${TH_CLS} w-[9%] text-right`}>Daily Est.</th>
              <th className={`${TH_CLS} w-[8%] text-right`}>Days Left</th>
              <th className={`${TH_CLS} w-[11%] text-right`}>Shortfall</th>
              <th className={`${TH_CLS} w-[10%]`}>Risk</th>
              <th className={`${TH_CLS} w-[29%] text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {data.items.map((row) => {
              const rowKey = `${row.facility_id}-${row.medicine_id}`;
              const isOpen = expandedKey === rowKey;
              const isSelected =
                selectedItem?.facility_id === row.facility_id &&
                selectedItem?.medicine_id === row.medicine_id;

              return (
                <tr
                  key={rowKey}
                  onClick={() => onSelectItem(row)}
                  className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                    isSelected ? 'bg-teal-50/50' : ''
                  }`}
                >
                  <td className="px-2.5 py-2.5 align-top">
                    <div className="break-words font-medium text-[#0F172A]">{row.medicine_name}</div>
                    <div className="break-words text-[11px] text-[#475569]">
                      {row.facility_name} ({row.facility_code})
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium">
                    {row.usable_stock} {row.unit}
                  </td>
                  <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                    {row.predicted_daily_demand}/d
                  </td>
                  <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-semibold">
                    {formatDaysUntilStockout(row)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                    {row.actionable_shortage_units > 0
                      ? `${row.actionable_shortage_units} ${row.unit}`
                      : '0'}
                  </td>
                  <td className="px-2.5 py-2.5 align-top">
                    <StatusBadge status={row.risk_level} />
                  </td>
                  <td
                    className="px-2.5 py-2.5 text-right align-top"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-col items-end gap-1.5">
                      <span className="break-words text-[11px] text-[#475569]">
                        {row.recommended_action}
                      </span>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={`View prediction for ${row.medicine_name} at ${row.facility_name}`}
                          onClick={() => {
                            onSelectItem(row);
                            onToggleExpand(isOpen ? null : rowKey);
                          }}
                          className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                        >
                          View Prediction
                        </button>
                        {isUrgentTier(row.risk_level) && (
                          <Link
                            to={`/redistribution?recipientFacilityId=${encodeURIComponent(row.facility_id)}&medicineId=${encodeURIComponent(row.medicine_id)}`}
                            className="inline-flex h-7 items-center rounded-md border border-[#0F766E] bg-[#0F766E] px-2 text-[11px] font-medium text-white transition-colors hover:bg-[#115E59]"
                          >
                            Explore Solutions
                          </Link>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-[#E2E8F0] md:hidden">
        {data.items.map((row) => {
          const rowKey = `${row.facility_id}-${row.medicine_id}`;
          const isOpen = expandedKey === rowKey;
          return (
            <div key={rowKey} onClick={() => onSelectItem(row)} className="space-y-2 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#0F172A]">{row.medicine_name}</p>
                  <p className="text-[#475569]">
                    {row.facility_name} ({row.facility_code})
                  </p>
                </div>
                <StatusBadge status={row.risk_level} />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <span>
                  Usable:{' '}
                  <strong className="tabular-nums">
                    {row.usable_stock} {row.unit}
                  </strong>
                </span>
                <span className="text-right tabular-nums">
                  Daily: <strong>{row.predicted_daily_demand}/d</strong>
                </span>
                <span>
                  Days Left:{' '}
                  <strong className="tabular-nums">
                    {row.days_until_stockout !== null ? `${row.days_until_stockout}d` : 'N/A'}
                  </strong>
                </span>
                <span className="text-right tabular-nums">
                  Shortfall:{' '}
                  <strong>
                    {row.actionable_shortage_units > 0
                      ? `${row.actionable_shortage_units} ${row.unit}`
                      : '0'}
                  </strong>
                </span>
              </div>
              <div
                className="flex items-center justify-between pt-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={`View prediction for ${row.medicine_name} at ${row.facility_name}`}
                  onClick={() => onToggleExpand(isOpen ? null : rowKey)}
                  className="text-[11px] font-medium text-[#0F766E] hover:underline"
                >
                  View Prediction
                </button>
                {isUrgentTier(row.risk_level) && (
                  <Link
                    to="/redistribution"
                    className="rounded border border-[#0F766E] px-2 py-0.5 text-[11px] font-medium text-[#0F766E]"
                  >
                    Resolve
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
        <span>
          Page {data.page} of {data.total_pages} ({data.total} predictions)
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= data.total_pages}
            onClick={() => onPageChange(Math.min(data.total_pages, page + 1))}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
