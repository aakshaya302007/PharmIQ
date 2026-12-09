import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Play, ShieldCheck } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';

function AssistantShortcutBanner({ onCloseModal }) {
  return (
    <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569]">
      Want to walk through critical risk → donor match → safety check → cost → before/after impact
      interactively?{' '}
      <Link
        to="/assistant"
        onClick={onCloseModal}
        className="font-semibold text-[#0F766E] hover:underline"
      >
        Open AI Decision Intelligence →
      </Link>
    </div>
  );
}

function StepDetectShortage({ facAMedXBefore, onCloseModal }) {
  if (!facAMedXBefore) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[#0F172A]">Step 1: Predicted Shortage Detected</h3>
        <StatusBadge status={facAMedXBefore.risk_level} />
      </div>
      <p className="text-[#475569]">
        PharmIQ continuously forecasts inventory coverage across facilities. In the organizer matrix,{' '}
        <strong>Facility A</strong> is flagged at critical risk for <strong>Medicine X</strong>:
      </p>
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3">
          <p className="text-[#475569]">Facility A Stock</p>
          <p className="mt-1 text-lg font-semibold text-[#0F172A]">
            {facAMedXBefore.usable_stock} units
          </p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3">
          <p className="text-[#475569]">Days Until Stockout</p>
          <p className="mt-1 text-lg font-semibold text-[#DC2626]">
            {facAMedXBefore.days_until_stockout} days
          </p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3">
          <p className="text-[#475569]">14-Day Shortfall</p>
          <p className="mt-1 text-lg font-semibold text-[#B45309]">
            {facAMedXBefore.actionable_shortage_units} units
          </p>
        </div>
      </div>
      <AssistantShortcutBanner onCloseModal={onCloseModal} />
    </div>
  );
}

function StepExplainCause({ facAMedXBefore }) {
  if (!facAMedXBefore) return null;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-[#0F172A]">Step 2: Why the Shortage Is Expected</h3>
      <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3.5">
        <p>
          <strong>Forecast Demand:</strong> {facAMedXBefore.predicted_daily_demand} units/day (
          {facAMedXBefore.model_used.replace(/_/g, ' ')})
        </p>
        <p>
          <strong>Holdout Validation MAE:</strong> {facAMedXBefore.validation_mae} (vs. baseline{' '}
          {facAMedXBefore.baseline_mae}) across {facAMedXBefore.history_days} days
        </p>
        <p>
          <strong>Safety Stock Threshold:</strong> {facAMedXBefore.safety_stock} units (currently at{' '}
          {facAMedXBefore.usable_stock} units)
        </p>
        <p className="text-[#475569]">{facAMedXBefore.explanation.reason}</p>
      </div>
    </div>
  );
}

