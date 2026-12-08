import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { api, createIsolatedDemoSession } from '../services/api';
import { formatINR } from '../utils/format';
import { StatusBadge } from './ui/Badge';
import { Button } from './ui/Button';

const STEPS = [
  '1. Detect Shortage',
  '2. Explain Cause',
  '3. Identify Surplus',
  '4. Check Constraints',
  '5. Transfer Proposal',
  '6. Approve & Simulate',
  '7. Measure Impact',
];

export function GuidedDemoModal({ open, onOpenChange }) {
  const [step, setStep] = useState(0);
  const [demoToken, setDemoToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [beforeStockouts, setBeforeStockouts] = useState([]);
  const [expiryData, setExpiryData] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [afterStockouts, setAfterStockouts] = useState([]);
  const [analyticsAfter, setAnalyticsAfter] = useState(null);

  const initializeWalkthrough = async () => {
    setLoading(true);
    setError('');
    setStep(0);
    setAfterStockouts([]);
    setAnalyticsAfter(null);
    try {
      const sess = await createIsolatedDemoSession('official_example');
      const tok = sess.session_token;
      setDemoToken(tok);

      const [stkRes, expRes, propRes] = await Promise.all([
        api.getStockouts({ horizon: 14 }, tok),
        api.getExpiry({ window_days: 45 }, tok),
        api.getRedistribution('all', tok),
      ]);
      setBeforeStockouts(stkRes.items || []);
      setExpiryData(expRes);
      const medXProp = (propRes.items || []).find(
        (p) =>
          p.medicine_id === 'VAL-MED-X' &&
          p.donor_facility_id === 'VAL-FAC-B' &&
          p.recipient_facility_id === 'VAL-FAC-A'
      );
      setProposal(medXProp || (propRes.items || [])[0] || null);
    } catch (err) {
      setError(err.message || 'Unable to initialize isolated validation scenario.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (nextOpen) => {
    onOpenChange(nextOpen);
    if (nextOpen && !demoToken) {
      initializeWalkthrough();
    }
  };

  useEffect(() => {
    if (open && !demoToken && !loading && !error) {
      initializeWalkthrough();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, demoToken, error]);

  const handleSimulateTransfer = async () => {
    if (!proposal || !demoToken) return;
    setLoading(true);
    setError('');
    try {
      await api.actOnRedistribution(proposal.id, 'approve', true, 'Judge Guided Demo', demoToken);
      await api.actOnRedistribution(proposal.id, 'dispatch', true, 'Judge Guided Demo', demoToken);
      const completed = await api.actOnRedistribution(
        proposal.id,
        'complete',
        true,
        'Judge Guided Demo',
        demoToken
      );
      setProposal(completed.proposal);
      const [stkAfter, anaRes] = await Promise.all([
        api.getStockouts({ horizon: 14 }, demoToken),
        api.getAnalytics(demoToken),
      ]);
      setAfterStockouts(stkAfter.items || []);
      setAnalyticsAfter(anaRes);
      setStep(6);
    } catch (err) {
      setError(err.message || 'Failed to execute simulated transfer.');
    } finally {
      setLoading(false);
    }
  };

  const facAMedXBefore = beforeStockouts.find(
    (i) => i.facility_id === 'VAL-FAC-A' && i.medicine_id === 'VAL-MED-X'
  );
  const facBMedXBefore = beforeStockouts.find(
    (i) => i.facility_id === 'VAL-FAC-B' && i.medicine_id === 'VAL-MED-X'
  );
  const facCMedXBefore = beforeStockouts.find(
    (i) => i.facility_id === 'VAL-FAC-C' && i.medicine_id === 'VAL-MED-X'
  );
  const facAMedXAfter = afterStockouts.find(
    (i) => i.facility_id === 'VAL-FAC-A' && i.medicine_id === 'VAL-MED-X'
  );
  const facBExpiry = (expiryData?.batches || []).find(
    (b) => b.facility_id === 'VAL-FAC-B' && b.medicine_id === 'VAL-MED-X'
  );

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-[#E2E8F0] bg-white shadow-xl">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#101827] px-5 py-3.5 text-white">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-400" aria-hidden="true" />
              <div>
                <Dialog.Title className="text-sm font-semibold">
                  Guided Judge Walkthrough — Official Supply-Chain Scenario
                </Dialog.Title>
                <Dialog.Description className="text-[11px] text-slate-300">
                  Isolated live simulation using Facilities A, B, C &amp; Medicines X, Y, Z (no
                  hardcoded results)
                </Dialog.Description>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={initializeWalkthrough}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Restart
              </button>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close guided demo"
                  className="rounded p-1 text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Stepper Pills */}
          <div className="flex flex-wrap gap-1.5 border-b border-[#E2E8F0] bg-[#F5F7FA] px-5 py-2.5">
            {STEPS.map((label, idx) => (
              <button
                key={label}
                type="button"
                disabled={idx === 6 && afterStockouts.length === 0}
                onClick={() => setStep(idx)}
                className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  step === idx
                    ? 'bg-[#0F766E] text-white'
                    : idx < step
                      ? 'bg-emerald-50 text-[#047857] border border-emerald-200'
                      : 'bg-white text-[#475569] border border-[#E2E8F0]'
                } disabled:opacity-50`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Body */}
          <div className="panel-scroll flex-1 overflow-y-auto p-5 text-xs space-y-4">
            {loading && !facAMedXBefore ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[#475569]">
                <Loader2 className="h-4 w-4 animate-spin text-[#0D9488]" />
                <span>Initializing isolated validation session &amp; running ML models...</span>
              </div>
            ) : error ? (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 p-3 text-[#B91C1C]"
              >
                {error}
              </div>
            ) : (
              <>
                {step === 0 && facAMedXBefore && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#0F172A]">
                        Step 1: Predicted Shortage Detected
                      </h3>
                      <StatusBadge status={facAMedXBefore.risk_level} />
                    </div>
                    <p className="text-[#475569]">
                      PharmIQ continuously forecasts inventory coverage across facilities. In the
                      organizer matrix, <strong>Facility A</strong> is flagged at critical risk for{' '}
                      <strong>Medicine X</strong>:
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
                    <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569]">
                      Want to walk through critical risk → donor match → safety check → cost →
                      before/after impact interactively?{' '}
                      <Link
                        to="/assistant"
                        onClick={() => onOpenChange(false)}
                        className="font-semibold text-[#0F766E] hover:underline"
                      >
                        Open AI Decision Intelligence →
                      </Link>
                    </div>
                  </div>
                )}

                {step === 1 && facAMedXBefore && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Step 2: Why the Shortage Is Expected
                    </h3>
                    <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3.5 space-y-2">
                      <p>
                        <strong>Forecast Demand:</strong> {facAMedXBefore.predicted_daily_demand}{' '}
                        units/day ({facAMedXBefore.model_used.replace(/_/g, ' ')})
                      </p>
                      <p>
                        <strong>Holdout Validation MAE:</strong> {facAMedXBefore.validation_mae}{' '}
                        (vs. baseline {facAMedXBefore.baseline_mae}) across{' '}
                        {facAMedXBefore.history_days} days
                      </p>
                      <p>
                        <strong>Safety Stock Threshold:</strong> {facAMedXBefore.safety_stock} units
                        (currently at {facAMedXBefore.usable_stock} units)
                      </p>
                      <p className="text-[#475569]">{facAMedXBefore.explanation.reason}</p>
                    </div>
                  </div>
                )}

                {step === 2 && facBMedXBefore && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Step 3: Eligible Surplus &amp; Near-Expiry Wastage Identified
                    </h3>
                    <p className="text-[#475569]">
                      Instead of immediately purchasing externally, PharmIQ checks partner
                      facilities holding surplus Medicine X:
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
                            <td className="px-3 py-2 text-right">
                              {facAMedXBefore.predicted_daily_demand}/d
                            </td>
                            <td className="px-3 py-2">
                              <StatusBadge status="Critical" />
                            </td>
                          </tr>
                          <tr className="bg-teal-50/40">
                            <td className="px-3 py-2 font-medium">Facility B (Donor Surplus)</td>
                            <td className="px-3 py-2 text-right font-semibold text-[#047857]">
                              {facBMedXBefore.usable_stock}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {facBMedXBefore.predicted_daily_demand}/d
                            </td>
                            <td className="px-3 py-2">
                              <StatusBadge status="Surplus" />
                            </td>
                          </tr>
                          {facCMedXBefore && (
                            <tr>
                              <td className="px-3 py-2 font-medium">Facility C</td>
                              <td className="px-3 py-2 text-right">
                                {facCMedXBefore.usable_stock}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {facCMedXBefore.predicted_daily_demand}/d
                              </td>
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
                        {facBExpiry.remaining_quantity} units expiring in{' '}
                        {facBExpiry.days_until_expiry}d (~{facBExpiry.estimated_unused_quantity}{' '}
                        units / {formatINR(facBExpiry.potential_wastage_value)} would expire
                        unused).
                      </div>
                    )}
                  </div>
                )}

                {step === 3 && proposal && (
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
                )}

                {step === 4 && proposal && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Step 5: Justified Redistribution Proposal
                    </h3>
                    <p className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-[#0F172A]">
                      {proposal.rationale}
                    </p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-md border border-[#E2E8F0] p-3">
                        <p className="text-[#475569]">Transfer Qty</p>
                        <p className="mt-1 text-base font-semibold">
                          {Math.round(proposal.quantity)} units
                        </p>
                      </div>
                      <div className="rounded-md border border-[#E2E8F0] p-3">
                        <p className="text-[#475569]">Transit ETA</p>
                        <p className="mt-1 text-base font-semibold">
                          {proposal.estimated_arrival_hours}h
                        </p>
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
                    <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569]">
                      Want to walk through critical risk → donor match → safety check → cost →
                      before/after impact interactively?{' '}
                      <Link
                        to="/assistant"
                        onClick={() => onOpenChange(false)}
                        className="font-semibold text-[#0F766E] hover:underline"
                      >
                        Open AI Decision Intelligence →
                      </Link>
                    </div>
                  </div>
                )}

                {step === 5 && proposal && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Step 6: Human Approval &amp; Simulated Execution
                    </h3>
                    <p className="text-[#475569]">
                      PharmIQ never moves stock silently. Click below to execute the simulated{' '}
                      <strong>Approve &amp; Reserve → Dispatch → Complete Transfer</strong> workflow
                      against the backend database:
                    </p>
                    <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#0F172A]">
                          Transfer {Math.round(proposal.quantity)} units of Medicine X (Facility B →
                          Facility A)
                        </p>
                        <p className="text-[#475569]">
                          Donor post-transfer stock: {proposal.donor_stock_remaining} · Recipient
                          post-transfer stock: {proposal.recipient_stock_after}
                        </p>
                      </div>
                      <Button onClick={handleSimulateTransfer} disabled={loading}>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        {loading
                          ? 'Executing Simulated Transfer...'
                          : 'Approve & Simulate Transfer'}
                      </Button>
                    </div>
                  </div>
                )}

                {step === 6 && facAMedXAfter && analyticsAfter && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#0F172A]">
                        Step 7: Verified Before-and-After Impact
                      </h3>
                      <StatusBadge status={facAMedXAfter.risk_level} />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] p-3">
                        <p className="font-semibold text-[#0F172A]">Facility A (Medicine X)</p>
                        <p className="mt-1 text-[#475569]">
                          Usable Stock: <strong>{facAMedXBefore?.usable_stock}</strong> →{' '}
                          <strong className="text-[#047857]">
                            {facAMedXAfter.usable_stock} units
                          </strong>
                        </p>
                        <p className="text-[#475569]">
                          Days Remaining: <strong>{facAMedXBefore?.days_until_stockout}d</strong> →{' '}
                          <strong className="text-[#047857]">
                            {facAMedXAfter.days_until_stockout}d
                          </strong>
                        </p>
                      </div>
                      <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
                        <p className="font-semibold text-[#047857]">Completed Simulated Outcome</p>
                        <p className="mt-1 text-[#0F172A]">
                          Shortage Prevented:{' '}
                          <strong>
                            {Math.round(
                              analyticsAfter.completed_simulated_outcomes.shortages_prevented_units
                            )}{' '}
                            units
                          </strong>
                        </p>
                        <p className="text-[#0F172A]">
                          Expiry Wastage Rescued:{' '}
                          <strong>
                            {formatINR(
                              analyticsAfter.completed_simulated_outcomes
                                .wastage_prevented_value_inr
                            )}
                          </strong>
                        </p>
                      </div>
                    </div>
                    <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569]">
                      Want to walk through critical risk → donor match → safety check → cost →
                      before/after impact interactively?{' '}
                      <Link
                        to="/assistant"
                        onClick={() => onOpenChange(false)}
                        className="font-semibold text-[#0F766E] hover:underline"
                      >
                        Open AI Decision Intelligence →
                      </Link>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-white px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              disabled={step === 0 || loading}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              Previous
            </Button>
            <div className="flex items-center gap-2">
              {step < 5 && (
                <Button
                  size="sm"
                  disabled={loading || !facAMedXBefore}
                  onClick={() => setStep((s) => s + 1)}
                >
                  <span>Next Step</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
              {step === 6 && (
                <Dialog.Close asChild>
                  <Button size="sm">Finish Walkthrough</Button>
                </Dialog.Close>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
