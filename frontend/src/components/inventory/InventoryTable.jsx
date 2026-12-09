import React from 'react';
import { ChevronDown } from 'lucide-react';
import { formatINRPrecise } from '../../utils/format';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { CARD_CLS, formatDaysLeft, getExpiryClassName } from './inventoryConfig';

const TH_CLS = 'sticky top-0 z-10 bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]';
const MENU_ITEM_CLS = 'block w-full px-3 py-1.5 text-xs text-[#0F172A] hover:bg-slate-50';

function SortHeaderButton({ column, label, sortBy, sortDir, onSort }) {
  const arrow = sortBy === column ? (sortDir === 'asc' ? '↑' : '↓') : '';
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className="uppercase tracking-wider hover:text-[#0F172A]"
    >
      {label} {arrow}
    </button>
  );
}

function RowActionsMenu({ row, onAction }) {
  const actions = [
    { key: 'addBatch', label: 'Add Stock / Batch' },
    { key: 'adjust', label: 'Adjust Stock' },
    { key: 'consume', label: 'Record Consumption' },
    { key: 'edit', label: 'Edit Metadata' },
    { key: 'movements', label: 'Movement History' },
  ];

  return (
    <div
      role="menu"
      className="absolute right-2.5 top-10 z-30 w-44 rounded-md border border-[#E2E8F0] bg-white py-1 text-left shadow-lg"
    >
      {actions.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          onClick={() => onAction(item.key, row)}
          className={MENU_ITEM_CLS}
        >
          {item.label}
        </button>
      ))}
      <button
        type="button"
        role="menuitem"
        onClick={() => onAction('archive', row)}
        className="block w-full border-t border-[#E2E8F0] px-3 py-1.5 text-xs text-[#B91C1C] hover:bg-red-50"
      >
        {row.is_archived ? 'Restore Record' : 'Archive Record'}
      </button>
    </div>
  );
}

