import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SessionProvider } from './contexts/SessionProvider';
import { AppLayout } from './layouts/AppLayout';
import { LoadingState } from './components/ui/States';

const OverviewPage = lazy(() =>
  import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const InventoryPage = lazy(() =>
  import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage }))
);
const StockoutsPage = lazy(() =>
  import('./pages/StockoutsPage').then((m) => ({ default: m.StockoutsPage }))
);
const ExpiryPage = lazy(() =>
  import('./pages/ExpiryPage').then((m) => ({ default: m.ExpiryPage }))
);
const RedistributionPage = lazy(() =>
  import('./pages/RedistributionPage').then((m) => ({ default: m.RedistributionPage }))
);
const ProcurementPage = lazy(() =>
  import('./pages/ProcurementPage').then((m) => ({ default: m.ProcurementPage }))
);
const AssistantPage = lazy(() =>
  import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage }))
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const SimulatorPage = lazy(() =>
  import('./pages/SimulatorPage').then((m) => ({ default: m.SimulatorPage }))
);

export function AppRoutes() {
  return (
    <Suspense fallback={<LoadingState message="Loading view..." />}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/inventory" element={<InventoryPage />} />
          <Route path="/stockouts" element={<StockoutsPage />} />
          <Route path="/expiry" element={<ExpiryPage />} />
          <Route path="/redistribution" element={<RedistributionPage />} />
          <Route path="/procurement" element={<ProcurementPage />} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/simulator" element={<SimulatorPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <AppRoutes />
      </SessionProvider>
    </BrowserRouter>
  );
}
