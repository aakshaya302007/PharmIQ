import React from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../ui/States';
import { CARD_CLS, isDelayedPo } from './procurementConfig';

/**
 * Tab panel displaying tracked incoming and simulated purchase orders with delay callouts.
 */
export function PurchaseOrderTrackingPanel({
  loading,
  error,
  onRetry,
  filteredPos,
  scopedPosCount,
  poCounts,
  poStatusFilter,
  onShowDelayedOnly,
  hasActiveFilters,
  onClearFilters,
}) {
  return (
    <section
      id="panel-purchase-order-tracking"
      role="tabpanel"
      aria-labelledby="tab-purchase-order-tracking"
      className="space-y-3.5"
    >
      {poCounts.delayed > 0 && (
        <div
          aria-label="Delivery delay warning"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3.5 py-2.5 text-xs text-[#991B1B]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
            <span>
              <strong>{poCounts.delayed}</strong> delayed incoming purchase order
              {poCounts.delayed === 1 ? '' : 's'} detected (up to{' '}
              <strong>+{poCounts.maxDelayDays} days</strong> supplier delay). Forecasted shortfalls
              automatically account for revised delivery dates.
            </span>
          </div>
          {poStatusFilter !== 'delayed' && (
            <button
              type="button"
              onClick={onShowDelayedOnly}
              className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B91C1C] hover:bg-red-50"
            >
              Show Delayed Only
            </button>
          )}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading tracked purchase orders..." />
      ) : error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : filteredPos.length === 0 ? (
        <EmptyState
          title="No matching purchase orders"
          description="No incoming or simulated purchase orders match the current filters."
          action={
            hasActiveFilters ? (
              <Button size="sm" variant="secondary" onClick={onClearFilters}>
                Clear Filters
              </Button>
            ) : null
          }
        />
      ) : (
        <div className={`${CARD_CLS} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Tracked Incoming &amp; Simulated Purchase Orders
            </h2>
            <span className="text-[11px] text-[#475569] tabular-nums">
              Showing {filteredPos.length} of {scopedPosCount} orders
            </span>
          </div>

          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="w-[18%] py-2 pr-2.5">Medicine</th>
                  <th className="w-[17%] px-2.5 py-2">Facility</th>
                  <th className="w-[17%] px-2.5 py-2">Supplier</th>
                  <th className="w-[11%] px-2.5 py-2 text-right">Qty</th>
                  <th className="w-[11%] px-2.5 py-2 text-right">Total (INR)</th>
                  <th className="w-[15%] px-2.5 py-2">Delivery</th>
                  <th className="w-[11%] px-2.5 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredPos.map((po) => {
                  const delayed = isDelayedPo(po);
                  return (
                    <tr
                      key={po.id}
                      className={`transition-colors ${
                        delayed ? 'bg-red-50/35 hover:bg-red-50/60' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="break-words py-2.5 pr-2.5 font-medium text-[#0F172A]">
                        <div>{po.medicine_name}</div>
                        {po.is_simulated ? (
                          <span className="text-[10px] font-normal text-[#475569]">Simulated PO</span>
                        ) : null}
                      </td>
                      <td className="break-words px-2.5 py-2.5">{po.facility_name}</td>
                      <td className="break-words px-2.5 py-2.5 text-[#475569]">{po.supplier_name}</td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums">
                        {po.quantity} {po.unit}
                      </td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums font-medium text-[#0F172A]">
                        {formatINR(po.total_cost)}
                      </td>
                      <td className="px-2.5 py-2.5 tabular-nums">
                        <div className="inline-flex items-center gap-1 text-[#0F172A]">
                          <Clock className="h-3 w-3 shrink-0 text-[#475569]" aria-hidden="true" />
                          <span>{po.expected_delivery_date}</span>
                        </div>
                        {Number(po.delay_days || 0) > 0 && (
                          <div className="mt-0.5">
                            <span className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                              +{po.delay_days}d delay
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5">
                        <StatusBadge status={delayed ? 'delayed' : po.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {filteredPos.map((po) => {
              const delayed = isDelayedPo(po);
              return (
                <div
                  key={po.id}
                  className={`space-y-1.5 py-3 text-xs ${delayed ? 'rounded-md bg-red-50/40 px-2.5' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-[#0F172A]">{po.medicine_name}</span>
                    <StatusBadge status={delayed ? 'delayed' : po.status} />
                  </div>
                  <p className="text-[#475569]">
                    {po.facility_name} · {po.supplier_name}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                    <span>
                      {po.quantity} {po.unit} · <strong>{formatINR(po.total_cost)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span>{po.expected_delivery_date}</span>
                      {Number(po.delay_days || 0) > 0 && (
                        <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                          +{po.delay_days}d delay
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
