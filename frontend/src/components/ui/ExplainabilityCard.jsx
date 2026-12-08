import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Info } from 'lucide-react';

export function HowCalculatedToggle({
  title = 'How is this calculated?',
  description,
  dataSource,
  formula,
  forecastPeriod,
  unit,
  appliedFilters,
  thresholds,
  note,
  defaultOpen = false,
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="mt-2.5 border-t border-[#E2E8F0] pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#0F766E] transition-colors hover:text-[#115E59] focus-visible:outline-none focus-visible:underline"
      >
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
        )}
      </button>

      {open && (
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569] sm:grid-cols-2">
          {description && (
            <div className="sm:col-span-2">
              <dt className="inline font-semibold text-[#0F172A]">Measures: </dt>
              <dd className="inline">{description}</dd>
            </div>
          )}
          {formula && (
            <div className="sm:col-span-2">
              <dt className="inline font-semibold text-[#0F172A]">Formula: </dt>
              <dd className="inline font-mono text-[10.5px] text-[#0F172A]">{formula}</dd>
            </div>
          )}
          {dataSource && (
            <div>
              <dt className="inline font-semibold text-[#0F172A]">Data Source: </dt>
              <dd className="inline">{dataSource}</dd>
            </div>
          )}
          {forecastPeriod && (
            <div>
              <dt className="inline font-semibold text-[#0F172A]">Period: </dt>
              <dd className="inline">{forecastPeriod}</dd>
            </div>
          )}
          {unit && (
            <div>
              <dt className="inline font-semibold text-[#0F172A]">Units: </dt>
              <dd className="inline">{unit}</dd>
            </div>
          )}
          {appliedFilters && (
            <div>
              <dt className="inline font-semibold text-[#0F172A]">Filters: </dt>
              <dd className="inline">{appliedFilters}</dd>
            </div>
          )}
          {thresholds && (
            <div className="sm:col-span-2">
              <dt className="inline font-semibold text-[#0F172A]">Thresholds: </dt>
              <dd className="inline">{thresholds}</dd>
            </div>
          )}
          {note && (
            <div className="sm:col-span-2">
              <dt className="inline font-semibold text-[#0F172A]">Note: </dt>
              <dd className="inline">{note}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}

export function UnitBreakdownBadges({ byUnit, emptyText = '0 units', maxItems = 4 }) {
  if (!byUnit || byUnit.length === 0) {
    return <span className="text-[11px] text-[#475569]">{emptyText}</span>;
  }
  const shown = byUnit.slice(0, maxItems);
  const rest = byUnit.length - shown.length;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {shown.map((u) => (
        <span
          key={u.unit}
          className="inline-flex items-center rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[10.5px] font-medium text-[#0F172A] tabular-nums"
        >
          {Math.round(u.qty).toLocaleString('en-IN')} {u.unit}
        </span>
      ))}
      {rest > 0 && <span className="text-[10.5px] text-[#475569]">+{rest} more units</span>}
    </div>
  );
}
