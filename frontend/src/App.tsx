import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from './i18n/LanguageContext';
import { StoreProvider } from './context/StoreContext';
import { DeviceProvider } from './context/DeviceContext';
import { Layout } from './components/Layout';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const BillingPage = lazy(() =>
  import('./pages/BillingPage').then((m) => ({ default: m.BillingPage }))
);
const InventoryPage = lazy(() =>
  import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage }))
);
const UdhaarPage = lazy(() =>
  import('./pages/UdhaarPage').then((m) => ({ default: m.UdhaarPage }))
);
const SuppliersPage = lazy(() =>
  import('./pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage }))
);
const GallaPage = lazy(() =>
  import('./pages/GallaPage').then((m) => ({ default: m.GallaPage }))
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const PlansSettingsPage = lazy(() =>
  import('./pages/PlansSettingsPage').then((m) => ({ default: m.PlansSettingsPage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 20_000
    }
  }
});

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <StoreProvider>
          <DeviceProvider>
            <BrowserRouter>
              <Layout>
                <Suspense
                  fallback={
                    <div className="py-20 text-center text-sm text-ink-muted">Loading...</div>
                  }
                >
                  <Routes>
                    <Route path="/dashboard" element={<DashboardPage />} />
                    <Route path="/billing" element={<BillingPage />} />
                    <Route path="/inventory" element={<InventoryPage />} />
                    <Route path="/udhaar" element={<UdhaarPage />} />
                    <Route path="/suppliers" element={<SuppliersPage />} />
                    <Route path="/galla" element={<GallaPage />} />
                    <Route path="/analytics" element={<AnalyticsPage />} />
                    <Route path="/plans" element={<PlansSettingsPage />} />
                    <Route path="*" element={<Navigate to="/dashboard" replace />} />
                  </Routes>
                </Suspense>
              </Layout>
            </BrowserRouter>
          </DeviceProvider>
        </StoreProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
};

export default App;
