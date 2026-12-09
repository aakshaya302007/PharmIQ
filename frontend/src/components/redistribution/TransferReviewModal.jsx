import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Info,
  Package,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { DetailModal } from '../ui/DetailModal';
import { getNextStepGuidance } from './redistributionConfig';

function TransferModalFooter({ selected, onRequestAction, onClose }) {
  if (!selected) return null;
  const reliefVal = Math.round(selected.expected_shortage_reduction);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {selected.status === 'proposed' && (
            <>
              <Button size="sm" onClick={() => onRequestAction(selected, 'approve')}>
                Approve &amp; Reserve
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onRequestAction(selected, 'reject')}
              >
                Reject Proposal
              </Button>
            </>
          )}
          {selected.status === 'approved_reserved' && (
            <>
              <Button size="sm" onClick={() => onRequestAction(selected, 'dispatch')}>
                Simulate Dispatch
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onRequestAction(selected, 'cancel')}
              >
                Cancel Reservation
              </Button>
            </>
          )}
          {selected.status === 'in_transit' && (
            <Button size="sm" onClick={() => onRequestAction(selected, 'complete')}>
              Confirm Delivery
            </Button>
          )}
          {selected.status === 'completed' && (
            <span className="text-xs font-semibold text-[#047857]">
              ✓ Simulated Delivery Completed —{' '}
              {reliefVal > 0
                ? `${reliefVal} ${selected.unit} relieved`
                : `${formatINR(selected.estimated_wastage_saved_inr || 0)} expiry wastage prevented`}
            </span>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      <p className="text-[11px] text-[#475569]">
        Simulated logistics workflow only. No physical medicine transport is initiated.
      </p>
    </div>
  );
}

function TransferKpiCards({ selected }) {
  const reliefVal = Math.round(selected.expected_shortage_reduction);
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
        <p className="text-[11px] text-[#475569]">Transfer Quantity</p>
        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
          {Math.round(selected.quantity)} {selected.unit}
        </p>
        <p className="text-[10px] text-[#475569]">Whole-package safe</p>
      </div>
      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
        <p className="text-[11px] text-[#475569]">Transport Cost</p>
        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
          {formatINR(selected.estimated_transport_cost)}
        </p>
        <p className="text-[10px] text-[#475569]">Route logistics estimate</p>
      </div>
      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
        <p className="text-[11px] text-[#475569]">Transit ETA</p>
        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
          {selected.estimated_arrival_hours} hours
        </p>
        <p className="text-[10px] text-[#475569]">Estimated dispatch time</p>
      </div>
      <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
        <p className="text-[11px] text-[#475569]">Projected Benefit</p>
        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#047857]">
          {reliefVal > 0
            ? `+${reliefVal} ${selected.unit}`
            : formatINR(selected.estimated_wastage_saved_inr || 0)}
        </p>
        <p className="text-[10px] text-[#475569]">
          {reliefVal > 0 ? 'Shortage relieved' : 'Expiry wastage saved'}
        </p>
      </div>
    </div>
  );
}

