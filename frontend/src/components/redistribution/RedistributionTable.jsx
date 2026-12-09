import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { CARD_CLS, getRowActionConfig } from './redistributionConfig';

const TH_BASE = 'sticky top-0 z-10 bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]';

function ProposalRow({ proposal, isSelected, onOpen, onActionClick }) {
  const rowAction = getRowActionConfig(proposal.status);
  const reliefVal = Math.round(proposal.expected_shortage_reduction);

  return (
    <tr
      tabIndex={0}
      onClick={() => onOpen(proposal)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(proposal);
        }
      }}
      className={`cursor-pointer transition-colors hover:bg-slate-50 focus-visible:bg-teal-50/40 focus-visible:outline-none ${
        isSelected ? 'bg-teal-50/60' : ''
      }`}
    >
      <td className="px-2.5 py-2.5 align-top">
        <div className="break-words font-medium text-[#0F172A]">{proposal.medicine_name}</div>
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-[#475569]">
          <span>{proposal.strength}</span>
          {proposal.recipient_risk_level === 'Critical' && (
            <span className="font-semibold text-[#B91C1C]">· Urgent</span>
          )}
          {proposal.storage_requirement === 'controlled' && (
            <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-[#B45309]">
              Controlled
            </span>
          )}
          {proposal.proposal_reason_type === 'expiry' && (
            <span className="rounded bg-teal-50 px-1 text-[10px] font-semibold text-[#0F766E]">
              Expiry Rescue
            </span>
          )}
        </div>
      </td>
      <td className="px-2.5 py-2.5 align-top">
        <div className="font-medium text-[#0F172A]">
          {proposal.donor_facility_code} <span className="text-[#475569]">→</span>{' '}
          {proposal.recipient_facility_code}
        </div>
        <div className="break-words text-[11px] leading-snug text-[#475569]">
          {proposal.donor_facility_name} → {proposal.recipient_facility_name}
        </div>
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium text-[#0F172A]">
        {Math.round(proposal.quantity)} {proposal.unit}
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums text-[#475569]">
        {proposal.estimated_arrival_hours}h
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-medium text-[#0F172A]">
        {formatINR(proposal.estimated_transport_cost)}
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums">
        {reliefVal > 0 ? (
          <>
            <div className="font-semibold text-[#047857]">
              {reliefVal} {proposal.unit}
            </div>
            <div className="text-[11px] text-[#047857]">relieved</div>
          </>
        ) : (
          <>
            <div className="font-semibold text-[#0F766E]">
              {formatINR(proposal.estimated_wastage_saved_inr || 0)}
            </div>
            <div className="text-[11px] text-[#0F766E]">wastage saved</div>
          </>
        )}
      </td>
      <td className="px-2.5 py-2.5 align-top">
        <StatusBadge status={proposal.status} />
      </td>
      <td className="px-2.5 py-2.5 text-right align-top">
        <Button
          size="sm"
          variant={rowAction.variant}
          onClick={(e) => onActionClick(e, proposal)}
          className="whitespace-nowrap"
        >
          {rowAction.label}
        </Button>
      </td>
    </tr>
  );
}

function MobileProposalCard({ proposal, onActionClick }) {
  const rowAction = getRowActionConfig(proposal.status);
  const reliefVal = Math.round(proposal.expected_shortage_reduction);

  return (
    <div className="space-y-2 p-3.5 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[#0F172A]">{proposal.medicine_name}</p>
          <p className="text-xs text-[#475569]">{proposal.strength}</p>
        </div>
        <StatusBadge status={proposal.status} />
      </div>
      <p className="text-xs text-[#475569]">
        <strong className="text-[#0F172A]">{proposal.donor_facility_code}</strong> →{' '}
        <strong className="text-[#0F172A]">{proposal.recipient_facility_code}</strong> (
        {proposal.donor_facility_name} to {proposal.recipient_facility_name})
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        <span>
          Qty:{' '}
          <strong className="tabular-nums text-[#0F172A]">
            {Math.round(proposal.quantity)} {proposal.unit}
          </strong>
        </span>
        <span className="text-right">
          ETA: <strong className="tabular-nums">{proposal.estimated_arrival_hours}h</strong>
        </span>
        <span>
          Cost: <strong className="tabular-nums">{formatINR(proposal.estimated_transport_cost)}</strong>
        </span>
        <span className="text-right font-semibold tabular-nums text-[#047857]">
          {reliefVal > 0
            ? `${reliefVal} ${proposal.unit} relieved`
            : `${formatINR(proposal.estimated_wastage_saved_inr || 0)} rescued`}
        </span>
      </div>
      <div className="flex justify-end pt-1">
        <Button size="sm" variant={rowAction.variant} onClick={(e) => onActionClick(e, proposal)}>
          {rowAction.label}
        </Button>
      </div>
    </div>
  );
}

/**
 * Displays desktop table, mobile stacked proposal cards, and pagination footer.
 */
export function RedistributionTable({
  pagedItems,
  selectedId,
  onOpenProposal,
  onActionClick,
  safePage,
  totalPages,
  startRow,
  endRow,
  totalItems,
  onPrevPage,
  onNextPage,
}) {
  return (
    <div className={CARD_CLS}>
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left text-xs">
          <thead>
            <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
              <th className={`${TH_BASE} w-[18%]`}>Medicine</th>
              <th className={`${TH_BASE} w-[16%]`}>Source → Destination</th>
              <th className={`${TH_BASE} w-[10%] text-right`}>Quantity</th>
              <th className={`${TH_BASE} w-[6%] text-right`}>ETA</th>
              <th className={`${TH_BASE} w-[9%] text-right`}>Cost (INR)</th>
              <th className={`${TH_BASE} w-[12%] text-right`}>Shortage Relief</th>
              <th className={`${TH_BASE} w-[12%]`}>Status</th>
              <th className={`${TH_BASE} w-[17%] text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {pagedItems.map((p) => (
              <ProposalRow
                key={p.id}
                proposal={p}
                isSelected={selectedId === p.id}
                onOpen={onOpenProposal}
                onActionClick={onActionClick}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-[#E2E8F0] md:hidden">
        {pagedItems.map((p) => (
          <MobileProposalCard key={p.id} proposal={p} onActionClick={onActionClick} />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
        <span>
          Showing {startRow}–{endRow} of {totalItems} proposals
        </span>
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" disabled={safePage <= 1} onClick={onPrevPage}>
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Prev
          </Button>
          <span className="px-2 tabular-nums">
            Page {safePage} / {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={safePage >= totalPages}
            onClick={onNextPage}
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
