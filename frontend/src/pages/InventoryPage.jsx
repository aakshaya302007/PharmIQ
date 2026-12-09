import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, PackagePlus, Plus, RotateCcw, Search } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { formatINR, formatINRPrecise } from '../utils/format';
import {
  AddBatchModal,
  AddMedicineModal,
  AdjustStockModal,
  ConsumeStockModal,
  EditMetadataModal,
  MovementsModal,
} from '../components/InventoryDrawers';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DetailModal } from '../components/ui/DetailModal';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

const CARD_CLS =
  'rounded-lg border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export function InventoryPage() {
  const { selectedFacility, facilities, refreshTick, loading: sessionLoading } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlFac = searchParams.get('facilityId');
  const urlMed = searchParams.get('medicineId');
  const urlSearch = searchParams.get('search') || '';
  const [facilityFilter, setFacilityFilter] = useState(urlFac || selectedFacility);
  const [category, setCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expiryFilter, setExpiryFilter] = useState('all');
  const [search, setSearch] = useState(urlSearch);
  const [sortBy, setSortBy] = useState('medicine_name');
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(1);

  const [data, setData] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [medicinesMaster, setMedicinesMaster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [expandedRow, setExpandedRow] = useState(urlFac && urlMed ? `${urlFac}-${urlMed}` : null);
  const [openMenuKey, setOpenMenuKey] = useState(null);

  // Data-entry modal states
  const [addMedOpen, setAddMedOpen] = useState(false);
  const [addBatchOpen, setAddBatchOpen] = useState(false);
  const [batchPrefill, setBatchPrefill] = useState(null);
  const [adjustRow, setAdjustRow] = useState(null);
  const [consumeRow, setConsumeRow] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const [movementsRow, setMovementsRow] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const latestReqRef = useRef(0);

  useEffect(() => {
    if (!urlFac) {
      setFacilityFilter(selectedFacility);
      setPage(1);
    }
  }, [selectedFacility, urlFac]);

  const loadCatalogs = useCallback(async () => {
    try {
      const [supRes, medRes] = await Promise.all([api.getSuppliers(), api.getMedicinesMaster()]);
      setSuppliers(supRes.items || []);
      setMedicinesMaster(medRes.items || []);
    } catch {
      // Non-blocking fallback
    }
  }, []);

  const loadInventory = useCallback(async () => {
    const reqId = ++latestReqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await api.getInventory({
        facility_id: facilityFilter,
        medicine_id: urlMed || undefined,
        category,
        status: statusFilter,
        expiry_filter: expiryFilter,
        search,
        sort_by: sortBy,
        sort_dir: sortDir,
        page,
        page_size: 15,
      });
      if (reqId === latestReqRef.current) {
        setData(res);
      }
    } catch (err) {
      if (reqId === latestReqRef.current) {
        setError(err.message || 'Failed to load inventory');
      }
    } finally {
      if (reqId === latestReqRef.current) {
        setLoading(false);
      }
    }
  }, [facilityFilter, urlMed, category, statusFilter, expiryFilter, search, sortBy, sortDir, page]);

  useEffect(() => {
    if (!sessionLoading) {
      loadCatalogs();
      loadInventory();
    }
  }, [loadCatalogs, loadInventory, refreshTick, sessionLoading]);

  const handleDataChanged = async (msg) => {
    setNotice(msg);
    await loadCatalogs();
    await loadInventory();
  };

  const resetFilters = () => {
    setFacilityFilter('all');
    setCategory('all');
    setStatusFilter('all');
    setExpiryFilter('all');
    setSearch('');
    setSortBy('medicine_name');
    setSortDir('asc');
    setPage(1);
    setExpandedRow(null);
    if (urlFac || urlMed || urlSearch) {
      setSearchParams({});
    }
  };

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiveBusy(true);
    try {
      await api.archiveInventory({
        facility_id: archiveTarget.facility_id,
        medicine_id: archiveTarget.medicine_id,
        archived: !archiveTarget.is_archived,
        confirm: true,
      });
      setNotice(
        `${archiveTarget.is_archived ? 'Restored' : 'Archived'} ${archiveTarget.medicine_name} at ${archiveTarget.facility_code}.`
      );
      setArchiveTarget(null);
      await loadInventory();
    } catch (err) {
      setError(err.message || 'Archive action failed');
      setArchiveTarget(null);
    } finally {
      setArchiveBusy(false);
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Medicine Inventory"
        subtitle="Manage medicine formulations, FEFO batches, stock adjustments, and daily dispensing."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setBatchPrefill(null);
                setAddBatchOpen(true);
              }}
            >
              <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Stock
            </Button>
            <Button size="sm" onClick={() => setAddMedOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Medicine
            </Button>
          </>
        }
      />

      {notice && (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#047857]"
        >
          {notice}
        </div>
      )}

      {/* Compact Summary Cards */}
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

      {/* Filter Bar */}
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
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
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
              value={facilityFilter}
              onChange={(e) => {
                setFacilityFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]"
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
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]"
            >
              <option value="all">All Categories</option>
              {(data?.categories || []).map((c) => (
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
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]"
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
              value={expiryFilter}
              onChange={(e) => {
                setExpiryFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 flex-1 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs text-[#0F172A]"
            >
              <option value="all">All Expiry Dates</option>
              <option value="expiring_30">Expiring &le;30d</option>
              <option value="expiring_45">Expiring &le;45d</option>
              <option value="expired">Expired Present</option>
            </select>
            <Button variant="secondary" size="sm" onClick={resetFilters} title="Reset filters">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Reset</span>
            </Button>
          </div>
        </div>
      </div>

      <p className="text-xs font-medium text-[#475569]">
        Select <strong className="text-[#0F172A]">View Details</strong> to inspect FEFO batches, or{' '}
        <strong className="text-[#0F172A]">Manage</strong> to add stock, adjust counts, and record
        dispensing.
      </p>

      {loading ? (
        <LoadingState message="Loading medicine inventory..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadInventory} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState />
      ) : (
        <div className={CARD_CLS}>
          {/* Desktop Table (No horizontal scroll) */}
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                  <th className="sticky top-0 z-10 w-[21%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    <button
                      type="button"
                      onClick={() => toggleSort('medicine_name')}
                      className="uppercase tracking-wider hover:text-[#0F172A]"
                    >
                      Medicine {sortBy === 'medicine_name' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="sticky top-0 z-10 w-[18%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    <button
                      type="button"
                      onClick={() => toggleSort('facility_name')}
                      className="uppercase tracking-wider hover:text-[#0F172A]"
                    >
                      Facility {sortBy === 'facility_name' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="sticky top-0 z-10 w-[11%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    <button
                      type="button"
                      onClick={() => toggleSort('usable_quantity')}
                      className="uppercase tracking-wider hover:text-[#0F172A]"
                    >
                      Usable {sortBy === 'usable_quantity' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="sticky top-0 z-10 w-[9%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    <button
                      type="button"
                      onClick={() => toggleSort('days_until_stockout')}
                      className="uppercase tracking-wider hover:text-[#0F172A]"
                    >
                      Days Left{' '}
                      {sortBy === 'days_until_stockout' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                    </button>
                  </th>
                  <th className="sticky top-0 z-10 w-[12%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Expiry
                  </th>
                  <th className="sticky top-0 z-10 w-[10%] bg-[#F8FAFC] px-2.5 py-2.5 shadow-[inset_0_-1px_0_#E2E8F0]">
                    Status
                  </th>
                  <th className="sticky top-0 z-10 w-[19%] bg-[#F8FAFC] px-2.5 py-2.5 text-right shadow-[inset_0_-1px_0_#E2E8F0]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {data.items.map((row) => {
                  const rowKey = `${row.facility_id}-${row.medicine_id}`;
                  const isOpen = expandedRow === rowKey;
                  const menuOpen = openMenuKey === rowKey;
                  return (
                    <React.Fragment key={rowKey}>
                      <tr className="transition-colors hover:bg-slate-50/80">
                        <td className="px-2.5 py-2.5 align-top">
                          <div className="break-words font-medium text-[#0F172A]">
                            {row.medicine_name}
                          </div>
                          <div className="break-words text-[11px] text-[#475569]">
                            {row.formulation} · {row.strength} · {formatINRPrecise(row.unit_cost)}/
                            {row.unit}
                          </div>
                        </td>
                        <td className="break-words px-2.5 py-2.5 align-top text-[#0F172A]">
                          {row.facility_name}{' '}
                          <span className="text-[#475569]">({row.facility_code})</span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top tabular-nums font-semibold text-[#0F172A]">
                          {row.usable_quantity} {row.unit}
                        </td>
                        <td className="px-2.5 py-2.5 text-right align-top tabular-nums text-[#0F172A]">
                          {row.days_until_stockout !== null
                            ? `${row.days_until_stockout}d`
                            : row.data_quality === 'insufficient'
                              ? 'Insuff. data'
                              : 'No demand'}
                        </td>
                        <td className="px-2.5 py-2.5 align-top">
                          <span
                            className={`break-words text-xs font-medium ${
                              row.expiry_status === 'Near Expiry'
                                ? 'text-[#B45309]'
                                : row.expiry_status === 'Expired Present'
                                  ? 'text-[#DC2626]'
                                  : 'text-[#475569]'
                            }`}
                          >
                            {row.earliest_expiry
                              ? `${row.days_to_earliest_expiry}d (${row.earliest_expiry})`
                              : row.expiry_status}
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
                              onClick={() => setExpandedRow(isOpen ? null : rowKey)}
                              className="inline-flex h-7 items-center rounded-md border border-[#0F766E] bg-white px-2 text-[11px] font-medium text-[#0F766E] transition-colors hover:bg-teal-50"
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              aria-label={`Manage actions for ${row.medicine_name} at ${row.facility_name}`}
                              onClick={() => setOpenMenuKey(menuOpen ? null : rowKey)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                            >
                              <span>Manage</span>
                              <ChevronDown className="h-3 w-3 text-[#475569]" aria-hidden="true" />
                            </button>
                          </div>

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-2.5 top-10 z-30 w-44 rounded-md border border-[#E2E8F0] bg-white py-1 text-left shadow-lg"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuKey(null);
                                  setBatchPrefill({
                                    facility_id: row.facility_id,
                                    medicine_id: row.medicine_id,
                                  });
                                  setAddBatchOpen(true);
                                }}
                                className="block w-full px-3 py-1.5 text-xs text-[#0F172A] hover:bg-slate-50"
                              >
                                Add Stock / Batch
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuKey(null);
                                  setAdjustRow(row);
                                }}
                                className="block w-full px-3 py-1.5 text-xs text-[#0F172A] hover:bg-slate-50"
                              >
                                Adjust Stock
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuKey(null);
                                  setConsumeRow(row);
                                }}
                                className="block w-full px-3 py-1.5 text-xs text-[#0F172A] hover:bg-slate-50"
                              >
                                Record Consumption
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuKey(null);
                                  setEditRow(row);
                                }}
                                className="block w-full px-3 py-1.5 text-xs text-[#0F172A] hover:bg-slate-50"
                              >
                                Edit Metadata
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuKey(null);
                                  setMovementsRow(row);
                                }}
                                className="block w-full px-3 py-1.5 text-xs text-[#0F172A] hover:bg-slate-50"
                              >
                                Movement History
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuKey(null);
                                  setArchiveTarget(row);
                                }}
                                className="block w-full border-t border-[#E2E8F0] px-3 py-1.5 text-xs text-[#B91C1C] hover:bg-red-50"
                              >
                                {row.is_archived ? 'Restore Record' : 'Archive Record'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {data.items.map((row) => {
              const rowKey = `${row.facility_id}-${row.medicine_id}`;
              const isOpen = expandedRow === rowKey;
              return (
                <div key={rowKey} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-[#0F172A]">{row.medicine_name}</p>
                      <p className="text-[11px] text-[#475569]">
                        {row.formulation} · {row.strength} · {formatINRPrecise(row.unit_cost)}/
                        {row.unit}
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
                      onClick={() => setExpandedRow(isOpen ? null : rowKey)}
                    >
                      View Details ({row.batches.length})
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setBatchPrefill({
                          facility_id: row.facility_id,
                          medicine_id: row.medicine_id,
                        });
                        setAddBatchOpen(true);
                      }}
                    >
                      Add Batch
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setConsumeRow(row)}>
                      Consume
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setAdjustRow(row)}>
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
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= data.total_pages}
                onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Batch Breakdown Detail Modal */}
      {(() => {
        const detailRow = expandedRow
          ? (data?.items || []).find((r) => `${r.facility_id}-${r.medicine_id}` === expandedRow) ||
            null
          : null;
        return (
          <DetailModal
            open={Boolean(detailRow)}
            onOpenChange={(open) => !open && setExpandedRow(null)}
            title={
              detailRow
                ? `Batch Breakdown — ${detailRow.medicine_name} (${detailRow.strength})`
                : ''
            }
            subtitle={
              detailRow
                ? `${detailRow.facility_name} · ${detailRow.batches.length} batches · Safety Stock: ${detailRow.safety_stock} ${detailRow.unit}`
                : ''
            }
            headerBadge={detailRow ? <StatusBadge status={detailRow.stock_status} /> : null}
            closeLabel="Close batch details modal"
            footer={
              detailRow && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/stockouts?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                      className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F766E] hover:bg-teal-50"
                    >
                      Stockout Forecast →
                    </Link>
                    <Link
                      to={`/expiry?facilityId=${detailRow.facility_id}&medicineId=${detailRow.medicine_id}`}
                      className="inline-flex h-8 items-center rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#2563EB] hover:bg-blue-50"
                    >
                      Expiry Analysis →
                    </Link>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setBatchPrefill({
                          facility_id: detailRow.facility_id,
                          medicine_id: detailRow.medicine_id,
                        });
                        setExpandedRow(null);
                        setAddBatchOpen(true);
                      }}
                    >
                      Add Batch
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setExpandedRow(null)}>
                      Close
                    </Button>
                  </div>
                </div>
              )
            }
          >
            {detailRow && (
              <div className="space-y-3.5 text-xs">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Available Usable</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                      {detailRow.usable_quantity} {detailRow.unit}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Reserved Stock</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#2563EB]">
                      {detailRow.reserved_quantity} {detailRow.unit}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Expired Excluded</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#DC2626]">
                      {detailRow.expired_quantity} {detailRow.unit}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[11px] text-[#475569]">Usable Valuation</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F766E]">
                      {formatINR(detailRow.valuation_inr)}
                    </p>
                  </div>
                </div>

                <div className="rounded-md border border-[#E2E8F0] bg-white">
                  <table className="w-full table-fixed text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-slate-50/70 text-[#475569]">
                        <th className="w-[18%] px-2.5 py-2 font-medium">Batch #</th>
                        <th className="w-[13%] px-2.5 py-2 font-medium">Expiry</th>
                        <th className="w-[14%] px-2.5 py-2 font-medium">Storage</th>
                        <th className="w-[11%] px-2.5 py-2 text-right font-medium">Unit Cost</th>
                        <th className="w-[11%] px-2.5 py-2 text-right font-medium">On Hand</th>
                        <th className="w-[11%] px-2.5 py-2 text-right font-medium">Reserved</th>
                        <th className="w-[11%] px-2.5 py-2 text-right font-medium">Usable</th>
                        <th className="w-[11%] px-2.5 py-2 font-medium">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {detailRow.batches.map((b) => (
                        <tr key={b.batch_id}>
                          <td className="break-all px-2.5 py-2 font-mono text-[#0F172A]">
                            {b.batch_number}
                          </td>
                          <td className="px-2.5 py-2 tabular-nums">{b.expiry_date}</td>
                          <td className="px-2.5 py-2 capitalize">
                            {b.storage_condition.replace('_', ' ')}
                          </td>
                          <td className="px-2.5 py-2 text-right tabular-nums">
                            {formatINRPrecise(b.unit_cost)}
                          </td>
                          <td className="px-2.5 py-2 text-right tabular-nums">
                            {b.quantity_on_hand}
                          </td>
                          <td className="px-2.5 py-2 text-right tabular-nums">
                            {b.quantity_reserved}
                          </td>
                          <td className="px-2.5 py-2 text-right tabular-nums font-medium">
                            {b.available_quantity}
                          </td>
                          <td className="px-2.5 py-2">
                            <StatusBadge status={b.is_expired ? 'Expired' : 'Healthy'} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </DetailModal>
        );
      })()}

      {/* Data-Entry Modals */}
      <AddMedicineModal
        open={addMedOpen}
        onOpenChange={setAddMedOpen}
        facilities={facilities}
        suppliers={suppliers}
        onSuccess={handleDataChanged}
      />
      <AddBatchModal
        open={addBatchOpen}
        onOpenChange={setAddBatchOpen}
        facilities={facilities}
        medicines={medicinesMaster}
        prefill={batchPrefill}
        onSuccess={handleDataChanged}
      />
      <AdjustStockModal
        open={Boolean(adjustRow)}
        onOpenChange={(o) => !o && setAdjustRow(null)}
        row={adjustRow}
        onSuccess={handleDataChanged}
      />
      <ConsumeStockModal
        open={Boolean(consumeRow)}
        onOpenChange={(o) => !o && setConsumeRow(null)}
        row={consumeRow}
        onSuccess={handleDataChanged}
      />
      <EditMetadataModal
        open={Boolean(editRow)}
        onOpenChange={(o) => !o && setEditRow(null)}
        row={editRow}
        onSuccess={handleDataChanged}
      />
      <MovementsModal
        open={Boolean(movementsRow)}
        onOpenChange={(o) => !o && setMovementsRow(null)}
        row={movementsRow}
      />
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title={archiveTarget?.is_archived ? 'Restore Medicine Record' : 'Archive Medicine Record'}
        description={
          archiveTarget
            ? `${archiveTarget.is_archived ? 'Restores' : 'Archives'} ${archiveTarget.medicine_name} at ${archiveTarget.facility_name}. Batch and audit history are preserved.`
            : ''
        }
        confirmLabel={archiveTarget?.is_archived ? 'Restore' : 'Archive'}
        confirmVariant={archiveTarget?.is_archived ? 'primary' : 'danger'}
        busy={archiveBusy}
        onConfirm={handleConfirmArchive}
      />
    </div>
  );
}