function StepIdentifySurplus({ facAMedXBefore, facBMedXBefore, facCMedXBefore, facBExpiry }) {
  if (!facBMedXBefore) return null;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-[#0F172A]">
        Step 3: Eligible Surplus &amp; Near-Expiry Wastage Identified
      </h3>
      <p className="text-[#475569]">
        Instead of immediately purchasing externally, PharmIQ checks partner facilities holding
        surplus Medicine X:
      </p>
      <div className="overflow-x-auto rounded-md border border-[#E2E8F0]">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-slate-50 text-[#475569]">
              <th className="px-3 py-2 font-medium">Facility</th>
              <th className="px-3 py-2 text-right font-medium">Usable Stock</th>
              <th className="px-3 py-2 text-right font-medium">Daily Demand</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            <tr>
              <td className="px-3 py-2 font-medium">Facility A (Recipient)</td>
              <td className="px-3 py-2 text-right font-semibold text-[#DC2626]">
                {facAMedXBefore.usable_stock}
              </td>
              <td className="px-3 py-2 text-right">{facAMedXBefore.predicted_daily_demand}/d</td>
              <td className="px-3 py-2">
                <StatusBadge status="Critical" />
              </td>
            </tr>
            <tr className="bg-teal-50/40">
              <td className="px-3 py-2 font-medium">Facility B (Donor Surplus)</td>
              <td className="px-3 py-2 text-right font-semibold text-[#047857]">
                {facBMedXBefore.usable_stock}
              </td>
              <td className="px-3 py-2 text-right">{facBMedXBefore.predicted_daily_demand}/d</td>
              <td className="px-3 py-2">
                <StatusBadge status="Surplus" />
              </td>
            </tr>
            {facCMedXBefore && (
              <tr>
                <td className="px-3 py-2 font-medium">Facility C</td>
                <td className="px-3 py-2 text-right">{facCMedXBefore.usable_stock}</td>
                <td className="px-3 py-2 text-right">{facCMedXBefore.predicted_daily_demand}/d</td>
                <td className="px-3 py-2">
                  <StatusBadge status={facCMedXBefore.risk_level} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {facBExpiry && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-[#B45309]">
          <strong>Near-Expiry Alert at Facility B:</strong> Batch{' '}
          <span className="font-mono">{facBExpiry.batch_number}</span> has{' '}
          {facBExpiry.remaining_quantity} units expiring in {facBExpiry.days_until_expiry}d (~
          {facBExpiry.estimated_unused_quantity} units /{' '}
          {formatINR(facBExpiry.potential_wastage_value)} would expire unused).
        </div>
      )}
    </div>
  );
}

function StepCheckConstraints({ proposal }) {
  if (!proposal) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-[#0D9488]" />
        <h3 className="text-sm font-semibold text-[#0F172A]">
          Step 4: Automated 7-Point Safety &amp; Logistics Validation
        </h3>
      </div>
      <ul className="divide-y divide-[#E2E8F0] rounded-md border border-[#E2E8F0]">
        {(proposal.validation_checks || []).map((c) => (
          <li key={c.rule} className="flex items-start gap-2.5 px-3 py-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
            <div>
              <p className="font-medium text-[#0F172A]">{c.label}</p>
              <p className="text-[#475569]">{c.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StepTransferProposal({ proposal, onCloseModal }) {
  if (!proposal) return null;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-[#0F172A]">Step 5: Justified Redistribution Proposal</h3>
      <p className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-[#0F172A]">
        {proposal.rationale}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-md border border-[#E2E8F0] p-3">
          <p className="text-[#475569]">Transfer Qty</p>
          <p className="mt-1 text-base font-semibold">{Math.round(proposal.quantity)} units</p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] p-3">
          <p className="text-[#475569]">Transit ETA</p>
          <p className="mt-1 text-base font-semibold">{proposal.estimated_arrival_hours}h</p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] p-3">
          <p className="text-[#475569]">Transport Cost</p>
          <p className="mt-1 text-base font-semibold">
            {formatINR(proposal.estimated_transport_cost)}
          </p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] p-3">
          <p className="text-[#475569]">Shortage Relief</p>
          <p className="mt-1 text-base font-semibold text-[#047857]">
            -{Math.round(proposal.expected_shortage_reduction)} units
          </p>
        </div>
      </div>
      <AssistantShortcutBanner onCloseModal={onCloseModal} />
    </div>
  );
}

function StepApproveSimulate({ proposal, loading, onSimulateTransfer }) {
  if (!proposal) return null;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-[#0F172A]">
        Step 6: Human Approval &amp; Simulated Execution
      </h3>
      <p className="text-[#475569]">
        PharmIQ never moves stock silently. Click below to execute the simulated{' '}
        <strong>Approve &amp; Reserve → Dispatch → Complete Transfer</strong> workflow against the
        backend database:
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-4">
        <div>
          <p className="font-semibold text-[#0F172A]">
            Transfer {Math.round(proposal.quantity)} units of Medicine X (Facility B → Facility A)
          </p>
          <p className="text-[#475569]">
            Donor post-transfer stock: {proposal.donor_stock_remaining} · Recipient post-transfer
            stock: {proposal.recipient_stock_after}
          </p>
        </div>
        <Button onClick={onSimulateTransfer} disabled={loading}>
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          {loading ? 'Executing Simulated Transfer...' : 'Approve & Simulate Transfer'}
        </Button>
      </div>
    </div>
  );
}

function StepMeasureImpact({ facAMedXBefore, facAMedXAfter, analyticsAfter, onCloseModal }) {
  if (!facAMedXAfter || !analyticsAfter) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[#0F172A]">Step 7: Verified Before-and-After Impact</h3>
        <StatusBadge status={facAMedXAfter.risk_level} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3">
          <p className="font-semibold text-[#0F172A]">Facility A (Medicine X)</p>
          <p className="mt-1 text-[#475569]">
            Usable Stock: <strong>{facAMedXBefore?.usable_stock}</strong> →{' '}
            <strong className="text-[#047857]">{facAMedXAfter.usable_stock} units</strong>
          </p>
          <p className="text-[#475569]">
            Days Remaining: <strong>{facAMedXBefore?.days_until_stockout}d</strong> →{' '}
            <strong className="text-[#047857]">{facAMedXAfter.days_until_stockout}d</strong>
          </p>
        </div>
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
          <p className="font-semibold text-[#047857]">Completed Simulated Outcome</p>
          <p className="mt-1 text-[#0F172A]">
            Shortage Prevented:{' '}
            <strong>
              {Math.round(analyticsAfter.completed_simulated_outcomes.shortages_prevented_units)}{' '}
              units
            </strong>
          </p>
          <p className="text-[#0F172A]">
            Expiry Wastage Rescued:{' '}
            <strong>
              {formatINR(analyticsAfter.completed_simulated_outcomes.wastage_prevented_value_inr)}
            </strong>
          </p>
        </div>
      </div>
      <AssistantShortcutBanner onCloseModal={onCloseModal} />
    </div>
  );
}

/**
 * Renders the active step body (0..6) of the interactive Guided Judge Walkthrough modal.
 */
export function GuidedDemoStepContent(props) {
  const renderers = {
    0: () => <StepDetectShortage {...props} />,
    1: () => <StepExplainCause {...props} />,
    2: () => <StepIdentifySurplus {...props} />,
    3: () => <StepCheckConstraints {...props} />,
    4: () => <StepTransferProposal {...props} />,
    5: () => <StepApproveSimulate {...props} />,
    6: () => <StepMeasureImpact {...props} />,
  };
  return renderers[props.step]?.() || null;
}
