import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../src/hooks/useSession';
import { AppRoutes } from '../src/App';
import { StatusBadge } from '../src/components/ui/Badge';
import { HowCalculatedToggle, UnitBreakdownBadges } from '../src/components/ui/ExplainabilityCard';
import { ErrorState, LoadingState } from '../src/components/ui/States';

function mockFetchImplementation(url) {
  if (url.includes('/api/sessions/current')) {
    return Promise.resolve({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        session_id: 'sess_test',
        dataset_mode: 'standard',
        active_scenario: {},
      }),
    });
  }
  if (url.includes('/api/sessions')) {
    return Promise.resolve({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        session_id: 'sess_test',
        session_token: 'sess_test.sig',
        dataset_mode: 'standard',
      }),
    });
  }
  if (url.includes('/api/facilities')) {
    return Promise.resolve({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        items: [
          { id: 'FAC-01', code: 'MGH', name: 'Metro General Hospital' },
          { id: 'FAC-02', code: 'LCMC', name: 'Lakeside Community Medical Center' },
        ],
      }),
    });
  }
  if (url.includes('/api/suppliers')) {
    return Promise.resolve({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        items: [{ id: 'SUP-01', name: 'Apex Pharma Distributors', base_lead_time_days: 4 }],
      }),
    });
  }
  if (url.includes('/api/medicines')) {
    return Promise.resolve({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        items: [
          {
            id: 'MED-03',
            name: 'Oxytocin',
            strength: '10 IU/mL',
            formulation: 'Injection Ampoule',
          },
        ],
      }),
    });
  }
  if (url.includes('/api/dashboard')) {
    return Promise.resolve({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        last_updated: '2026-12-08T08:00:00Z',
        kpis: {
          facilities_monitored: 5,
          medicines_monitored: 34,
          critical_stockout_risks: 4,
          high_stockout_risks: 2,
          near_expiry_batches: 6,
          pending_redistributions: 3,
          completed_transfers: 0,
        },
        demand_outlook: [
          { date: '2026-12-01', historical: 1200, forecast: null },
          { date: '2026-12-08', historical: null, forecast: 1250 },
        ],
        demand_outlook_unit_label: 'Aggregate Network Unit Index',
        medicine_options: [{ id: 'MED-03', name: 'Oxytocin (10 IU/mL)', unit: 'ampoules' }],
        priority_actions: [
          {
            id: 'risk-1',
            type: 'stockout',
            severity: 'Critical',
            title: 'Oxytocin (10 IU/mL)',
            subtitle: 'Metro General Hospital · 2.2d stock left',
            route: '/stockouts',
          },
        ],
        facility_health: [
          {
            facility_id: 'FAC-01',
            facility_code: 'MGH',
            facility_name: 'Metro General Hospital',
            critical: 2,
            high: 1,
            moderate: 3,
            low: 28,
            total_items: 34,
            healthy_pct: 91.2,
          },
        ],
        expiry_summary: {
          near_expiry_batches: 6,
          total_potential_wastage_value: 28450,
          eligible_redistribution_units: 420,
        },
        redistribution_summary: {
          pending_count: 3,
          total_relief_units: 640,
          relief_by_unit: [{ unit: 'ampoules', qty: 348 }],
          top_proposals: [],
        },
        simulated_outcomes: {
          completed_transfers_count: 0,
          shortages_prevented_units: 0,
          wastage_prevented_value: 0,
        },
      }),
    });
  }
  if (url.includes('/api/inventory')) {
    return Promise.resolve({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        summary: {
          total_skus: 1,
          total_usable_units: 45,
          total_valuation_inr: 2925,
          critical_or_expiring_count: 1,
        },
        items: [
          {
            facility_id: 'FAC-01',
            facility_code: 'MGH',
            facility_name: 'Metro General Hospital',
            medicine_id: 'MED-03',
            medicine_code: 'OXYT-10',
            medicine_name: 'Oxytocin',
            category: 'Maternal Health',
            formulation: 'Injection Ampoule',
            strength: '10 IU/mL',
            unit: 'ampoules',
            unit_cost: 65,
            valuation_inr: 2925,
            storage_requirement: 'cold_chain',
            available_quantity: 45,
            reserved_quantity: 0,
            usable_quantity: 45,
            expired_quantity: 0,
            safety_stock: 180,
            days_until_stockout: 2.2,
            earliest_expiry: '2027-04-01',
            days_to_earliest_expiry: 114,
            expiry_status: 'Valid',
            stock_status: 'Critical',
            is_archived: false,
            batches: [
              {
                batch_id: 'B1',
                batch_number: 'OXYT-MGH-26A',
                expiry_date: '2027-04-01',
                storage_condition: 'cold_chain',
                unit_cost: 65,
                quantity_on_hand: 45,
                quantity_reserved: 0,
                available_quantity: 45,
                is_expired: false,
              },
            ],
          },
        ],
        total: 1,
        page: 1,
        total_pages: 1,
        categories: ['Maternal Health'],
      }),
    });
  }
  return Promise.resolve({
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ items: [], summary: {} }),
  });
}