function DonorRecipientComparison({ selected }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs">
        <p className="font-semibold text-[#0F172A]">Donor Safe Capacity</p>
        <p className="mt-0.5 text-[11px] text-[#475569]">{selected.donor_facility_name}</p>
        <div className="mt-2 space-y-1 text-[#475569]">
          <p>
            Current usable: <strong className="text-[#0F172A]">{selected.donor_current_usable}</strong>
          </p>
          <p>
            Safe to send:{' '}
            <strong className="text-[#0F172A]">
              {Math.round(selected.quantity)} {selected.unit}
            </strong>
          </p>
          <p>
            Post-transfer:{' '}
            <strong className="text-[#0F172A]">{selected.donor_stock_remaining}</strong> (min
            buffer {selected.donor_min_buffer ?? selected.donor_safety_stock})
          </p>
          {selected.batch_on_hand_qty !== undefined && (
            <p className="border-t border-slate-200/80 pt-1 text-[11px]">
              Batch <span className="font-mono text-[#0F172A]">{selected.batch_number}</span>:{' '}
              {Math.round(selected.batch_on_hand_qty)} on hand ·{' '}
              {Math.round(selected.batch_reserved_qty || 0)} reserved ·{' '}
              {Math.round(selected.batch_in_transit_qty || 0)} in transit ·{' '}
              {Math.round(selected.batch_unreserved_qty ?? 0)} unreserved
            </p>
          )}
        </div>
      </div>

      <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs">
        <p className="font-semibold text-[#0F172A]">Recipient Need &amp; Relief</p>
        <p className="mt-0.5 text-[11px] text-[#475569]">{selected.recipient_facility_name}</p>
        <div className="mt-2 space-y-1 text-[#475569]">
          <p>
            Current usable:{' '}
            <strong className="text-[#0F172A]">{selected.recipient_current_usable}</strong>
          </p>
          <p>
            Post-transfer:{' '}
            <strong className="text-[#047857]">{selected.recipient_stock_after}</strong>
          </p>
          <p>
            Shortage reduction:{' '}
            <strong className="text-[#047857]">
              {Math.round(selected.expected_shortage_reduction)} {selected.unit} relieved
            </strong>
          </p>
          {selected.estimated_wastage_saved_inr > 0 && (
            <p>
              Expiry wastage saved:{' '}
              <strong className="text-[#0F766E]">
                {formatINR(selected.estimated_wastage_saved_inr)}
              </strong>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function ExpandableTransferDetails({
  selected,
  transportOpen,
  onToggleTransport,
  checksOpen,
  onToggleChecks,
}) {
  return (
    <>
      <div className="rounded-md border border-[#E2E8F0]">
        <button
          type="button"
          aria-expanded={transportOpen}
          onClick={onToggleTransport}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
        >
          <span className="flex items-center gap-1.5">
            <Package className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
            Transportation &amp; Batch Details ({selected.batch_number} · Exp {selected.expiry_date})
          </span>
          {transportOpen ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </button>
        {transportOpen && (
          <div className="grid grid-cols-2 gap-2.5 border-t border-[#E2E8F0] px-3.5 py-3 text-xs text-[#475569] sm:grid-cols-3">
            <div>
              Transfer Qty:{' '}
              <span className="font-medium text-[#0F172A]">
                {Math.round(selected.quantity)} {selected.unit} (whole pkg)
              </span>
            </div>
            <div>
              Transit ETA:{' '}
              <span className="font-medium text-[#0F172A]">
                {selected.estimated_arrival_hours} hours
              </span>
            </div>
            <div>
              Batch: <span className="font-mono text-[#0F172A]">{selected.batch_number}</span>
            </div>
            <div>
              Batch Expiry: <span className="font-medium text-[#0F172A]">{selected.expiry_date}</span>
            </div>
            <div>
              Route:{' '}
              <span className="font-medium text-[#0F172A]">
                {selected.donor_facility_code} → {selected.recipient_facility_code}
              </span>
            </div>
            <div>
              Transport Cost:{' '}
              <span className="font-semibold text-[#0F172A]">
                {formatINR(selected.estimated_transport_cost)}
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-md border border-[#E2E8F0]">
        <button
          type="button"
          aria-expanded={checksOpen}
          onClick={onToggleChecks}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
        >
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
            Safety Validation Results ({selected.validation_checks?.length || 0} rules passed)
          </span>
          {checksOpen ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </button>
        {checksOpen && (
          <ul className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0] px-3.5 py-1.5 text-[11px]">
            {(selected.validation_checks || []).map((check) => (
              <li key={check.rule} className="flex items-start gap-2 py-2">
                {check.passed ? (
                  <CheckCircle2
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]"
                    aria-hidden="true"
                  />
                ) : (
                  <XCircle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#DC2626]"
                    aria-hidden="true"
                  />
                )}
                <div>
                  <p className="font-medium text-[#0F172A]">{check.label}</p>
                  <p className="text-[#475569]">{check.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/**
 * Centered transfer review modal displaying safety validation, capacity comparison, and workflow actions.
 */
export function TransferReviewModal({
  selected,
  drawerFeedback,
  transportOpen,
  onToggleTransport,
  checksOpen,
  onToggleChecks,
  onOpenChange,
  onRequestAction,
  onClose,
}) {
  const daysLeft = selected?.recipient_days_until_stockout;
  const recipientDemandNote =
    daysLeft !== null && daysLeft !== undefined
      ? `${daysLeft} days left at ${selected.recipient_daily_demand}/day demand`
      : `${selected?.recipient_daily_demand}/day demand`;

  return (
    <DetailModal
      open={Boolean(selected)}
      onOpenChange={onOpenChange}
      title={selected ? `${selected.medicine_name} (${selected.strength})` : ''}
      subtitle={
        selected
          ? `${selected.dosage_form || 'Unit'} · Batch ${selected.batch_number} · Proposal ${selected.id}`
          : ''
      }
      headerBadge={selected ? <StatusBadge status={selected.status} /> : null}
      closeLabel="Close transfer details modal"
      footer={
        <TransferModalFooter
          selected={selected}
          onRequestAction={onRequestAction}
          onClose={onClose}
        />
      }
    >
      {selected && (
        <div className="space-y-3.5">
          {drawerFeedback && (
            <div
              role="status"
              className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-[#047857]"
            >
              {drawerFeedback}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#475569]">
                Source Facility
              </p>
              <p className="font-semibold text-[#0F172A]">
                {selected.donor_facility_name}{' '}
                <span className="font-mono text-[11px] text-[#475569]">
                  ({selected.donor_facility_code})
                </span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F766E]">
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {Math.round(selected.quantity)} {selected.unit}
              </span>
            </div>
            <div className="min-w-0 text-right sm:text-left">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#475569]">
                Destination Facility
              </p>
              <p className="font-semibold text-[#0F172A]">
                {selected.recipient_facility_name}{' '}
                <span className="font-mono text-[11px] text-[#475569]">
                  ({selected.recipient_facility_code})
                </span>
              </p>
            </div>
          </div>

          <TransferKpiCards selected={selected} />

          <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-[#0F172A]">Why This Transfer Is Recommended</p>
              <StatusBadge status={selected.recipient_risk_level || 'Moderate'} />
            </div>
            <p className="mt-1.5 leading-relaxed text-[#475569]">{selected.rationale}</p>
            <p className="mt-1.5 text-[11px] font-medium text-[#0F766E]">
              Recipient: {selected.recipient_facility_name} ({recipientDemandNote})
            </p>
          </div>

          <DonorRecipientComparison selected={selected} />

          {selected.handling_restriction && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-[#92400E]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  Handling &amp; Compliance Requirement
                  {selected.storage_requirement === 'controlled'
                    ? ' (Mandatory Dual-Sign Attestation)'
                    : ''}
                </p>
                <p className="mt-0.5">{selected.handling_restriction}</p>
              </div>
            </div>
          )}

          <ExpandableTransferDetails
            selected={selected}
            transportOpen={transportOpen}
            onToggleTransport={onToggleTransport}
            checksOpen={checksOpen}
            onToggleChecks={onToggleChecks}
          />

          <div className="flex flex-wrap gap-2 text-[11px]">
            <Link
              to={`/inventory?facilityId=${selected.donor_facility_id}&medicineId=${selected.medicine_id}`}
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
            >
              <span>Donor Inventory</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
            <Link
              to={`/inventory?facilityId=${selected.recipient_facility_id}&medicineId=${selected.medicine_id}`}
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
            >
              <span>Recipient Inventory</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
            <Link
              to={`/stockouts?facilityId=${selected.recipient_facility_id}&medicineId=${selected.medicine_id}`}
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
            >
              <span>Recipient Stockouts</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
            <Link
              to={`/expiry?facilityId=${selected.donor_facility_id}&batchId=${selected.batch_id}`}
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 font-medium text-[#0F766E] hover:bg-teal-50"
            >
              <span>Source Batch Expiry</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-[11px] text-[#475569]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" aria-hidden="true" />
            <div>
              <span className="font-semibold text-[#0F172A]">What happens next: </span>
              {getNextStepGuidance(selected.status)}
            </div>
          </div>
        </div>
      )}
    </DetailModal>
  );
}
