import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import { useSession } from '../hooks/useSession';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { BatchEligibilityPanel } from '../components/redistribution/BatchEligibilityPanel';
import {
  ACTION_META,
  buildProposalQuery,
  DEFAULT_FILTERS,
  getDeepLinkContextKey,
  hasAnyActiveFilter,
  parseUrlFilters,
  requiresControlledAck,
} from '../components/redistribution/redistributionConfig';
import { RedistributionFilters } from '../components/redistribution/RedistributionFilters';
import { RedistributionSummaryCards } from '../components/redistribution/RedistributionSummaryCards';
import { RedistributionTable } from '../components/redistribution/RedistributionTable';
import { TransferReviewModal } from '../components/redistribution/TransferReviewModal';

function ProposalsResultsSection({
  loading,
  error,
  hasData,
  itemsCount,
  hasActiveFilters,
  onRetry,
  onClearFilters,
  tableProps,
}) {
  if (loading) {
    return <LoadingState message="Evaluating redistribution constraints..." />;
  }
  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }
  if (!hasData || itemsCount === 0) {
    return (
      <EmptyState
        title="No redistribution proposals match these filters"
        description="Try clearing search/filters, switching status tabs, or recalculating proposals."
        action={
          hasActiveFilters ? (
            <Button size="sm" variant="secondary" onClick={onClearFilters}>
              Clear Filters
            </Button>
          ) : null
        }
      />
    );
  }
  return <RedistributionTable {...tableProps} />;
}

/**
 * Smart Redistribution page coordinating filter state, transfer review modals, and safety confirmations.
 */
