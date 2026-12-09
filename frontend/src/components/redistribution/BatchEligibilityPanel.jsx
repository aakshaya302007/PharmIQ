import React from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, ShieldAlert } from 'lucide-react';
import { Button } from '../ui/Button';
import { CARD_CLS } from './redistributionConfig';

function BatchQuantityMetrics({ assessment }) {
  const onHand = assessment.batch_on_hand_qty ?? assessment.remaining_quantity ?? 0;
  const metrics = [
    { label: 'Batch On-Hand', value: onHand, cls: 'text-[#0F172A]' },
    { label: 'Reserved (Approved)', value: assessment.batch_reserved_qty ?? 0, cls: 'text-[#2563EB]' },
    { label: 'Dispatched (In Transit)', value: assessment.batch_in_transit_qty ?? 0, cls: 'text-[#7C3AED]' },
    { label: 'Additional Transferable', value: assessment.eligible_redistribution_qty || 0, cls: 'text-[#0F766E]' },
  ];

  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {metrics.map((metric) => (
        <div key={metric.label} className="rounded border border-[#E2E8F0] bg-white px-2.5 py-1.5">
          <p className="text-[10px] font-medium uppercase tracking-wide text-[#475569]">
            {metric.label}
          </p>
          <p className={`mt-0.5 text-sm font-semibold tabular-nums ${metric.cls}`}>
            {Math.round(metric.value)}{' '}
            <span className="text-[11px] font-normal text-[#475569]">{assessment.unit}</span>
          </p>
        </div>
      ))}
    </div>
  );
}

function BatchDiagnosticColumns({ assessment, proposalCount }) {
  const unreserved = assessment.batch_unreserved_qty ?? assessment.remaining_quantity ?? 0;
  const matchNote =
    proposalCount === 1
      ? '1 validated proposal matched and opened for your safety review.'
      : `${proposalCount} validated matching proposals displayed below for comparison.`;

  return (
    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
      <div>
        <p className="font-semibold text-[#0F172A]">Batch &amp; Donor Capacity</p>
        <p className="mt-1 text-[#475569]">
          Expires: <strong>{assessment.expiry_date}</strong> ({assessment.days_until_expiry}d) ·
          Unreserved:{' '}
          <strong>
            {Math.round(unreserved)} {assessment.unit}
          </strong>{' '}
          · Local demand:{' '}
          <strong>
            {assessment.expected_consumption_before_expiry} {assessment.unit}
          </strong>
        </p>
        <p className="mt-1 text-[#475569]">
          Predicted unreserved excess:{' '}
          <strong>
            {assessment.estimated_unused_quantity} {assessment.unit}
          </strong>{' '}
          · Donor usable: <strong>{assessment.donor_usable_stock}</strong> (safety buffer:{' '}
          {assessment.donor_min_buffer})
        </p>
      </div>
      <div>
        <p className="font-semibold text-[#0F172A]">Eligibility Diagnosis</p>
        <ul className="mt-1 list-inside list-disc space-y-0.5 text-[#475569]">
          {(assessment.eligibility_reasons || []).map((reason, idx) => (
            <li key={idx}>{reason}</li>
          ))}
        </ul>
        {assessment.handling_restriction && (
          <p className="mt-1.5 flex items-start gap-1 text-[11px] font-medium text-[#B45309]">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{assessment.handling_restriction}</span>
          </p>
        )}
      </div>
      <div>
        <p className="font-semibold text-[#0F172A]">
          {proposalCount > 0 ? 'Matching Transfer Proposals' : 'Possible Next Actions'}
        </p>
        {proposalCount > 0 ? (
          <p className="mt-1 text-[#047857]">{matchNote}</p>
        ) : (
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-[#475569]">
            {(assessment.alternative_actions || []).map((action, idx) => (
              <li key={idx}>{action}</li>
            ))}
          </ul>
        )}
        {assessment.failed_candidates?.length > 0 && proposalCount === 0 && (
          <p className="mt-1 text-[11px] text-[#B91C1C]">
            Constraint block: {assessment.failed_candidates[0].facility_name} —{' '}
            {assessment.failed_candidates[0].reason}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Displays batch-specific redistribution eligibility diagnosis when deep-linked from Expiry Intelligence.
 */
export function BatchEligibilityPanel({ assessment, proposalCount, onClearFilters }) {
  if (!assessment) return null;

  const borderTone = assessment.redistribution_eligible
    ? 'border-l-[#0F766E] bg-teal-50/30'
    : 'border-l-[#D97706] bg-amber-50/30';

  const heading =
    assessment.found === false
      ? assessment.eligibility_status
      : `${assessment.medicine_name} (${assessment.batch_number}) at ${assessment.facility_name}`;

  return (
    <div className={`${CARD_CLS} border-l-4 ${borderTone} p-4 text-xs`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-[#0F172A]">
            Batch Redistribution Assessment: {heading}
          </p>
          <p className="mt-0.5 font-medium text-[#0F766E]">
            Status: {assessment.eligibility_status}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {assessment.facility_id && (
            <Link
              to={`/expiry?facilityId=${assessment.facility_id}&batchId=${assessment.batch_id}`}
              className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-slate-50"
            >
              Back to Expiry Batch
            </Link>
          )}
          <Button size="sm" variant="secondary" onClick={onClearFilters}>
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            View All Proposals
          </Button>
        </div>
      </div>

      {assessment.found !== false && (
        <>
          <BatchQuantityMetrics assessment={assessment} />
          <BatchDiagnosticColumns assessment={assessment} proposalCount={proposalCount} />
        </>
      )}
    </div>
  );
}
