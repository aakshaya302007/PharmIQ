import React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { Button } from '../ui/Button';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const SELECT_CLS = 'h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs';

/**
 * Clickable risk tier summary strip and multi-criteria search/sort filter toolbar.
 */
export function StockoutsFiltersSection({
  data,
  riskFilter,
  onRiskClick,
  search,
  onSearchChange,
  facilityFilter,
  onFacilityChange,
  facilities,
  onRiskSelectChange,
  sortBy,
  onSortChange,
  hasActiveFilters,
  onClearFilters,
}) {
  const riskCards = data
    ? [
        { risk: 'Critical', label: 'Critical Risk', val: data.summary.critical_count, color: 'text-[#B91C1C]' },
        { risk: 'High', label: 'High Risk', val: data.summary.high_count, color: 'text-[#C2410C]' },
        { risk: 'Moderate', label: 'Moderate Risk', val: data.summary.moderate_count, color: 'text-[#B45309]' },
        { risk: 'Low', label: 'Low Risk', val: data.summary.low_count, color: 'text-[#047857]' },
      ]
    : [];

  return (
    <>
      {data && (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          {riskCards.map((c) => {
            const active = riskFilter === c.risk;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => onRiskClick(active ? 'all' : c.risk)}
                className={`${CARD_CLS} flex flex-col justify-between px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                  active ? 'ring-2 ring-[#0F766E]' : ''
                }`}
              >
                <p className="text-xs font-medium text-[#475569]">{c.label}</p>
                <p className={`mt-1 text-xl font-semibold tabular-nums ${c.color}`}>{c.val}</p>
              </button>
            );
          })}
        </div>
      )}

      <div className={`${CARD_CLS} flex flex-wrap items-center gap-2.5 p-3`}>
        <div className="relative min-w-[190px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
            aria-hidden="true"
          />
          <label htmlFor="stk-search" className="sr-only">
            Search predictions
          </label>
          <input
            id="stk-search"
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search medicine, code, formulation, or facility..."
            className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
          />
        </div>
        <div>
          <label htmlFor="stk-fac" className="sr-only">
            Facility filter
          </label>
          <select
            id="stk-fac"
            value={facilityFilter}
            onChange={(e) => onFacilityChange(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">All Facilities</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="stk-risk" className="sr-only">
            Risk filter
          </label>
          <select
            id="stk-risk"
            value={riskFilter}
            onChange={(e) => onRiskSelectChange(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">All Risk Levels</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Moderate">Moderate</option>
            <option value="Low">Low</option>
          </select>
        </div>
        <div>
          <label htmlFor="stk-sort" className="sr-only">
            Sort predictions
          </label>
          <select
            id="stk-sort"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            className={SELECT_CLS}
          >
            <option value="risk">Sort: Risk Priority</option>
            <option value="shortage">Sort: Largest Shortage</option>
            <option value="demand">Sort: Highest Demand</option>
            <option value="medicine">Sort: Medicine Name</option>
          </select>
        </div>
        {hasActiveFilters && (
          <Button variant="secondary" size="sm" onClick={onClearFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Filters
          </Button>
        )}
      </div>
    </>
  );
}
