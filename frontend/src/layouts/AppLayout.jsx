import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bot,
  CalendarClock,
  ChevronLeft,
  LayoutDashboard,
  Menu,
  Package,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  Sliders,
  X,
} from 'lucide-react';
import { useSession } from '../hooks/useSession';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { cn } from '../utils/cn';

const NAV_GROUPS = [
  {
    label: 'WORKSPACE',
    items: [
      { to: '/', label: 'Overview', Icon: LayoutDashboard },
      { to: '/inventory', label: 'Medicine Inventory', Icon: Package },
    ],
  },
  {
    label: 'INTELLIGENCE',
    items: [
      { to: '/stockouts', label: 'Stockout Predictions', Icon: Activity },
      { to: '/expiry', label: 'Expiry Intelligence', Icon: CalendarClock },
      { to: '/redistribution', label: 'Smart Redistribution', Icon: ArrowLeftRight },
      { to: '/procurement', label: 'Procurement Planning', Icon: ShoppingCart },
    ],
  },
  {
    label: 'TOOLS',
    items: [
      { to: '/assistant', label: 'AI Assistant', Icon: Bot },
      { to: '/analytics', label: 'Reports & Analytics', Icon: BarChart3 },
      { to: '/simulator', label: 'Scenario Simulator', Icon: Sliders },
    ],
  },
];

function getBreadcrumb(pathname) {
  for (const group of NAV_GROUPS) {
    const match = group.items.find((i) => i.to === pathname);
    if (match) {
      return { group: group.label, page: match.label };
    }
  }
  return { group: 'WORKSPACE', page: 'Overview' };
}