function InventoryDesktopRow({ row, isOpen, menuOpen, onToggleExpand, onToggleMenu, onAction }) {
  const expiryText = row.earliest_expiry
    ? `${row.days_to_earliest_expiry}d (${row.earliest_expiry})`
    : row.expiry_status;

  return (
    <tr className="transition-colors hover:bg-slate-50/80">
      <td className="px-2.5 py-2.5 align-top">
        <div className="break-words font-medium text-[#0F172A]">{row.medicine_name}</div>
        <div className="break-words text-[11px] text-[#475569]">
          {row.formulation} · {row.strength} · {formatINRPrecise(row.unit_cost)}/{row.unit}
        </div>
      </td>
      <td className="break-words px-2.5 py-2.5 align-top text-[#0F172A]">
        {row.facility_name} <span className="text-[#475569]">({row.facility_code})</span>
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-semibold text-[#0F172A]">
        {row.usable_quantity} {row.unit}
      </td>
      <td className="px-2.5 py-2.5 text-right align-top tabular-nums text-[#0F172A]">
        {formatDaysLeft(row)}
      </td>
      <td className="px-2.5 py-2.5 align-top">
        <span className={`break-words text-xs font-medium ${getExpiryClassName(row.expiry_status)}`}>
          {expiryText}
        </span>
      </td>
      <td className="px-2.5 py-2.5 align-top">
        <StatusBadge status={row.stock_status} />
      </td>
      <td className="relative px-2.5 py-2.5 text-right align-top">
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={`View Details — toggle batch details for ${row.medicine_name} at ${row.facility_name}`}
            onClick={onToggleExpand}
            className="inline-flex h-7 items-center rounded-md border border-[#0F766E] bg-white px-2 text-[11px] font-medium text-[#0F766E] transition-colors hover:bg-teal-50"
          >
            View Details
          </button>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Manage actions for ${row.medicine_name} at ${row.facility_name}`}
            onClick={onToggleMenu}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
          >
            <span>Manage</span>
            <ChevronDown className="h-3 w-3 text-[#475569]" aria-hidden="true" />
          </button>
        </div>
        {menuOpen && <RowActionsMenu row={row} onAction={onAction} />}
      </td>
    </tr>
  );
}

/**
 * Sortable inventory table for desktop, stacked cards for mobile, and pagination footer.
 */
export function InventoryTable({
  data,
  sortBy,
  sortDir,
  onToggleSort,
  expandedRow,
  onToggleExpand,
  openMenuKey,
  onToggleMenu,
  onRowAction,
  page,
  onPageChange,
}) {
  return (
    <div className={CARD_CLS}>
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left text-xs">
          <thead>
            <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
              <th className={`${TH_CLS} w-[21%]`}>
                <SortHeaderButton
                  column="medicine_name"
                  label="Medicine"
                  sortBy={sortBy}
                  sortDir={sortDir}
                  onSort={onToggleSort}
                />
              </th>
              <th className={`${TH_CLS} w-[18%]`}>
                <SortHeaderButton
                  column="facility_name"
                  label="Facility"
                  sortBy={sortBy}
                  sortDir={sortDir}
                  onSort={onToggleSort}
                />
              </th>
              <th className={`${TH_CLS} w-[11%] text-right`}>
                <SortHeaderButton
                  column="usable_quantity"
                  label="Usable"
                  sortBy={sortBy}
                  sortDir={sortDir}
                  onSort={onToggleSort}
                />
              </th>
              <th className={`${TH_CLS} w-[9%] text-right`}>
                <SortHeaderButton
                  column="days_until_stockout"
                  label="Days Left"
                  sortBy={sortBy}
                  sortDir={sortDir}
                  onSort={onToggleSort}
                />
              </th>
              <th className={`${TH_CLS} w-[12%]`}>Expiry</th>
              <th className={`${TH_CLS} w-[10%]`}>Status</th>
              <th className={`${TH_CLS} w-[19%] text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {data.items.map((row) => {
              const rowKey = `${row.facility_id}-${row.medicine_id}`;
              return (
                <InventoryDesktopRow
                  key={rowKey}
                  row={row}
                  isOpen={expandedRow === rowKey}
                  menuOpen={openMenuKey === rowKey}
                  onToggleExpand={() => onToggleExpand(expandedRow === rowKey ? null : rowKey)}
                  onToggleMenu={() => onToggleMenu(openMenuKey === rowKey ? null : rowKey)}
                  onAction={onRowAction}
                />
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-[#E2E8F0] md:hidden">
        {data.items.map((row) => {
          const rowKey = `${row.facility_id}-${row.medicine_id}`;
          return (
            <div key={rowKey} className="space-y-2 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#0F172A]">{row.medicine_name}</p>
                  <p className="text-[11px] text-[#475569]">
                    {row.formulation} · {row.strength} · {formatINRPrecise(row.unit_cost)}/{row.unit}
                  </p>
                  <p className="text-[#475569]">
                    {row.facility_name} ({row.facility_code})
                  </p>
                </div>
                <StatusBadge status={row.stock_status} />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <span>
                  Usable:{' '}
                  <strong className="tabular-nums">
                    {row.usable_quantity} {row.unit}
                  </strong>
                </span>
                <span className="text-right tabular-nums">
                  Days Left:{' '}
                  <strong>
                    {row.days_until_stockout !== null ? `${row.days_until_stockout}d` : 'N/A'}
                  </strong>
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onToggleExpand(expandedRow === rowKey ? null : rowKey)}
                >
                  View Details ({row.batches.length})
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onRowAction('addBatch', row)}>
                  Add Batch
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onRowAction('consume', row)}>
                  Consume
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onRowAction('adjust', row)}>
                  Adjust
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-2.5 text-xs text-[#475569]">
        <span>
          Page {data.page} of {data.total_pages} ({data.total} inventory records)
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= data.total_pages}
            onClick={() => onPageChange(Math.min(data.total_pages, page + 1))}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
