import React from 'react';
import { ClipboardList, PackageCheck, RotateCcw, Search } from 'lucide-react';
import { Button } from '../ui/Button';
import { CARD_CLS } from './procurementConfig';

/**
 * Top view tab bar (Recommendations vs Purchase Order Tracking) and multi-filter control strip.
 */
export function ProcurementControlsBar({
  activeTab,
  onSelectTab,
  onTabKeyDown,
  recTabRef,
  trackTabRef,
  recCount,
  scopedPosCount,
  delayedCount,
  confirmedCount,
  search,
  onSearchChange,
  facilityFilter,
  onFacilityChange,
  facilities,
  urgency,
  onUrgencyChange,
  poStatusFilter,
  onPoStatusChange,
  hasActiveFilters,
  onClearFilters,
}) {
  const poStatusOptions = [
    { id: 'all', label: `All (${scopedPosCount})` },
    { id: 'confirmed', label: `Confirmed (${confirmedCount})` },
    { id: 'delayed', label: `Delayed (${delayedCount})` },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0]">
        <div role="tablist" aria-label="Procurement views" className="flex flex-wrap items-center gap-1">
          <button
            ref={recTabRef}
            id="tab-procurement-recommendations"
            type="button"
            role="tab"
            aria-selected={activeTab === 'recommendations'}
            aria-controls="panel-procurement-recommendations"
            tabIndex={activeTab === 'recommendations' ? 0 : -1}
            onKeyDown={(e) => onTabKeyDown(e, 'recommendations')}
            onClick={() => onSelectTab('recommendations')}
            className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
              activeTab === 'recommendations'
                ? 'border-[#0F766E] text-[#0F766E]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Procurement Recommendations</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] tabular-nums text-[#0F172A]">
              {recCount}
            </span>
          </button>

          <button
            ref={trackTabRef}
            id="tab-purchase-order-tracking"
            type="button"
            role="tab"
            aria-selected={activeTab === 'tracking'}
            aria-controls="panel-purchase-order-tracking"
            tabIndex={activeTab === 'tracking' ? 0 : -1}
            onKeyDown={(e) => onTabKeyDown(e, 'tracking')}
            onClick={() => onSelectTab('tracking')}
            className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
              activeTab === 'tracking'
                ? 'border-[#0F766E] text-[#0F766E]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Purchase Order Tracking</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] tabular-nums text-[#0F172A]">
              {scopedPosCount}
            </span>
            {delayedCount > 0 && (
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#B91C1C]">
                {delayedCount} Delayed
              </span>
            )}
          </button>
        </div>
      </div>

      <div className={`${CARD_CLS} flex flex-wrap items-center gap-2.5 p-3`}>
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]"
            aria-hidden="true"
          />
          <label htmlFor="proc-search" className="sr-only">
            Search procurement
          </label>
          <input
            id="proc-search"
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search medicine, facility, supplier..."
            className="h-8 w-full rounded-md border border-[#E2E8F0] pl-8 pr-3 text-xs placeholder:text-[#64748B]"
          />
        </div>

        <div>
          <label htmlFor="proc-fac" className="sr-only">
            Facility filter
          </label>
          <select
            id="proc-fac"
            value={facilityFilter}
            onChange={(e) => onFacilityChange(e.target.value)}
            className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
          >
            <option value="all">All Facilities</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        {activeTab === 'recommendations' ? (
          <div>
            <label htmlFor="proc-urg" className="sr-only">
              Urgency filter
            </label>
            <select
              id="proc-urg"
              value={urgency}
              onChange={(e) => onUrgencyChange(e.target.value)}
              className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs"
            >
              <option value="all">All Urgencies</option>
              <option value="Immediate">Immediate</option>
              <option value="Urgent">Urgent</option>
              <option value="Planned">Planned</option>
            </select>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Order status filter">
            {poStatusOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onPoStatusChange(opt.id)}
                className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  poStatusFilter === opt.id
                    ? opt.id === 'delayed'
                      ? 'border-[#B91C1C] bg-red-50 text-[#B91C1C]'
                      : 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                    : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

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