export function AppLayout() {
  const {
    session,
    facilities,
    selectedFacility,
    setSelectedFacility,
    triggerRefresh,
    resetDemo,
    loading,
  } = useSession();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const location = useLocation();
  const crumb = getBreadcrumb(location.pathname);

  const activeScenarioType = session?.active_scenario?.scenario_type;
  const isValidationMode = session?.dataset_mode === 'official_example';

  const handleConfirmReset = async () => {
    setResetBusy(true);
    try {
      await resetDemo('standard');
      setResetDialogOpen(false);
    } finally {
      setResetBusy(false);
    }
  };

  const brandEmblem = (sizeClass = 'h-11 w-11') => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={`${sizeClass} shrink-0`}
    >
      <rect width="40" height="40" rx="9" fill="#0D9488" />
      <rect x="16.5" y="6" width="7" height="28" rx="1.8" fill="#FFFFFF" fillOpacity="0.18" />
      <rect x="6" y="16.5" width="28" height="7" rx="1.8" fill="#FFFFFF" fillOpacity="0.18" />
      <path
        d="M5 20h5.2l2.6-6.4 4.6 12.8 3.4-6.4H35"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  const sidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col overflow-hidden bg-[#101827] text-slate-200 select-none">
      {/* Fixed Logo Header */}
      <div
        className={`flex h-16 shrink-0 items-center border-b border-slate-800/80 ${
          collapsed && !isMobile ? 'justify-center px-2' : 'justify-between gap-2 px-3'
        }`}
      >
        {!collapsed || isMobile ? (
          <>
            <div className="flex min-w-0 items-center gap-2.5">
              {brandEmblem('h-11 w-11')}
              <div className="min-w-0 leading-none">
                <span className="block text-[21px] font-bold tracking-tight text-white">
                  Pharm<span className="text-[#2DD4BF]">IQ</span>
                </span>
                <span className="mt-1 block whitespace-nowrap text-[9px] font-semibold tracking-[0.06em] text-slate-300">
                  STAY STOCKED. SAVE LIVES.
                </span>
              </div>
            </div>
            {!isMobile ? (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Collapse sidebar"
                className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="shrink-0 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand sidebar"
            title="PharmIQ — Expand navigation"
            className="flex h-11 w-11 items-center justify-center rounded-xl transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]"
          >
            {brandEmblem('h-10 w-10')}
          </button>
        )}
      </div>

      {/* Scrollable Navigation Region (thin dark scrollbar only when needed) */}
      <nav
        aria-label="Main navigation"
        className="sidebar-scroll flex-1 space-y-2.5 overflow-y-auto overflow-x-hidden px-2.5 py-2"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {(!collapsed || isMobile) && (
              <p className="mb-1 px-2.5 text-[10px] font-semibold tracking-wider text-slate-400">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map(({ to, label, Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={to === '/'}
                    onClick={() => isMobile && setMobileOpen(false)}
                    title={collapsed && !isMobile ? label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'flex h-10 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors',
                        isActive
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white',
                        collapsed && !isMobile && 'justify-center px-0'
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {(!collapsed || isMobile) && <span className="truncate">{label}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {/* Fixed Compact Footer */}
      <div className="shrink-0 border-t border-slate-800/80 px-2.5 py-2 space-y-1.5">
        {(!collapsed || isMobile) && (
          <div className="rounded-md bg-slate-800/60 px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-medium text-slate-200">
                Inventory Team
              </span>
              <span className="shrink-0 rounded bg-teal-500/20 px-1.5 py-0.5 text-[10px] font-medium text-teal-300">
                Simulated
              </span>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setResetDialogOpen(true)}
          className={cn(
            'flex h-8 w-full items-center gap-2 rounded-md border border-slate-700/80 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white',
            collapsed && !isMobile && 'justify-center px-0'
          )}
          title="Reset Demo"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {(!collapsed || isMobile) && <span>Reset Demo</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F5F7FA] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[#0F766E] focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      {/* Fixed Full-Height Desktop Sidebar (244px expanded, 64px collapsed) */}
      <aside
        className={cn(
          'hidden md:flex h-full shrink-0 flex-col border-r border-slate-800 transition-all duration-150',
          collapsed ? 'w-16' : 'w-[244px]'
        )}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-50 h-full w-[244px]">{sidebarContent(true)}</div>
        </div>
      )}

      {/* Independently Scrollable Main Content Shell */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-[#475569] hover:bg-slate-100 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-1.5 truncate text-xs text-[#475569]"
            >
              <span className="hidden sm:inline">PharmIQ</span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="hidden sm:inline capitalize">{crumb.group.toLowerCase()}</span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-[#0F172A]">{crumb.page}</span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className={cn(
                'hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium',
                isValidationMode
                  ? 'border-blue-200 bg-blue-50 text-[#1D4ED8]'
                  : activeScenarioType
                    ? 'border-amber-200 bg-amber-50 text-[#B45309]'
                    : 'border-[#E2E8F0] bg-[#F5F7FA] text-[#475569]'
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isValidationMode
                    ? 'bg-[#2563EB]'
                    : activeScenarioType
                      ? 'bg-[#D97706]'
                      : 'bg-[#0D9488]'
                )}
                aria-hidden="true"
              />
              {isValidationMode
                ? 'Official Validation Scenario'
                : activeScenarioType
                  ? `Scenario: ${activeScenarioType.replace(/_/g, ' ')}`
                  : 'Simulated Network'}
            </span>

            <label htmlFor="global-facility-select" className="sr-only">
              Select healthcare facility
            </label>
            <select
              id="global-facility-select"
              value={selectedFacility}
              onChange={(e) => setSelectedFacility(e.target.value)}
              className="h-8 max-w-[185px] rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:border-slate-300"
            >
              <option value="all">All Facilities ({facilities.length})</option>
              {facilities.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={triggerRefresh}
              disabled={loading}
              aria-label="Refresh workspace data"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5 text-[#475569]', loading && 'animate-spin')}
                aria-hidden="true"
              />
              <span className="hidden md:inline">Refresh</span>
            </button>
          </div>
        </header>

        <main id="main-content" className="panel-scroll flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1600px] p-4 lg:p-5">
            <Outlet />
          </div>
        </main>
      </div>

      <ConfirmDialog
        open={resetDialogOpen}
        onOpenChange={setResetDialogOpen}
        title="Reset Simulated Workspace"
        description="This restores your isolated demo session to its baseline simulated inventory, clears active scenario overrides, and resets pending redistribution workflows."
        confirmLabel="Reset Workspace"
        confirmVariant="primary"
        busy={resetBusy}
        onConfirm={handleConfirmReset}
      />
    </div>
  );
}
