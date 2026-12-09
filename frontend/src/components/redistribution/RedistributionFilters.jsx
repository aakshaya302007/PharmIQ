import React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { Button } from '../ui/Button';
import { buildStatusTabs, CARD_CLS } from './redistributionConfig';

const SELECT_CLS = 'h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2 text-xs';

/**
 * Search bar, multi-criteria dropdown filters, status tabs, and page-size controls.
 */
export function RedistributionFilters({
  filters,
  onFilterChange,
  hasActiveFilters,
  onClearFilters,
  totalItems,
  totalUnfiltered,
  facilities,
  medicinesCatalog,
  onStatusChange,
  summary,
  pageSize,
  onPageSizeChange,
}) {
  const statusTabs = buildStatusTabs(summary);

  return (
    <>
      <div className={`${CARD_CLS} space-y-2.5 p-3`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[230px] flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
              aria-hidden="true"
            />
            <label htmlFor="redist-search" className="sr-only">
              Search redistribution proposals
            </label>
            <input
              id="redist-search"
              type="text"
              value={filters.search}
              onChange={(e) => onFilterChange('search', e.target.value)}
              placeholder="Search medicine, strength, batch #, facility, code, or proposal ID..."
              className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
            />
          </div>
          {hasActiveFilters && (
            <Button variant="secondary" size="sm" onClick={onClearFilters}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Clear Filters
            </Button>
          )}
          <span className="text-[11px] text-[#475569] tabular-nums">
            Showing {totalItems} of {totalUnfiltered ?? totalItems} proposals
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label htmlFor="redist-src" className="sr-only">
              Source facility
            </label>
            <select
              id="redist-src"
              value={filters.donorFacilityId}
              onChange={(e) => onFilterChange('donorFacilityId', e.target.value)}
              className={SELECT_CLS}
            >
              <option value="all">Source: All Facilities</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  From: {f.code} ({f.name})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="redist-dst" className="sr-only">
              Destination facility
            </label>
            <select
              id="redist-dst"
              value={filters.recipientFacilityId}
              onChange={(e) => onFilterChange('recipientFacilityId', e.target.value)}
              className={SELECT_CLS}
            >
              <option value="all">Dest: All Facilities</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  To: {f.code} ({f.name})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="redist-med" className="sr-only">
              Filter by medicine
            </label>
            <select
              id="redist-med"
              value={filters.medicineFilter}
              onChange={(e) => onFilterChange('medicineFilter', e.target.value)}
              className={SELECT_CLS}
            >
              <option value="all">All Medicines</option>
              {medicinesCatalog.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.strength})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="redist-prio" className="sr-only">
              Risk priority
            </label>
            <select
              id="redist-prio"
              value={filters.priorityFilter}
              onChange={(e) => onFilterChange('priorityFilter', e.target.value)}
              className={SELECT_CLS}
            >
              <option value="all">All Risk Priorities</option>
              <option value="Critical">Critical Risk</option>
              <option value="High">High Risk</option>
              <option value="Moderate">Moderate Risk</option>
              <option value="Low">Low Risk</option>
            </select>
          </div>
          <div>
            <label htmlFor="redist-reason" className="sr-only">
              Redistribution driver type
            </label>
            <select
              id="redist-reason"
              value={filters.reasonType}
              onChange={(e) => onFilterChange('reasonType', e.target.value)}
              className={SELECT_CLS}
            >
              <option value="all">All Drivers</option>
              <option value="expiry">Expiry-Driven Rescue</option>
              <option value="shortage">Shortage-Driven Relief</option>
            </select>
          </div>
          <div>
            <label htmlFor="redist-expwin" className="sr-only">
              Batch expiry window
            </label>
            <select
              id="redist-expwin"
              value={filters.expiryWindow}
              onChange={(e) => onFilterChange('expiryWindow', e.target.value)}
              className={SELECT_CLS}
            >
              <option value="all">Any Batch Expiry</option>
              <option value="30">Expires &le;30d</option>
              <option value="45">Expires &le;45d</option>
              <option value="60">Expires &le;60d</option>
            </select>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {statusTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onStatusChange(tab.id)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                filters.statusFilter === tab.id
                  ? 'border-[#0F766E] bg-[#0F766E] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-[#475569]">
          <label htmlFor="redist-page-size" className="whitespace-nowrap">
            Rows per page
          </label>
          <select
            id="redist-page-size"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2 text-xs font-medium text-[#0F172A]"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
          </select>
        </div>
      </div>
    </>
  );
}
