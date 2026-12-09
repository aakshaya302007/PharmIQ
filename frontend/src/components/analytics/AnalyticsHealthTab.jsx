import React from 'react';
import { Link } from 'react-router-dom';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

/**
 * Facility Health Breakdown & Risk Drivers tab panel with clickable per-facility SKU drivers.
 */
export function AnalyticsHealthTab({ facilitiesHealth, activeFacObj, onSelectFacility }) {
  return (
    <div id="panel-analytics-health" role="tabpanel" aria-labelledby="tab-analytics-health">
      <section className={`${CARD_CLS} p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Facility Health Breakdown &amp; Risk Drivers
            </h2>
            <p className="text-xs text-[#475569]">
              Exact SKU counts (safe / total) across stockout risk, 60-day FEFO expiry exposure, and
              overall composite safety.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                <th className="px-3 py-2">Facility</th>
                <th className="px-3 py-2 text-right">Stockout Safe</th>
                <th className="px-3 py-2 text-right">Expiry Safe (60d)</th>
                <th className="px-3 py-2 text-right">Composite Safe</th>
                <th className="px-3 py-2 text-right">Wastage Risk</th>
                <th className="px-3 py-2 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {facilitiesHealth.map((fh) => {
                const isSel = activeFacObj?.facility_id === fh.facility_id;
                return (
                  <tr
                    key={fh.facility_id}
                    className={`transition-colors hover:bg-slate-50 ${isSel ? 'bg-teal-50/40' : ''}`}
                  >
                    <td className="px-3 py-2 font-medium text-[#0F172A]">
                      {fh.facility_name}{' '}
                      <span className="text-[#475569]">({fh.facility_code})</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="font-semibold text-[#2563EB]">{fh.stockout_health_pct}%</span>{' '}
                      <span className="text-[11px] text-[#475569]">
                        ({fh.stockout_safe_count}/{fh.total_items})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="font-semibold text-[#0F766E]">{fh.expiry_health_pct}%</span>{' '}
                      <span className="text-[11px] text-[#475569]">
                        ({fh.expiry_safe_count}/{fh.total_items})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="font-semibold text-[#047857]">{fh.overall_safety_pct}%</span>{' '}
                      <span className="text-[11px] text-[#475569]">
                        ({fh.overall_safe_count}/{fh.total_items})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-[#DC2626]">
                      {formatINR(fh.wastage_risk_inr)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectFacility(fh.facility_id)}
                        className="rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-teal-50"
                      >
                        {isSel ? 'Viewing Risks' : `View Risks (${(fh.risk_medicines || []).length})`}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {activeFacObj && (
          <div className="mt-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-[#0F172A]">
                Risk Contributors at {activeFacObj.facility_name} (
                {(activeFacObj.risk_medicines || []).length} SKU records flagged)
              </p>
              <div className="flex gap-2">
                <Link
                  to={`/stockouts?facilityId=${activeFacObj.facility_id}`}
                  className="text-[11px] font-medium text-[#0F766E] hover:underline"
                >
                  Stockouts at {activeFacObj.facility_code} →
                </Link>
                <Link
                  to={`/expiry?facilityId=${activeFacObj.facility_id}`}
                  className="text-[11px] font-medium text-[#0F766E] hover:underline"
                >
                  Expiry at {activeFacObj.facility_code} →
                </Link>
              </div>
            </div>
            {activeFacObj.risk_medicines.length === 0 ? (
              <p className="text-[#047857]">
                All monitored SKUs at {activeFacObj.facility_name} pass both stockout safety and
                60-day FEFO expiry checks.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {activeFacObj.risk_medicines.slice(0, 9).map((m) => (
                  <div
                    key={m.medicine_id}
                    className="flex flex-col justify-between rounded border border-[#E2E8F0] bg-white p-2.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-1.5">
                        <p className="font-medium text-[#0F172A]">
                          {m.medicine_name} ({m.strength})
                        </p>
                        <StatusBadge status={m.stockout_risk} />
                      </div>
                      <p className="mt-1 text-[11px] text-[#475569]">
                        Usable: {m.usable_stock} {m.unit} · Days left:{' '}
                        {m.days_until_stockout !== null ? `${m.days_until_stockout}d` : 'N/A'} ·
                        Expiry: {m.expiry_risk}
                      </p>
                    </div>
                    <div className="mt-2 flex gap-2 text-[11px]">
                      <Link
                        to={`/stockouts?facilityId=${activeFacObj.facility_id}&medicineId=${m.medicine_id}`}
                        className="font-medium text-[#0F766E] hover:underline"
                      >
                        Stockout Detail
                      </Link>
                      <Link
                        to={`/inventory?facilityId=${activeFacObj.facility_id}&medicineId=${m.medicine_id}`}
                        className="font-medium text-[#475569] hover:text-[#0F172A] hover:underline"
                      >
                        Inventory
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
