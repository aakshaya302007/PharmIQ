import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CheckCircle2, ChevronDown, ChevronUp, Copy, RefreshCw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AssistantAvatar } from './AssistantAvatar';
import { getSourceBadgeMeta } from './assistantConfig';

const METRIC_GRID_COLS = {
  1: 'sm:grid-cols-1',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
};

function hasMetricValue(value) {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  return text !== '' && text.toUpperCase() !== 'N/A' && text !== 'Min N/Ad';
}

function AssistantMetricsStrip({ payload }) {
  if (payload.response_mode === 'concise' || payload.response_mode === 'guardrail') {
    return null;
  }

  let items = [];
  if (Array.isArray(payload.summary_metrics) && payload.summary_metrics.length > 0) {
    items = payload.summary_metrics.filter((m) => m?.label && hasMetricValue(m.value));
  } else {
    const hasSpecificScope =
      hasMetricValue(payload.medicine_facility) && payload.medicine_facility !== 'Network-wide';
    const hasCost = hasMetricValue(payload.cost_summary_inr);
    if (hasSpecificScope || hasCost) {
      items = [
        { label: 'Scope', value: payload.medicine_facility },
        { label: 'Usable Stock', value: payload.current_stock },
        { label: 'Demand / ETA', value: payload.predicted_daily_demand },
        {
          label: 'Coverage / Cost',
          value: payload.cost_summary_inr || payload.estimated_stockout_time,
          accent: true,
        },
      ].filter((m) => hasMetricValue(m.value));
    }
  }

  if (items.length === 0) return null;

  const colCls = METRIC_GRID_COLS[Math.min(4, items.length)] || 'sm:grid-cols-4';

  return (
    <div
      className={`grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] ${colCls}`}
    >
      {items.map((item) => (
        <div key={item.label}>
          <p className="text-[#475569]">{item.label}</p>
          <p
            className={`mt-0.5 font-semibold ${
              item.accent ? 'text-[#0F766E]' : 'text-[#0F172A]'
            }`}
          >
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}

function BeforeAfterTransferCard({ comparison }) {
  if (!comparison) return null;

  return (
    <div className="space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-[#0F172A]">
          Before vs. After Transfer Impact ({comparison.medicine})
        </span>
        <span className="font-medium text-[#0F766E]">
          Transit {comparison.eta_hours}h · {comparison.transport_cost_inr}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-md border border-[#E2E8F0] bg-white p-2.5">
          <p className="font-semibold text-[#0F172A]">Donor: {comparison.donor_name}</p>
          <p className="mt-1 text-[#475569]">
            Stock: <strong>{comparison.donor_before}</strong> →{' '}
            <strong>{comparison.donor_after}</strong> {comparison.unit}
          </p>
          <p className="text-[11px] text-[#047857]">
            Safety floor preserved (min {comparison.donor_safety_stock})
          </p>
        </div>
        <div className="rounded-md border border-emerald-200 bg-emerald-50/40 p-2.5">
          <p className="font-semibold text-[#0F172A]">Recipient: {comparison.recipient_name}</p>
          <p className="mt-1 text-[#475569]">
            Stock: <strong>{comparison.recipient_before}</strong> →{' '}
            <strong className="text-[#047857]">
              {comparison.recipient_after} {comparison.unit}
            </strong>
          </p>
          <p className="text-[11px] font-medium text-[#047857]">
            Coverage: {comparison.coverage_before_days ?? 'N/A'}d →{' '}
            {comparison.coverage_after_days ?? 'N/A'}d · {Math.round(comparison.shortage_reduction)}{' '}
            {comparison.unit} relieved
          </p>
        </div>
      </div>
    </div>
  );
}

function AssistantDataTable({ rows }) {
  if (!rows?.length) return null;

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-white">
      <table className="w-full table-fixed text-left text-[11px]">
        <thead>
          <tr className="border-b border-[#E2E8F0] bg-slate-50/80 text-[#475569]">
            {Object.keys(rows[0]).map((col) => (
              <th key={col} className="px-2.5 py-1.5 font-semibold">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E2E8F0]">
          {rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {Object.values(row).map((val, cIdx) => (
                <td key={cIdx} className="break-words px-2.5 py-1.5 text-[#0F172A]">
                  {String(val)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AssistantInlineChart({ chart }) {
  if (!chart?.data?.length) return null;

  return (
    <div className="min-w-0 rounded-lg border border-[#E2E8F0] bg-white p-3">
      <p className="mb-2 text-xs font-semibold text-[#0F172A]">{chart.title}</p>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === 'bar' ? (
            <BarChart data={chart.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#475569' }} />
              <YAxis tick={{ fontSize: 10, fill: '#475569' }} width={38} />
              <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '6px' }} />
              <Bar
                dataKey="value"
                name={chart.unit || 'Value'}
                fill="#0F766E"
                isAnimationActive={false}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          ) : (
            <LineChart data={chart.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: '#475569' }}
                tickFormatter={(v) => String(v).slice(5)}
              />
              <YAxis tick={{ fontSize: 10, fill: '#475569' }} width={36} />
              <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '6px' }} />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Line
                type="monotone"
                dataKey="historical"
                name="Historical"
                stroke="#0D9488"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="forecast"
                name="Forecast"
                stroke="#2563EB"
                strokeWidth={2}
                strokeDasharray="4 4"
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function AssistantDetailsAccordion({ payload, isOpen, onToggle }) {
  const hasDetails =
    payload.methodology || payload.before_after?.checks?.length > 0 || payload.data_references?.length > 0;
  if (!hasDetails) return null;

  return (
    <div className="text-[11px]">
      <button
        type="button"
        aria-expanded={Boolean(isOpen)}
        onClick={onToggle}
        className="inline-flex items-center gap-1 font-medium text-[#475569] hover:text-[#0F172A]"
      >
        {isOpen ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>Details, Calculations &amp; Sources</span>
      </button>

      {isOpen && (
        <div className="mt-2 space-y-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[11px] text-[#475569]">
          {payload.methodology && (
            <dl className="space-y-1">
              {Object.entries(payload.methodology).map(([k, v]) => (
                <div key={k}>
                  <dt className="inline font-semibold capitalize text-[#0F172A]">
                    {k.replace(/_/g, ' ')}:{' '}
                  </dt>
                  <dd className="inline">{String(v)}</dd>
                </div>
              ))}
            </dl>
          )}
          {payload.before_after?.checks?.length > 0 && (
            <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {payload.before_after.checks.map((c) => (
                <li key={c.rule} className="flex items-start gap-1.5">
                  <CheckCircle2
                    className="mt-0.5 h-3 w-3 shrink-0 text-[#047857]"
                    aria-hidden="true"
                  />
                  <span>
                    <strong className="text-[#0F172A]">{c.label}:</strong> {c.detail}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {payload.data_references?.length > 0 && (
            <p className="text-[10px] text-[#475569]">
              Sources: {payload.data_references.join(' · ')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Renders a user prompt bubble or a structured AI Decision Intelligence response article.
 */
export function AssistantMessageCard({
  msg,
  isDetailsOpen,
  onToggleDetails,
  copiedId,
  onCopy,
  loading,
  onRegenerate,
}) {
  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-[#101827] px-4 py-2.5 text-xs leading-relaxed text-white shadow-xs sm:text-[13px]">
          {msg.text}
        </div>
      </div>
    );
  }

  const payload = msg.payload || {};
  const meta = getSourceBadgeMeta(payload);
  const showHeading = Boolean(payload.heading && payload.response_mode !== 'concise');

  return (
    <article className="flex items-start gap-3">
      <AssistantAvatar />
      <div className="min-w-0 flex-1 space-y-3 pt-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.pillCls}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dotCls}`} aria-hidden="true" />
            <span>{meta.label}</span>
          </span>
          {payload.risk_summary && payload.response_mode !== 'concise' && (
            <span className="text-[11px] font-medium text-[#0F766E]">{payload.risk_summary}</span>
          )}
        </div>

        {payload.fallback_reason && !payload.is_gemini && (
          <p className="text-[11px] text-[#475569]">{payload.fallback_reason}</p>
        )}
        {payload.language_note && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-[#B45309]">
            {payload.language_note}
          </p>
        )}

        <div className="space-y-1.5">
          {showHeading && <h2 className="text-sm font-semibold text-[#0F172A]">{payload.heading}</h2>}
          <p className="text-[13px] leading-relaxed text-[#0F172A]">
            {payload.direct_answer || payload.summary}
          </p>
        </div>

        <AssistantMetricsStrip payload={payload} />
        <BeforeAfterTransferCard comparison={payload.before_after} />
        <AssistantDataTable rows={payload.table} />
        <AssistantInlineChart chart={payload.chart} />

        {payload.recommended_action && (
          <div className="rounded-lg border-l-2 border-l-[#0D9488] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]">
            <span className="font-semibold text-[#0F766E]">Recommended next: </span>
            <span className="text-[#334155]">{payload.recommended_action}</span>
          </div>
        )}

        <AssistantDetailsAccordion
          payload={payload}
          isOpen={isDetailsOpen}
          onToggle={onToggleDetails}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {payload.action_links?.map((lnk) => (
              <Link
                key={lnk.to + lnk.label}
                to={lnk.to}
                className="inline-flex items-center gap-1 rounded-md border border-[#0F766E]/30 bg-teal-50/40 px-2.5 py-1 text-[11px] font-medium text-[#0F766E] transition-colors hover:border-[#0F766E] hover:bg-teal-50"
              >
                <span>{lnk.label}</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onCopy(msg.id, payload)}
              aria-label="Copy response"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[#475569] transition-colors hover:bg-slate-100 hover:text-[#0F172A]"
            >
              {copiedId === msg.id ? (
                <>
                  <Check className="h-3 w-3 text-[#047857]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={onRegenerate}
              aria-label="Regenerate response"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[#475569] transition-colors hover:bg-slate-100 hover:text-[#0F172A] disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Regenerate</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
