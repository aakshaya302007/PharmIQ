import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowLeftRight, ArrowRight, CalendarClock } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../ui/ExplainabilityCard';
import { EmptyState } from '../ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

/**
 * Urgent priority actions list card on the Supply Network Overview page.
 */
export function PriorityActionsCard({ priorityActions, pendingRedistributions }) {
  return (
    <section
      aria-label="Priority supply actions"
      className={`${CARD_CLS} flex flex-col p-3.5 lg:col-span-5`}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">Priority Actions</h2>
          <p className="text-xs text-[#475569]">Immediate stockout, expiry &amp; transfer items</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link to="/expiry" className="text-xs font-medium text-[#0F766E] hover:underline">
            Expiry
          </Link>
          <Link
            to="/redistribution"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
          >
            <span>Transfers ({pendingRedistributions})</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {priorityActions.length === 0 ? (
        <EmptyState
          title="No urgent alerts"
          description="All monitored medicines have adequate coverage."
        />
      ) : (
        <ul className="divide-y divide-[#E2E8F0]">
          {priorityActions.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2.5 py-2 transition-colors hover:bg-slate-50/70"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <StatusBadge status={item.severity} />
                  <p className="truncate text-xs font-semibold text-[#0F172A]">{item.title}</p>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[#475569]">{item.subtitle}</p>
              </div>
              <Link
                to={item.route}
                className="shrink-0 rounded-md border border-[#0F766E] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F766E] transition-colors hover:bg-teal-50"
              >
                {item.route.startsWith('/redistribution') ? 'Review Transfer' : 'Review Alert'}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Facility Inventory Health horizontal segmented progress bars section.
 */
export function FacilityHealthCard({ facilityHealth }) {
  return (
    <section aria-label="Facility inventory health" className={`${CARD_CLS} p-3.5 lg:col-span-5`}>
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#0F172A]">Facility Inventory Health</h2>
        </div>
        <Link to="/inventory" className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]">
          Manage Stock
        </Link>
      </div>
      <div className="space-y-3">
        {facilityHealth.map((fh) => {
          const tot = fh.total_items || 1;
          const critPct = (fh.critical / tot) * 100;
          const highPct = (fh.high / tot) * 100;
          const modPct = (fh.moderate / tot) * 100;
          const lowPct = (fh.low / tot) * 100;
          return (
            <div key={fh.facility_id} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <Link
                  to={`/stockouts?facilityId=${fh.facility_id}`}
                  className="truncate font-medium text-[#0F172A] hover:text-[#0F766E] hover:underline"
                >
                  {fh.facility_name} <span className="text-[#475569]">({fh.facility_code})</span>
                </Link>
                <span className="shrink-0 tabular-nums text-[11px] text-[#475569]">
                  {fh.healthy_pct}% stockout safe ({fh.stockout_safe_count ?? fh.low + fh.moderate}/
                  {tot}) · {fh.expiry_health_pct ?? fh.healthy_pct}% expiry safe
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                {lowPct > 0 && (
                  <div style={{ width: `${lowPct}%` }} className="bg-[#059669]" title="Low risk" />
                )}
                {modPct > 0 && (
                  <div style={{ width: `${modPct}%` }} className="bg-[#2563EB]" title="Moderate" />
                )}
                {highPct > 0 && (
                  <div style={{ width: `${highPct}%` }} className="bg-[#D97706]" title="High risk" />
                )}
                {critPct > 0 && (
                  <div style={{ width: `${critPct}%` }} className="bg-[#DC2626]" title="Critical" />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <HowCalculatedToggle
        description="Separates 14-day Stockout Health ((Low + Moderate) / Total SKUs) from 60-day FEFO Expiry Health."
        formula="Stockout Health = stockout_safe_count ÷ total_skus × 100"
        note="Click any facility name to inspect its stockout predictions, or visit Reports & Analytics for composite SKU safety."
      />
    </section>
  );
}

/**
 * Compact Redistribution Opportunities and Expiry Risk Summary cards on Overview.
 */
export function OverviewSecondarySummaries({ redistributionSummary, expirySummary }) {
  return (
    <>
      <section
        aria-label="Redistribution opportunities"
        className={`${CARD_CLS} flex flex-col justify-between p-3.5 lg:col-span-4`}
      >
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#0F172A]">Redistribution Opportunities</h2>
            </div>
            <Link
              to="/redistribution"
              className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]"
            >
              Open
            </Link>
          </div>
          <p className="text-xs text-[#475569]">
            <strong>{redistributionSummary?.pending_count || 0}</strong> constraint-validated
            transfers ready:
          </p>
          <UnitBreakdownBadges byUnit={redistributionSummary?.relief_by_unit} maxItems={3} />
          <ul className="mt-2.5 divide-y divide-[#E2E8F0]">
            {(redistributionSummary?.top_proposals || []).map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2 text-xs">
                <div className="min-w-0">
                  <Link
                    to={`/redistribution?proposalId=${p.id}`}
                    className="block truncate font-medium text-[#0F172A] hover:text-[#0F766E] hover:underline"
                  >
                    {p.medicine_name}
                  </Link>
                  <p className="text-[11px] text-[#475569]">
                    {p.donor_code} → {p.recipient_code} · {Math.round(p.quantity)} {p.unit}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums text-[11px] font-medium text-[#0F766E]">
                  {formatINR(p.transport_cost_inr)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        aria-label="Expiry risk summary"
        className={`${CARD_CLS} flex flex-col justify-between p-3.5 lg:col-span-3`}
      >
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#0F172A]">Expiry Risk Summary</h2>
            </div>
            <Link to="/expiry" className="text-xs font-medium text-[#0F766E] hover:text-[#115E59]">
              Inspect
            </Link>
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="rounded-md bg-[#F5F7FA] p-2.5">
              <p className="text-[#475569]">At-Risk Value (45d)</p>
              <p className="mt-0.5 text-base font-semibold text-[#B91C1C] tabular-nums">
                {formatINR(expirySummary?.total_potential_wastage_value || 0)}
              </p>
            </div>
            <div className="rounded-md bg-[#F5F7FA] p-2.5">
              <p className="text-[#475569]">Eligible FEFO Rescue</p>
              <p className="mt-0.5 text-base font-semibold text-[#0F766E] tabular-nums">
                {Math.round(expirySummary?.eligible_redistribution_units || 0)} units
              </p>
            </div>
          </div>
        </div>
        <Link
          to="/expiry"
          className="mt-3 inline-flex items-center justify-center rounded-md border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-slate-50"
        >
          Review Expiring Batches
        </Link>
      </section>
    </>
  );
}
