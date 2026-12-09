import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Loader2, RotateCcw, Sparkles, X } from 'lucide-react';
import { api, createIsolatedDemoSession } from '../services/api';
import { GuidedDemoStepContent } from './guidedDemo/GuidedDemoSteps';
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

function findMedX(items, facilityId) {
  return items.find((i) => i.facility_id === facilityId && i.medicine_id === 'MED-X') ||
    items.find((i) => i.facility_id === facilityId && i.medicine_id === 'VAL-MED-X');
}

/**
 * Isolated 7-step judge walkthrough executing live backend ML forecasts and transfer simulation.
 */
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
    if (nextOpen && !demoToken) initializeWalkthrough();
  };

  useEffect(() => {
    if (open && !demoToken && !loading && !error) initializeWalkthrough();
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

  const facAMedXBefore = findMedX(beforeStockouts, 'VAL-FAC-A');
  const facBMedXBefore = findMedX(beforeStockouts, 'VAL-FAC-B');
  const facCMedXBefore = findMedX(beforeStockouts, 'VAL-FAC-C');
  const facAMedXAfter = findMedX(afterStockouts, 'VAL-FAC-A');
  const facBExpiry = (expiryData?.batches || []).find(
    (b) => b.facility_id === 'VAL-FAC-B' && b.medicine_id === 'VAL-MED-X'
  );

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-[#E2E8F0] bg-white shadow-xl">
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
                      ? 'border border-emerald-200 bg-emerald-50 text-[#047857]'
                      : 'border border-[#E2E8F0] bg-white text-[#475569]'
                } disabled:opacity-50`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="panel-scroll flex-1 space-y-4 overflow-y-auto p-5 text-xs">
            {loading && !facAMedXBefore ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[#475569]">
                <Loader2 className="h-4 w-4 animate-spin text-[#0D9488]" />
                <span>Initializing isolated validation session &amp; running ML models...</span>
              </div>
            ) : error ? (
              <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-[#B91C1C]">
                {error}
              </div>
            ) : (
              <GuidedDemoStepContent
                step={step}
                facAMedXBefore={facAMedXBefore}
                facBMedXBefore={facBMedXBefore}
                facCMedXBefore={facCMedXBefore}
                facAMedXAfter={facAMedXAfter}
                facBExpiry={facBExpiry}
                proposal={proposal}
                analyticsAfter={analyticsAfter}
                loading={loading}
                onSimulateTransfer={handleSimulateTransfer}
                onCloseModal={() => onOpenChange(false)}
              />
            )}
          </div>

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