describe('PharmIQ Frontend Components & Pages', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    globalThis.fetch = vi.fn(mockFetchImplementation);
  });

  it('renders status badges with text labels alongside icons', () => {
    render(
      <div>
        <StatusBadge status="Critical" />
        <StatusBadge status="approved_reserved" />
      </div>
    );
    expect(screen.getByText('Critical')).toBeInTheDocument();
    expect(screen.getByText('Approved & Reserved')).toBeInTheDocument();
  });

  it('renders loading and retryable error states', async () => {
    const onRetry = vi.fn();
    render(
      <div>
        <LoadingState message="Loading test..." />
        <ErrorState message="Network timeout" onRetry={onRetry} />
      </div>
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading test...');
    expect(screen.getByRole('alert')).toHaveTextContent('Network timeout');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders overview dashboard KPIs in INR, Guided Demo button, and priority actions', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </MemoryRouter>
    );

    await waitFor(
      () => {
        expect(screen.getByRole('heading', { name: /Supply Network Overview/i })).toBeInTheDocument();
      },
      { timeout: 25000 }
    );

    expect(screen.getByText('Facilities Monitored')).toBeInTheDocument();
    expect(screen.getAllByText('₹28,450').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Guided Demo/i })).toBeInTheDocument();
    expect(screen.getByText('Oxytocin (10 IU/mL)')).toBeInTheDocument();
  }, 30000);

  it('toggles calculation methodology and renders unit-specific breakdowns without mixing units', async () => {
    render(
      <div>
        <UnitBreakdownBadges
          byUnit={[
            { unit: 'ampoules', qty: 348 },
            { unit: 'sachets', qty: 942 },
          ]}
        />
        <HowCalculatedToggle
          description="Deduplicated shortage relief across active transfers."
          formula="SUM(MIN(relief, shortfall) * unit_cost)"
          unit="INR & package units"
        />
      </div>
    );
    expect(screen.getByText('348 ampoules')).toBeInTheDocument();
    expect(screen.getByText('942 sachets')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /How is this calculated\?/i }));
    expect(screen.getByText(/Deduplicated shortage relief/i)).toBeInTheDocument();
    expect(screen.getByText(/SUM\(MIN\(relief, shortfall\)/i)).toBeInTheDocument();
  });

  it('navigates to Medicine Inventory, displays INR valuation, and expands batch breakdown', async () => {
    render(
      <MemoryRouter initialEntries={['/inventory']}>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </MemoryRouter>
    );

    await waitFor(
      () => {
        expect(screen.getAllByText('Oxytocin').length).toBeGreaterThanOrEqual(1);
      },
      { timeout: 25000 }
    );

    expect(screen.getByRole('button', { name: /Add Medicine/i })).toBeInTheDocument();
    expect(screen.getByText('₹2,925')).toBeInTheDocument();

    const expandBtn = screen.getByRole('button', {
      name: /Toggle batch details for Oxytocin/i,
    });
    await userEvent.click(expandBtn);
    expect(screen.getAllByText(/OXYT-MGH-26A/i).length).toBeGreaterThanOrEqual(1);
  }, 30000);

  it('persists AI conversation history across insights failures, page navigation, and browser reopen', async () => {
    const storedHistory = [];
    const customConvId = 'conv-custom1';

    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/api/assistant/insights')) {
        return Promise.resolve({
          ok: false,
          status: 503,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ detail: 'Insights temporarily busy' }),
        });
      }
      if (url.includes('/api/assistant/query')) {
        const body = JSON.parse(opts.body || '{}');
        const cid = body.conversation_id || 'default';
        const turnNum = storedHistory.length / 2 + 1;
        const uId = `MSG-U${turnNum}`;
        const aId = `MSG-A${turnNum}`;
        const payload = {
          heading: `Reply ${turnNum}`,
          direct_answer: `Answer ${turnNum} for ${body.question}`,
          summary: `Answer ${turnNum} for ${body.question}`,
          provider: turnNum === 1 ? 'gemini' : 'deterministic_fallback',
          provider_label: turnNum === 1 ? 'Gemini-powered intelligence' : 'Rule-based intelligence',
          is_gemini: turnNum === 1,
          service_status: turnNum === 1 ? 'gemini' : 'rule_based',
          conversation_id: cid,
          user_message_id: uId,
          message_id: aId,
          medicine_facility: 'Network-wide',
        };
        storedHistory.push(
          { id: uId, role: 'user', text: body.question, payload: null, created_at: `2026-12-08T18:00:0${turnNum}.000001+00:00` },
          { id: aId, role: 'assistant', text: payload.direct_answer, payload, created_at: `2026-12-08T18:00:0${turnNum}.000002+00:00` }
        );
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => payload,
        });
      }
      if (url.includes('/api/assistant/history')) {
        const u = new URL(url, 'http://localhost');
        const cid = u.searchParams.get('conversation_id') || 'default';
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            conversation_id: cid,
            messages: cid === customConvId || storedHistory.length > 0 ? [...storedHistory] : [],
          }),
        });
      }
      if (url.includes('/api/assistant/conversations')) {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            conversations:
              storedHistory.length > 0
                ? [
                    {
                      conversation_id: customConvId,
                      title: 'Oxytocin check',
                      message_count: storedHistory.length,
                      updated_at: '2026-12-08T18:00:02.000002+00:00',
                    },
                  ]
                : [],
          }),
        });
      }
      return mockFetchImplementation(url, opts);
    });

    const firstRender = render(
      <MemoryRouter initialEntries={['/assistant']}>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Ask a supply-chain question/i)).toBeInTheDocument();
    }, { timeout: 25000 });

    await userEvent.type(screen.getByLabelText(/Ask a supply-chain question/i), 'Oxytocin total?');
    await userEvent.click(screen.getByRole('button', { name: /^Ask$/i }));
    await waitFor(() => {
      expect(screen.getByText('Answer 1 for Oxytocin total?')).toBeInTheDocument();
    });

    // Simulate closing tab / clearing sessionStorage and reopening app in new browser tab
    firstRender.unmount();
    window.sessionStorage.clear();

    render(
      <MemoryRouter initialEntries={['/assistant']}>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Oxytocin total?')).toBeInTheDocument();
      expect(screen.getByText('Answer 1 for Oxytocin total?')).toBeInTheDocument();
    }, { timeout: 25000 });
    expect(screen.getAllByText('Oxytocin total?')).toHaveLength(1);
    expect(window.localStorage.getItem('pharmiq_session_token')).toBe('sess_test.sig');
  }, 30000);

  it('displays Procurement tabs, dynamic PO counts, and filters delayed orders when clicking Delayed Orders card', async () => {
    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/api/procurement')) {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            summary: {
              total_recommendations: 1,
              immediate_count: 1,
              total_estimated_cost: 6500,
              redistribution_savings_units: 40,
            },
            recommendations: [
              {
                facility_id: 'FAC-01',
                facility_code: 'MGH',
                facility_name: 'Metro General Hospital',
                medicine_id: 'MED-03',
                medicine_code: 'OXY',
                medicine_name: 'Oxytocin',
                unit: 'ampoules',
                current_usable_stock: 57,
                safety_stock: 100,
                predicted_daily_demand: 22.4,
                days_until_stockout: 2.5,
                active_po_quantity: 100,
                redistribution_offset_quantity: 40,
                recommended_quantity: 100,
                estimated_cost: 6500,
                supplier_id: 'SUP-01',
                supplier_name: 'Apex Pharma Distributors',
                supplier_lead_time_days: 4,
                supplier_reliability: 0.95,
                suggested_order_date: '2026-12-09',
                urgency: 'Immediate',
                rationale: 'Prioritized redistribution offset before ordering.',
              },
            ],
            purchase_orders: [
              {
                id: 'PO-CONF-1',
                facility_id: 'FAC-01',
                facility_name: 'Metro General Hospital',
                medicine_id: 'MED-03',
                medicine_name: 'Oxytocin',
                supplier_name: 'Apex Pharma Distributors',
                quantity: 100,
                unit: 'ampoules',
                total_cost: 6500,
                expected_delivery_date: '2026-12-12',
                delay_days: 0,
                status: 'confirmed',
                is_simulated: false,
              },
              {
                id: 'PO-DEL-1',
                facility_id: 'FAC-02',
                facility_name: 'Lakeside Community Medical Center',
                medicine_id: 'MED-04',
                medicine_name: 'Insulin Regular',
                supplier_name: 'MedLine Supply Co.',
                quantity: 80,
                unit: 'vials',
                total_cost: 14400,
                expected_delivery_date: '2026-12-16',
                delay_days: 4,
                status: 'delayed',
                is_simulated: true,
              },
            ],
          }),
        });
      }
      return mockFetchImplementation(url, opts);
    });

    render(
      <MemoryRouter initialEntries={['/procurement']}>
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </MemoryRouter>
    );

    const recTab = await screen.findByRole(
      'tab',
      { name: /Procurement Recommendations/i },
      { timeout: 25000 }
    );
    const trackTab = screen.getByRole('tab', { name: /Purchase Order Tracking/i });
    expect(recTab).toHaveAttribute('aria-selected', 'true');
    expect(trackTab).toHaveAttribute('aria-selected', 'false');

    // Summary cards reflect dynamic totals (2 incoming, 1 confirmed, 1 delayed)
    expect(screen.getByText('Total Incoming Orders')).toBeInTheDocument();
    expect(screen.getByText('Confirmed Orders')).toBeInTheDocument();
    const delayedCard = screen.getByRole('button', { name: /Delayed Orders: 1/i });
    expect(delayedCard).toBeInTheDocument();

    // Clicking the Delayed Orders card switches to Tracking tab and filters to delayed orders only
    await userEvent.click(delayedCard);
    expect(trackTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Tracked Incoming & Simulated Purchase Orders')).toBeInTheDocument();
    expect(screen.getAllByText('Insulin Regular').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('+4d delay').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Delayed').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Oxytocin')).not.toBeInTheDocument();

    // Switching status filter pill to All shows both confirmed & delayed orders with badges
    await userEvent.click(screen.getByRole('button', { name: /All \(2\)/i }));
    expect(screen.getAllByText('Oxytocin').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Confirmed').length).toBeGreaterThanOrEqual(1);
  }, 30000);
});
