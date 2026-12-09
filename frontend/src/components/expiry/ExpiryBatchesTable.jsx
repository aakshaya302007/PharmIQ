import React from 'react';
import { Link } from 'react-router-dom';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const TH_CLS = 'sticky top-0 z-10 bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]';

function getExploreUrl(batch) {
  return `/redistribution?medicineId=${encodeURIComponent(batch.medicine_id)}&batchId=${encodeURIComponent(batch.batch_id)}&donorFacilityId=${encodeURIComponent(batch.facility_id)}`;
}

function getTimelineBarClass(batch) {
  if (batch.days_until_expiry < 0 || batch.expiry_risk === 'Critical') return 'h-full bg-[#DC2626]';
  if (batch.expiry_risk === 'Warning') return 'h-full bg-[#D97706]';
  return 'h-full bg-[#0D9488]';
}

function ExpiryBatchDesktopRow({ batch, windowDays, isOpen, onToggleExpand }) {
  const timelinePct = Math.max(0, Math.min(100, (batch.days_until_expiry / windowDays) * 100));
  const exploreUrl = getExploreUrl(batch);

  return (
    <tr className="transition-colors hover:bg-slate-50/80">
      <td className="px-2.5 py-2.5 align-top">
        <div className="break-words font-medium text-[#0F172A]">
          {batch.medicine_name}{' '}
          <span className="text-[11px] font-normal text-[#475569]">({batch.strength})</span>
        </div>
        <div className="break-all font-mono text-[11px] text-[#475569]">{batch.batch_number}</div>
        {batch.storage_requirement === 'controlled' && (
          <span className="mt-0.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
            Controlled Handling
          </span>
        )}
        {batch.storage_requirement === 'cold_chain' && (
          <span className="mt-0.5 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
            Cold Chain (2–8°C)
          </span>
        )}
      </td>
      <td className="break-words px-2.5 py-2.5 align-top text-[#0F172A]">{batch.facility_name}</td>
      <td className="px-2.5 py-2.5 align-top tabular-nums">
        <div className="flex items-center justify-between gap-1 text-[11px]">
          <span>{batch.expiry_date}</span>
          <span className="font-medium">
            {batch.days_until_expiry < 0
              ? `${Math.abs(batch.days_until_expiry)}d ago`
              : `${batch.days_until_expiry}d`}
          </span>
        </div>
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div style={{ width: `${timelinePct}%` }} className={getTimelineBarClass(batch)} />
        </div>
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
        {batch.remaining_quantity} {batch.unit}
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium">
        <div>
          {batch.estimated_unused_quantity} {batch.unit}
        </div>
        <div className="text-[11px] text-[#475569]">{formatINR(batch.potential_wastage_value)}</div>
      </td>
      <td className="px-2.5 py-2.5 align-top">
        <StatusBadge status={batch.expiry_risk} />
      </td>
      <td className="px-2.5 py-2.5 text-right align-top">
        <div className="flex flex-col items-end gap-1.5">
          <span
            className={`break-words text-[11px] font-medium ${
              batch.redistribution_eligible ? 'text-[#0F766E]' : 'text-[#475569]'
            }`}
          >
            {batch.recommended_action}
          </span>
          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={`Review batch ${batch.batch_number}`}
              onClick={() => onToggleExpand(isOpen ? null : batch.batch_id)}
              className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
            >
              Review Batch
            </button>
            {batch.days_until_expiry >= 0 && batch.redistribution_eligible && (
              <Link
                to={exploreUrl}
                className="inline-flex h-7 items-center rounded-md border border-[#0F766E] bg-[#0F766E] px-2 text-[11px] font-medium text-white transition-colors hover:bg-[#115E59]"
              >
                Explore Redistribution
              </Link>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

/**
 * Desktop table and mobile stacked cards for FEFO batch expiry and eligibility actions.
 */
export function ExpiryBatchesTable({ batches, windowDays, expandedId, onToggleExpand }) {
  return (
    <div className={CARD_CLS}>
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left text-xs">
          <thead>
            <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
              <th className={`${TH_CLS} w-[18%]`}>Medicine &amp; Batch</th>
              <th className={`${TH_CLS} w-[15%]`}>Facility</th>
              <th className={`${TH_CLS} w-[14%]`}>Expiry Timeline</th>
              <th className={`${TH_CLS} w-[10%] text-right`}>Remaining</th>
              <th className={`${TH_CLS} w-[11%] text-right`}>Unused (INR)</th>
              <th className={`${TH_CLS} w-[9%]`}>Risk</th>
              <th className={`${TH_CLS} w-[23%] text-right`}>Eligibility &amp; Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {batches.map((b) => (
              <ExpiryBatchDesktopRow
                key={b.batch_id}
                batch={b}
                windowDays={windowDays}
                isOpen={expandedId === b.batch_id}
                onToggleExpand={onToggleExpand}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-[#E2E8F0] md:hidden">
        {batches.map((b) => {
          const isOpen = expandedId === b.batch_id;
          const exploreUrl = getExploreUrl(b);
          return (
            <div key={b.batch_id} className="space-y-2 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#0F172A]">{b.medicine_name}</p>
                  <p className="font-mono text-[11px] text-[#475569]">{b.batch_number}</p>
                  <p className="text-[#475569]">{b.facility_name}</p>
                </div>
                <StatusBadge status={b.expiry_risk} />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <span>
                  Remaining:{' '}
                  <strong className="tabular-nums">
                    {b.remaining_quantity} {b.unit}
                  </strong>
                </span>
                <span className="text-right tabular-nums">
                  Expiry: <strong>{b.expiry_date}</strong>
                </span>
                <span>
                  Est. Wastage:{' '}
                  <strong className="tabular-nums text-[#DC2626]">
                    {formatINR(b.potential_wastage_value)}
                  </strong>
                </span>
                <span className="text-right text-[#475569]">{b.eligibility_status}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={`Review batch ${b.batch_number}`}
                  onClick={() => onToggleExpand(isOpen ? null : b.batch_id)}
                  className="rounded border border-[#E2E8F0] px-2 py-1 text-[11px] font-medium text-[#0F172A]"
                >
                  Review Batch
                </button>
                {b.days_until_expiry >= 0 && b.redistribution_eligible && (
                  <Link
                    to={exploreUrl}
                    className="rounded border border-[#0F766E] bg-[#0F766E] px-2 py-1 text-[11px] font-medium text-white"
                  >
                    Explore Redistribution
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
