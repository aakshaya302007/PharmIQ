import React from 'react';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../ui/States';
import { CARD_CLS } from './procurementConfig';

const TH_BASE = 'sticky top-0 z-10 bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]';

function getReasonText(rec) {
  return rec.redistribution_offset_quantity > 0
    ? `Reduced by ${Math.round(rec.redistribution_offset_quantity)} ${rec.unit} via redistribution first.`
    : `30-day replenishment above ${rec.current_usable_stock} ${rec.unit} usable stock.`;
}

/**
 * Tab panel displaying optimal 30-day procurement recommendations across facilities.
 */
export function ProcurementRecommendationsPanel({
  loading,
  error,
  onRetry,
  filteredRecs,
  expandedKey,
  onToggleExpand,
  onSelectPendingPo,
}) {
  return (
    <div
      id="panel-procurement-recommendations"
      role="tabpanel"
      aria-labelledby="tab-procurement-recommendations"
      className="space-y-4"
    >
      <p className="text-xs font-medium text-[#475569]">
        Recommended quantities subtract feasible inter-facility transfers first. Select{' '}
        <strong className="text-[#0F172A]">Review Procurement</strong> before simulating a purchase
        order.
      </p>

      {loading ? (
        <LoadingState message="Calculating optimal procurement quantities..." />
      ) : error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : filteredRecs.length === 0 ? (
        <EmptyState
          title="No procurement orders needed"
          description="Current stock and redistributions cover 30-day demand."
        />
      ) : (
        <div className={CARD_CLS}>
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className={`${TH_BASE} w-[21%]`}>Medicine &amp; Facility</th>
                  <th className={`${TH_BASE} w-[10%] text-right`}>Rec. Qty</th>
                  <th className={`${TH_BASE} w-[10%] text-right`}>Est. Cost</th>
                  <th className={`${TH_BASE} w-[6%] text-right`}>Lead</th>
                  <th className={`${TH_BASE} w-[10%]`}>Urgency</th>
                  <th className={`${TH_BASE} w-[18%]`}>Reason</th>
                  <th className={`${TH_BASE} w-[25%] text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredRecs.map((r) => {
                  const key = `${r.facility_id}-${r.medicine_id}`;
                  const isOpen = expandedKey === key;
                  return (
                    <tr key={key} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-2.5 py-2.5 align-top">
                        <div className="break-words font-medium text-[#0F172A]">{r.medicine_name}</div>
                        <div className="break-words text-[11px] text-[#475569]">
                          {r.facility_name} · Order by {r.suggested_order_date}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-semibold text-[#0F172A]">
                        {Math.round(r.recommended_quantity)} {r.unit}
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                        {formatINR(r.estimated_cost)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
                        {r.supplier_lead_time_days}d
                      </td>
                      <td className="px-2.5 py-2.5 align-top">
                        <StatusBadge status={r.urgency} />
                      </td>
                      <td className="break-words px-2.5 py-2.5 align-top text-[#475569]">
                        {getReasonText(r)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right align-top">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`Review procurement for ${r.medicine_name}`}
                            onClick={() => onToggleExpand(isOpen ? null : key)}
                            className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                          >
                            Review Procurement
                          </button>
                          <Button size="sm" onClick={() => onSelectPendingPo(r)}>
                            Simulate PO
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {filteredRecs.map((r) => {
              const key = `${r.facility_id}-${r.medicine_id}`;
              const isOpen = expandedKey === key;
              return (
                <div key={key} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A]">{r.medicine_name}</p>
                      <p className="text-[#475569]">
                        {r.facility_name} · Order by {r.suggested_order_date}
                      </p>
                    </div>
                    <StatusBadge status={r.urgency} />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <span>
                      Qty:{' '}
                      <strong className="tabular-nums">
                        {Math.round(r.recommended_quantity)} {r.unit}
                      </strong>
                    </span>
                    <span className="text-right tabular-nums">
                      Est.: <strong>{formatINR(r.estimated_cost)}</strong>
                    </span>
                  </div>
                  <p className="text-[#475569]">{getReasonText(r)}</p>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`Review procurement for ${r.medicine_name}`}
                      onClick={() => onToggleExpand(isOpen ? null : key)}
                      className="text-[11px] font-medium text-[#0F766E] hover:underline"
                    >
                      Review Procurement
                    </button>
                    <Button variant="secondary" size="sm" onClick={() => onSelectPendingPo(r)}>
                      Simulate PO
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
