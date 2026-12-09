import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../src/contexts/SessionProvider';
import { AppRoutes } from '../src/App';
import { AddMedicineModal, AdjustStockModal, ConsumeStockModal, MovementsModal } from '../src/components/InventoryDrawers';
import { AssistantMessageCard } from '../src/components/assistant/AssistantMessageCard';
import { GuidedDemoModal } from '../src/components/GuidedDemoModal';
import { api, ensureSession } from '../src/services/api';

function jsonRes(body, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
  });
}

function baseMock(url, opts = {}) {
  if (url.includes('/api/sessions/current')) {
    return jsonRes({ session_id: 'sess_ui', dataset_mode: 'standard', active_scenario: {} });
  }
  if (url.includes('/api/sessions')) {
    return jsonRes({ session_id: 'sess_ui', session_token: 'sess_ui.sig', dataset_mode: 'standard' });
  }
  if (url.includes('/api/facilities')) {
    return jsonRes({
      items: [
        { id: 'FAC-01', code: 'MGH', name: 'Metro General Hospital' },
        { id: 'FAC-02', code: 'LCMC', name: 'Lakeside Community Medical Center' },
      ],
    });
  }
  if (url.includes('/api/medicines')) {
    return jsonRes({
      items: [{ id: 'MED-05', name: 'Diazepam', strength: '5 mg/mL', formulation: 'Ampoule' }],
    });
  }
  if (url.includes('/api/suppliers')) {
    return jsonRes({ items: [{ id: 'SUP-01', name: 'Apex Pharma Distributors' }] });
  }
  return jsonRes({ items: [], summary: {}, opts: opts.method || 'GET' });
}

