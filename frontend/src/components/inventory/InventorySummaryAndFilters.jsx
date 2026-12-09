import React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { Button } from '../ui/Button';
import { CARD_CLS } from './inventoryConfig';

const FILTER_SELECT_CLS = 'h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]';

/**
 * Compact inventory KPI strip and multi-criteria filter bar.
 */
export function InventorySummaryAndFilters({
  summary,
  filters,
  onFilterChange,
  facilities,
  categories,
  onResetFilters,
}) {
  return (
    <>
      {summary && (
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Active Facility SKUs</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F172A]">
              {summary.total_skus}
            </p>
          </div>
          <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Total Usable Units</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F172A]">
              {Math.round(summary.total_usable_units).toLocaleString('en-IN')}
            </p>
          </div>
          <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Inventory Valuation (INR)</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F766E]">
              {formatINR(summary.total_valuation_inr)}
            </p>
          </div>
          <div className={`${CARD_CLS} flex flex-col justify-between p-3.5`}>
            <p className="text-xs font-medium text-[#475569]">Critical / Near-Expiry SKUs</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[#DC2626]">
              {summary.critical_or_expiring_count}
            </p>
          </div>
        </div>
      )}

      <div className={`${CARD_CLS} space-y-2.5 p-3`}>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
              aria-hidden="true"
            />
            <label htmlFor="inv-search" className="sr-only">
              Search medicines
            </label>
            <input
              id="inv-search"
              type="text"
              value={filters.search}
              onChange={(e) => onFilterChange('search', e.target.value)}
              placeholder="Search medicine, code..."
              className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs text-[#0F172A] placeholder:text-[#64748B]"
            />
          </div>

          <div>
            <label htmlFor="inv-fac" className="sr-only">
              Filter by facility
            </label>
            <select
              id="inv-fac"
              value={filters.facilityFilter}
              onChange={(e) => onFilterChange('facilityFilter', e.target.value)}
              className={FILTER_SELECT_CLS}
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
            <label htmlFor="inv-cat" className="sr-only">
              Filter by category
            </label>
            <select
              id="inv-cat"
              value={filters.category}
              onChange={(e) => onFilterChange('category', e.target.value)}
              className={FILTER_SELECT_CLS}
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="inv-status" className="sr-only">
              Filter by stock status
            </label>
            <select
              id="inv-status"
              value={filters.statusFilter}
              onChange={(e) => onFilterChange('statusFilter', e.target.value)}
              className={FILTER_SELECT_CLS}
            >
              <option value="all">All Stock Statuses</option>
              <option value="Stockout">Stockout</option>
              <option value="Critical">Critical</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Healthy">Healthy</option>
              <option value="Surplus">Surplus</option>
              <option value="Archived">Archived</option>
            </select>
          </div>

          <div className="flex gap-2">
            <label htmlFor="inv-exp" className="sr-only">
              Filter by expiry
            </label>
            <select
              id="inv-exp"
              value={filters.expiryFilter}
              onChange={(e) => onFilterChange('expiryFilter', e.target.value)}
              className="h-8 flex-1 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]"
            >
              <option value="all">All Expiry Dates</option>
              <option value="expiring_30">Expiring &le;30d</option>
              <option value="expiring_45">Expiring &le;45d</option>
              <option value="expired">Expired Present</option>
            </select>
            <Button variant="secondary" size="sm" onClick={onResetFilters} title="Reset filters">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Reset</span>
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
