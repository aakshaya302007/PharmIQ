import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PackagePlus, Plus } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import {
  AddBatchModal,
  AddMedicineModal,
  AdjustStockModal,
  ConsumeStockModal,
  EditMetadataModal,
  MovementsModal,
} from '../components/InventoryDrawers';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { getInitialInventoryFilters } from '../components/inventory/inventoryConfig';
import { InventoryBatchModal } from '../components/inventory/InventoryBatchModal';
import { InventorySummaryAndFilters } from '../components/inventory/InventorySummaryAndFilters';
import { InventoryTable } from '../components/inventory/InventoryTable';

/**
 * Medicine Inventory workspace coordinating batch breakdown views, stock mutations, and audits.
 */
function InventoryResultsSection({ loading, error, data, onRetry, tableProps }) {
  if (loading) return <LoadingState message="Loading medicine inventory..." />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (!data || data.items.length === 0) return <EmptyState />;
  return <InventoryTable {...tableProps} />;
}

export function InventoryPage() {
  const { selectedFacility, facilities, refreshTick, loading: sessionLoading } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlFac = searchParams.get('facilityId');
  const urlMed = searchParams.get('medicineId');
  const urlSearch = searchParams.get('search') || '';

  const [filters, setFilters] = useState(() =>
    getInitialInventoryFilters(searchParams, selectedFacility)
  );
  const [page, setPage] = useState(1);

  const [data, setData] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [medicinesMaster, setMedicinesMaster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [expandedRow, setExpandedRow] = useState(urlFac && urlMed ? `${urlFac}-${urlMed}` : null);
  const [openMenuKey, setOpenMenuKey] = useState(null);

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
    if (urlFac) return;
    setFilters((prev) => {
      if (prev.facilityFilter === selectedFacility) return prev;
      setPage(1);
      return { ...prev, facilityFilter: selectedFacility };
    });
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
        facility_id: filters.facilityFilter,
        medicine_id: urlMed || undefined,
        category: filters.category,
        status: filters.statusFilter,
        expiry_filter: filters.expiryFilter,
        search: filters.search,
        sort_by: filters.sortBy,
        sort_dir: filters.sortDir,
        page,
        page_size: 15,
      });
      if (reqId === latestReqRef.current) setData(res);
    } catch (err) {
      if (reqId === latestReqRef.current) setError(err.message || 'Failed to load inventory');
    } finally {
      if (reqId === latestReqRef.current) setLoading(false);
    }
  }, [filters, urlMed, page]);

  useEffect(() => {
    if (sessionLoading) return;
    loadCatalogs();
    loadInventory();
  }, [loadCatalogs, loadInventory, refreshTick, sessionLoading]);

  const handleDataChanged = async (msg) => {
    setNotice(msg);
    await loadCatalogs();
    await loadInventory();
  };

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const resetFilters = () => {
    setFilters({
      facilityFilter: 'all',
      category: 'all',
      statusFilter: 'all',
      expiryFilter: 'all',
      search: '',
      sortBy: 'medicine_name',
      sortDir: 'asc',
    });
    setPage(1);
    setExpandedRow(null);
    if (urlFac || urlMed || urlSearch) setSearchParams({});
  };

  const toggleSort = (col) => {
    setFilters((prev) => ({
      ...prev,
      sortBy: col,
      sortDir: prev.sortBy === col && prev.sortDir === 'asc' ? 'desc' : 'asc',
    }));
  };

  const handleRowAction = (actionKey, row) => {
    setOpenMenuKey(null);
    if (actionKey === 'addBatch') {
      setBatchPrefill({ facility_id: row.facility_id, medicine_id: row.medicine_id });
      setAddBatchOpen(true);
      return;
    }
    const setters = {
      adjust: setAdjustRow,
      consume: setConsumeRow,
      edit: setEditRow,
      movements: setMovementsRow,
      archive: setArchiveTarget,
    };
    setters[actionKey]?.(row);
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
      const verb = archiveTarget.is_archived ? 'Restored' : 'Archived';
      setNotice(`${verb} ${archiveTarget.medicine_name} at ${archiveTarget.facility_code}.`);
      setArchiveTarget(null);
      await loadInventory();
    } catch (err) {
      setError(err.message || 'Archive action failed');
      setArchiveTarget(null);
    } finally {
      setArchiveBusy(false);
    }
  };

  const detailRow = useMemo(
    () =>
      expandedRow
        ? (data?.items || []).find((r) => `${r.facility_id}-${r.medicine_id}` === expandedRow) || null
        : null,
    [data?.items, expandedRow]
  );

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

      <InventorySummaryAndFilters
        summary={data?.summary}
        filters={filters}
        onFilterChange={updateFilter}
        facilities={facilities}
        categories={data?.categories || []}
        onResetFilters={resetFilters}
      />

      <p className="text-xs font-medium text-[#475569]">
        Select <strong className="text-[#0F172A]">View Details</strong> to inspect FEFO batches, or{' '}
        <strong className="text-[#0F172A]">Manage</strong> to add stock, adjust counts, and record
        dispensing.
      </p>

      <InventoryResultsSection
        loading={loading}
        error={error}
        data={data}
        onRetry={loadInventory}
        tableProps={{
          data,
          sortBy: filters.sortBy,
          sortDir: filters.sortDir,
          onToggleSort: toggleSort,
          expandedRow,
          onToggleExpand: setExpandedRow,
          openMenuKey,
          onToggleMenu: setOpenMenuKey,
          onRowAction: handleRowAction,
          page,
          onPageChange: setPage,
        }}
      />

      <InventoryBatchModal
        detailRow={detailRow}
        onClose={() => setExpandedRow(null)}
        onAddBatch={(row) => {
          setBatchPrefill({ facility_id: row.facility_id, medicine_id: row.medicine_id });
          setExpandedRow(null);
          setAddBatchOpen(true);
        }}
      />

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