export function RedistributionPage() {
  const { facilities, refreshTick, loading: sessionLoading } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQueryKey = searchParams.toString();
  const urlProposalId = searchParams.get('proposalId');

  const [filters, setFilters] = useState(() => parseUrlFilters(searchParams));
  const [medicinesCatalog, setMedicinesCatalog] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState(null);
  const [selectedId, setSelectedId] = useState(urlProposalId || null);
  const [checksOpen, setChecksOpen] = useState(Boolean(urlProposalId));
  const [transportOpen, setTransportOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [drawerFeedback, setDrawerFeedback] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const autoOpenedKeyRef = useRef('');
  const prevQueryKeyRef = useRef(urlQueryKey);
  const latestReqRef = useRef(0);

  useEffect(() => {
    if (prevQueryKeyRef.current === urlQueryKey) return;
    prevQueryKeyRef.current = urlQueryKey;
    if (urlProposalId) {
      setSelectedId(urlProposalId);
      setChecksOpen(true);
    }
    setFilters(parseUrlFilters(searchParams));
    setPage(1);
  }, [searchParams, urlQueryKey, urlProposalId]);

  useEffect(() => {
    if (sessionLoading) return;
    api
      .getMedicinesMaster()
      .then((res) => setMedicinesCatalog(res.items || []))
      .catch(() => {});
  }, [sessionLoading]);

  const loadProposals = useCallback(async () => {
    const reqId = ++latestReqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await api.getRedistribution(buildProposalQuery(filters));
      if (reqId !== latestReqRef.current) return;
      setData(res);

      const contextKey = getDeepLinkContextKey(filters, urlProposalId);
      const matched = res.items || [];
      if (contextKey && autoOpenedKeyRef.current !== contextKey && matched.length === 1) {
        autoOpenedKeyRef.current = contextKey;
        setSelectedId(matched[0].id);
        setChecksOpen(true);
      }
    } catch (err) {
      if (reqId === latestReqRef.current) {
        setError(err.message || 'Failed to load redistribution proposals');
      }
    } finally {
      if (reqId === latestReqRef.current) setLoading(false);
    }
  }, [filters, urlProposalId]);

  useEffect(() => {
    if (!sessionLoading) loadProposals();
  }, [loadProposals, refreshTick, sessionLoading]);

  const items = useMemo(() => data?.items || [], [data]);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  const selected = useMemo(
    () => items.find((i) => i.id === selectedId) || null,
    [items, selectedId]
  );

  const hasActiveFilters = useMemo(() => hasAnyActiveFilter(filters), [filters]);

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const clearAllFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setSelectedId(null);
    setPage(1);
    autoOpenedKeyRef.current = '';
    setSearchParams({});
  };

  const openProposalDrawer = (proposal) => {
    setSelectedId(proposal.id);
    setChecksOpen(false);
    setTransportOpen(false);
    setDrawerFeedback('');
  };

  const handleRowButtonClick = (e, proposal) => {
    e.stopPropagation();
    openProposalDrawer(proposal);
    if (proposal.status === 'approved_reserved') {
      setPendingAction({ proposal, action: 'dispatch' });
    } else if (proposal.status === 'in_transit') {
      setPendingAction({ proposal, action: 'complete' });
    }
  };

  const handleSync = async () => {
    setLoading(true);
    setDrawerFeedback('');
    try {
      await api.syncRedistribution(14);
      setPage(1);
      await loadProposals();
    } catch (err) {
      setError(err.message || 'Failed to recalculate proposals');
      setLoading(false);
    }
  };

  const handleConfirmAction = async (controlledAck = false) => {
    if (!pendingAction) return;
    const executedAction = pendingAction.action;
    setBusy(true);
    setActionMsg('');
    try {
      const res = await api.actOnRedistribution(
        pendingAction.proposal.id,
        executedAction,
        true,
        '',
        null,
        Boolean(controlledAck)
      );
      setPendingAction(null);
      const nextStatus = res.proposal?.status?.replace('_', ' ') || 'completed';
      setActionMsg(`Simulated workflow updated: ${nextStatus}.`);
      setDrawerFeedback(ACTION_META[executedAction]?.feedback || '');
      await loadProposals();
    } catch (err) {
      setError(err.message || 'Action failed');
      setPendingAction(null);
    } finally {
      setBusy(false);
    }
  };

  const closeReviewModal = () => {
    setSelectedId(null);
    setDrawerFeedback('');
    if (!urlProposalId) return;
    const next = new URLSearchParams(searchParams);
    next.delete('proposalId');
    setSearchParams(next);
  };

  const actionMeta = ACTION_META[pendingAction?.action];
  const tableProps = {
    pagedItems,
    selectedId,
    onOpenProposal: openProposalDrawer,
    onActionClick: handleRowButtonClick,
    safePage,
    totalPages,
    startRow: totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1,
    endRow: Math.min(safePage * pageSize, totalItems),
    totalItems,
    onPrevPage: () => setPage((p) => Math.max(1, p - 1)),
    onNextPage: () => setPage((p) => Math.min(totalPages, p + 1)),
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Smart Redistribution"
        subtitle="Constraint-validated shortage relief and expiry-rescue transfers with whole-package safety enforcement."
        actions={
          <Button variant="secondary" size="sm" onClick={handleSync} disabled={loading}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Recalculate Proposals
          </Button>
        }
      />

      {data && <RedistributionSummaryCards summary={data.summary || {}} />}

      {actionMsg && (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#047857]"
        >
          {actionMsg}
        </div>
      )}

      <BatchEligibilityPanel
        assessment={data?.batch_assessment}
        proposalCount={items.length}
        onClearFilters={clearAllFilters}
      />

      <RedistributionFilters
        filters={filters}
        onFilterChange={updateFilter}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearAllFilters}
        totalItems={totalItems}
        totalUnfiltered={data?.total_unfiltered}
        facilities={facilities}
        medicinesCatalog={medicinesCatalog}
        onStatusChange={(tabId) => {
          updateFilter('statusFilter', tabId);
          setSelectedId(null);
        }}
        summary={data?.summary || {}}
        pageSize={pageSize}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />

      <p className="text-xs font-medium text-[#475569]">
        Review a proposed transfer to inspect safety checks, approve and simulate redistribution.
      </p>

      <ProposalsResultsSection
        loading={loading}
        error={error}
        hasData={Boolean(data)}
        itemsCount={items.length}
        hasActiveFilters={hasActiveFilters}
        onRetry={loadProposals}
        onClearFilters={clearAllFilters}
        tableProps={tableProps}
      />

      <TransferReviewModal
        selected={selected}
        drawerFeedback={drawerFeedback}
        transportOpen={transportOpen}
        onToggleTransport={() => setTransportOpen((o) => !o)}
        checksOpen={checksOpen}
        onToggleChecks={() => setChecksOpen((o) => !o)}
        onOpenChange={(open) => !open && closeReviewModal()}
        onRequestAction={(proposal, action) => setPendingAction({ proposal, action })}
        onClose={() => {
          setSelectedId(null);
          setDrawerFeedback('');
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(open) => !open && setPendingAction(null)}
        title={actionMeta?.title || ''}
        description={actionMeta?.desc || ''}
        confirmLabel={actionMeta?.label || 'Confirm'}
        confirmVariant={actionMeta?.variant || 'primary'}
        busy={busy}
        requireComplianceCheck={requiresControlledAck(pendingAction)}
        complianceLabel="I confirm Schedule X / controlled-substance custody verification and dual-sign authorization."
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