describe('Expiry, Redistribution, Inventory Drawers & API Retry Workflows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Expiry Intelligence batches, eligibility status reasons, and opens Review Batch modal', async () => {
    globalThis.fetch = vi.fn((url, opts) => {
      if (url.includes('/api/expiry')) {
        return jsonRes({
          window_days: 45,
          summary: {
            near_expiry_batches: 1,
            expired_batches: 1,
            total_potential_wastage_value: 2800,
            eligible_wastage_savings_inr: 1200,
            eligible_by_unit: [{ unit: 'ampoules', qty: 12 }],
          },
          batches: [
            {
              batch_id: 'BAT-ELIG-1',
              batch_number: 'DIAZ-26A',
              medicine_id: 'MED-05',
              medicine_name: 'Diazepam',
              medicine_code: 'DIAZ-5',
              strength: '5 mg/mL',
              formulation: 'Injection Ampoule',
              facility_id: 'FAC-02',
              facility_code: 'LCMC',
              facility_name: 'Lakeside Community Medical Center',
              unit: 'ampoules',
              expiry_date: '2026-12-30',
              days_until_expiry: 21,
              expiry_risk: 'High',
              available_quantity: 20,
              remaining_quantity: 20,
              estimated_unused_quantity: 12.6,
              predicted_unused_units: 12.6,
              potential_wastage_value: 1512,
              redistribution_eligible: true,
              eligible_transfer_quantity: 12,
              recommended_action: 'Redistribute up to 12 ampoules',
              eligibility_status: 'Eligible redistribution opportunity',
              eligibility_reason: 'Partner hospital has demand before batch expiry.',
              daily_demand: 0.35,
            },
            {
              batch_id: 'BAT-EXP-1',
              batch_number: 'AMOX-OLD',
              medicine_id: 'MED-01',
              medicine_name: 'Amoxicillin',
              medicine_code: 'AMOX-500',
              strength: '500 mg',
              formulation: 'Capsule',
              facility_id: 'FAC-01',
              facility_code: 'MGH',
              facility_name: 'Metro General Hospital',
              unit: 'capsules',
              expiry_date: '2026-11-01',
              days_until_expiry: -10,
              expiry_risk: 'Expired',
              available_quantity: 30,
              remaining_quantity: 30,
              estimated_unused_quantity: 30,
              predicted_unused_units: 30,
              potential_wastage_value: 1288,
              redistribution_eligible: false,
              eligible_transfer_quantity: 0,
              recommended_action: 'Quarantine & Dispose (Expired)',
              eligibility_status: 'Batch already expired',
              eligibility_reason: 'Expired batches are quarantined and excluded from transfers.',
              daily_demand: 2.0,
            },
          ],
        });
      }
      return baseMock(url, opts);
    });

    render(
      <MemoryRouter initialEntries={['/expiry']}>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </MemoryRouter>
    );

    const reviewBtns = await screen.findAllByRole(
      'button',
      { name: /Review batch DIAZ-26A/i },
      { timeout: 25000 }
    );
    expect(screen.getByText(/₹2,800/)).toBeInTheDocument();
    expect(screen.getAllByText(/Redistribute up to 12 ampoules/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Batch already expired/i).length).toBeGreaterThanOrEqual(1);

    await userEvent.click(reviewBtns[0]);
    const modal = await screen.findByRole('dialog');
    expect(modal).toHaveTextContent(/FEFO Consumption Math/i);
    expect(modal).toHaveTextContent(/DIAZ-26A/);
  }, 30000);

  it('enforces controlled compliance check before approving transfer on Smart Redistribution', async () => {
    let statusState = 'proposed';
    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/api/redistribution/') && url.includes('/approve')) {
        const body = JSON.parse(opts.body || '{}');
        expect(body.controlled_compliance_ack).toBe(true);
        statusState = 'approved_reserved';
        return jsonRes({ status: 'approved_reserved', message: 'Transfer approved and donor batch reserved.' });
      }
      if (url.includes('/api/redistribution')) {
        return jsonRes({
          total_unfiltered: 1,
          summary: {
            proposed: statusState === 'proposed' ? 1 : 0,
            approved_reserved: statusState === 'approved_reserved' ? 1 : 0,
            in_transit: 0,
            completed: 0,
            rejected: 0,
          },
          items: [
            {
              id: 'PROP-CTRL-1',
              medicine_id: 'MED-05',
              medicine_name: 'Diazepam',
              strength: '5 mg/mL',
              dosage_form: 'Ampoule',
              unit: 'ampoules',
              batch_id: 'BAT-ELIG-1',
              batch_number: 'DIAZ-26A',
              expiry_date: '2026-12-30',
              days_until_expiry: 21,
              donor_facility_id: 'FAC-02',
              donor_facility_code: 'LCMC',
              donor_facility_name: 'Lakeside Community Medical Center',
              recipient_facility_id: 'FAC-01',
              recipient_facility_code: 'MGH',
              recipient_facility_name: 'Metro General Hospital',
              quantity: 12,
              estimated_arrival_hours: 3,
              estimated_transport_cost: 950,
              expected_shortage_reduction: 12,
              status: statusState,
              storage_requirement: 'controlled',
              reason: 'Relieve Metro General stockout using near-expiry Lakeside surplus.',
              donor_stock_before: 40,
              donor_stock_remaining: 28,
              donor_safety_stock: 15,
              recipient_stock_before: 4,
              recipient_stock_after: 16,
              validation_checks: [
                { rule: 'shelf_life', label: 'Shelf life >= 3d', detail: '21 days left', passed: true },
              ],
            },
          ],
        });
      }
      return baseMock(url, opts);
    });

    render(
      <MemoryRouter initialEntries={['/redistribution']}>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </MemoryRouter>
    );

    const reviewBtns = await screen.findAllByRole('button', { name: 'Review Transfer' }, { timeout: 25000 });
    await userEvent.click(reviewBtns[0]);

    const detailModal = await screen.findByRole('dialog');
    expect(detailModal).toHaveTextContent(/Why This Transfer Is Recommended/i);

    await userEvent.click(screen.getByRole('button', { name: /Approve & Reserve/i }));
    const confirmDialogs = screen.getAllByRole('dialog');
    const confirmModal = confirmDialogs[confirmDialogs.length - 1];
    const confirmApproveBtn = Array.from(confirmModal.querySelectorAll('button')).find((b) =>
      /Approve & Reserve/i.test(b.textContent || '')
    );
    expect(confirmApproveBtn).toBeDisabled();

    const checkbox = confirmModal.querySelector('input[type="checkbox"]');
    await userEvent.click(checkbox);
    expect(confirmApproveBtn).toBeEnabled();
    await userEvent.click(confirmApproveBtn);

    await waitFor(() => {
      expect(screen.getByText(/Transfer approved and donor batch reserved/i)).toBeInTheDocument();
    });
  }, 30000);

  it('validates whole-unit package quantities in InventoryDrawers and submits valid adjustments', async () => {
    const fetchSpy = vi.fn((url, opts = {}) => {
      if (url.includes('/api/inventory/adjust')) {
        return jsonRes({ adjusted: true });
      }
      return baseMock(url, opts);
    });
    globalThis.fetch = fetchSpy;

    const onSuccess = vi.fn();
    const { unmount } = render(
      <AddMedicineModal
        open
        onOpenChange={vi.fn()}
        facilities={[{ id: 'FAC-01', code: 'MGH', name: 'Metro General Hospital' }]}
        suppliers={[{ id: 'SUP-01', name: 'Apex Pharma Distributors' }]}
        onSuccess={onSuccess}
      />
    );

    await userEvent.type(screen.getByLabelText(/Medicine Name/i), 'Ciprofloxacin');
    await userEvent.type(screen.getByLabelText(/Strength/i), '500 mg');
    await userEvent.type(screen.getByLabelText(/Batch Number/i), 'CIP-01');
    const qtyInput = screen.getByLabelText(/Initial Quantity/i);
    await userEvent.clear(qtyInput);
    await userEvent.type(qtyInput, '12.5');
    fireEvent.submit(qtyInput.closest('form'));

    expect(await screen.findByRole('alert')).toHaveTextContent(/whole number/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    unmount();

    const closeAdj = vi.fn();
    const adjSuccess = vi.fn();
    render(
      <AdjustStockModal
        open
        onOpenChange={closeAdj}
        onSuccess={adjSuccess}
        row={{
          facility_id: 'FAC-01',
          facility_code: 'MGH',
          facility_name: 'Metro General Hospital',
          medicine_id: 'MED-03',
          medicine_name: 'Oxytocin',
          unit: 'ampoules',
          usable_quantity: 45,
        }}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /Confirm Adjustment/i }));
    await waitFor(() => {
      expect(adjSuccess).toHaveBeenCalledWith(expect.stringContaining('+10 ampoules'));
      expect(closeAdj).toHaveBeenCalledWith(false);
    });
  }, 30000);

  it('recovers from 401 session expiration and 503 transient errors cleanly in api.js', async () => {
    window.localStorage.setItem('pharmiq_session_token', 'expired.token');
    let dashCalls = 0;
    let currentCalls = 0;

    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/api/dashboard')) {
        dashCalls += 1;
        if (dashCalls === 1) {
          return jsonRes({ detail: 'Demo session expired' }, 401);
        }
        return jsonRes({ kpis: { facilities_monitored: 5 } });
      }
      if (url.includes('/api/sessions/current')) {
        currentCalls += 1;
        if (currentCalls === 1) {
          return jsonRes({ detail: 'Booting' }, 503);
        }
        return jsonRes({ session_id: 'sess_refreshed', dataset_mode: 'standard' });
      }
      if (url.includes('/api/sessions')) {
        return jsonRes({ session_id: 'sess_refreshed', session_token: 'sess_refreshed.sig', dataset_mode: 'standard' });
      }
      return jsonRes({});
    });

    const dash = await api.getDashboard();
    expect(dash.kpis.facilities_monitored).toBe(5);
    expect(window.localStorage.getItem('pharmiq_session_token')).toBe('sess_refreshed.sig');

    const sess = await ensureSession();
    expect(sess.session_id).toBe('sess_refreshed');
    expect(currentCalls).toBe(2);
  }, 30000);

  it('validates consumption quantities and renders stock movement ledger in modals', async () => {
    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/api/inventory/consume')) {
        return jsonRes({ consumed: true });
      }
      if (url.includes('/api/inventory/movements')) {
        return jsonRes({
          items: [
            {
              id: 'MOV-1',
              movement_type: 'ward_dispensing',
              quantity_delta: -5,
              balance_after: 40,
              reason: 'Routine ward dispensing',
            },
          ],
        });
      }
      return baseMock(url);
    });

    const onSuccess = vi.fn();
    const onCloseConsume = vi.fn();
    const row = {
      facility_id: 'FAC-01',
      facility_code: 'MGH',
      facility_name: 'Metro General Hospital',
      medicine_id: 'MED-03',
      medicine_name: 'Oxytocin',
      unit: 'ampoules',
      usable_quantity: 45,
    };

    const { unmount } = render(
      <ConsumeStockModal open onOpenChange={onCloseConsume} row={row} onSuccess={onSuccess} />
    );

    const qtyInput = screen.getByLabelText(/Quantity Consumed/i);
    await userEvent.clear(qtyInput);
    await userEvent.type(qtyInput, '2.5');
    fireEvent.submit(qtyInput.closest('form'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/whole number/i);

    await userEvent.clear(qtyInput);
    await userEvent.type(qtyInput, '5');
    await userEvent.click(screen.getByRole('button', { name: /Record Consumption/i }));
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith(expect.stringContaining('5 ampoules'));
    });
    unmount();

    render(<MovementsModal open onOpenChange={vi.fn()} row={row} />);
    expect(await screen.findByText(/Routine ward dispensing/i)).toBeInTheDocument();
    expect(screen.getByText('-5')).toBeInTheDocument();
  }, 30000);

  it('progresses through GuidedDemoModal steps using isolated scenario data', async () => {
    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/api/sessions')) {
        return jsonRes({ session_id: 'demo_1', session_token: 'demo_1.sig', dataset_mode: 'official_example' });
      }
      if (url.includes('/api/stockouts')) {
        return jsonRes({
          items: [
            {
              facility_id: 'VAL-FAC-A',
              medicine_id: 'VAL-MED-X',
              usable_stock: 15,
              days_until_stockout: 2.1,
              actionable_shortage_units: 80,
              predicted_daily_demand: 7.2,
              model_used: 'ridge_regression',
              validation_mae: 0.4,
              baseline_mae: 0.9,
              history_days: 120,
              safety_stock: 40,
              risk_level: 'Critical',
              explanation: { reason: 'Consumption spiked ahead of scheduled replenishment.' },
            },
            {
              facility_id: 'VAL-FAC-B',
              medicine_id: 'VAL-MED-X',
              usable_stock: 210,
              predicted_daily_demand: 3.0,
              risk_level: 'Low',
            },
          ],
        });
      }
      if (url.includes('/api/expiry')) {
        return jsonRes({ batches: [] });
      }
      if (url.includes('/api/redistribution')) {
        return jsonRes({
          items: [
            {
              id: 'DEMO-PROP-1',
              medicine_id: 'VAL-MED-X',
              donor_facility_id: 'VAL-FAC-B',
              recipient_facility_id: 'VAL-FAC-A',
              quantity: 50,
              estimated_arrival_hours: 3,
              estimated_transport_cost: 650,
              expected_shortage_reduction: 50,
              rationale: 'Surplus at Facility B safely offsets Facility A deficit.',
              donor_stock_remaining: 160,
              recipient_stock_after: 65,
              validation_checks: [{ rule: 'safety', label: 'Donor Buffer', detail: 'Pass' }],
            },
          ],
        });
      }
      return baseMock(url);
    });

    render(
      <MemoryRouter>
        <GuidedDemoModal open onOpenChange={vi.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText(/Step 1: Predicted Shortage Detected/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Next Step/i }));
    expect(await screen.findByText(/Step 2: Why the Shortage Is Expected/i)).toBeInTheDocument();
  }, 30000);

  it('renders grounded summary metrics without N/A and hides non-applicable N/A legacy fields', () => {
    const groundedMsg = {
      id: 'MSG-G1',
      role: 'assistant',
      text: 'Diazepam is recommended.',
      payload: {
        provider: 'gemini',
        provider_label: 'Gemini-powered intelligence',
        is_gemini: true,
        response_mode: 'analytical',
        heading: 'Why Diazepam Is Recommended for Redistribution',
        direct_answer: 'Diazepam transfer prevents wastage.',
        summary_metrics: [
          { label: 'Transfer Route', value: 'Diazepam — CPH → MGH' },
          { label: 'Donor | Recip Stock', value: 'Donor 180 | Recip 12 ampoules' },
          { label: 'Transfer Qty · ETA', value: '22 ampoules · 2.5h' },
          { label: 'Cost · Wastage Saved', value: '₹1,342 · Saves ₹2,200', accent: true },
        ],
      },
    };
    const legacyPartialMsg = {
      id: 'MSG-L1',
      role: 'assistant',
      text: 'Procurement spend.',
      payload: {
        provider: 'gemini',
        provider_label: 'Gemini-powered intelligence',
        is_gemini: true,
        response_mode: 'analytical',
        heading: 'Procurement Estimate',
        direct_answer: 'Total estimated spend.',
        medicine_facility: 'Oxytocin — Metro General Hospital',
        current_stock: 'N/A',
        predicted_daily_demand: 'N/A',
        cost_summary_inr: '₹38,53,702',
      },
    };

    render(
      <MemoryRouter>
        <div>
          <AssistantMessageCard msg={groundedMsg} copiedId="" onCopy={vi.fn()} loading={false} />
          <AssistantMessageCard msg={legacyPartialMsg} copiedId="" onCopy={vi.fn()} loading={false} />
        </div>
      </MemoryRouter>
    );

    expect(screen.getByText('Transfer Route')).toBeInTheDocument();
    expect(screen.getByText('Donor | Recip Stock')).toBeInTheDocument();
    expect(screen.getByText('Donor 180 | Recip 12 ampoules')).toBeInTheDocument();
    expect(screen.getByText('₹38,53,702')).toBeInTheDocument();
    expect(screen.queryByText('N/A')).not.toBeInTheDocument();
    expect(screen.queryByText('Usable Stock')).not.toBeInTheDocument();
    expect(screen.queryByText('Demand / ETA')).not.toBeInTheDocument();
  });
});
