import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from './i18n/LanguageContext';
import { StoreProvider, useStore } from './context/StoreContext';
import { DeviceProvider } from './context/DeviceContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { DashboardSkeleton } from './components/Skeletons';
import {
  AuthLoadingSplash,
  OnboardingRoute,
  ProtectedRoute,
  PublicOnlyRoute
} from './components/ProtectedRoute';
import { AuthPage } from './pages/AuthPage';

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

const AuthCallbackPage: React.FC = () => {
  const { isAuthenticated, isLoading, needsOnboarding } = useStore();
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const authError =
      params.get('error_description') ||
      hashParams.get('error_description') ||
      params.get('error') ||
      hashParams.get('error');

    if (authError) {
      navigate('/login', { replace: true, state: { authError } });
      return;
    }
    if (isLoading) return;

    if (needsOnboarding) {
      navigate('/onboarding', { replace: true });
    } else if (isAuthenticated) {
      navigate('/dashboard', { replace: true });
    } else {
      navigate('/login', { replace: true });
    }
  }, [isAuthenticated, isLoading, needsOnboarding, navigate]);

  return <AuthLoadingSplash />;
};

const ProtectedShell: React.FC = () => (
  <ProtectedRoute>
    <Layout>
      <Suspense fallback={<DashboardSkeleton />}>
        <Outlet />
      </Suspense>
    </Layout>
  </ProtectedRoute>
);

const AppRoutes: React.FC = () => (
  <Routes>
    {/* Public Auth Routes */}
    <Route
      path="/login"
      element={
        <PublicOnlyRoute>
          <AuthPage initialView="login" />
        </PublicOnlyRoute>
      }
    />
    <Route
      path="/signup"
      element={
        <PublicOnlyRoute>
          <AuthPage initialView="register" />
        </PublicOnlyRoute>
      }
    />
    <Route
      path="/forgot-password"
      element={
        <PublicOnlyRoute>
          <AuthPage initialView="reset" />
        </PublicOnlyRoute>
      }
    />
    <Route path="/reset-password" element={<AuthPage initialView="update-password" />} />
    <Route path="/auth/callback" element={<AuthCallbackPage />} />

    {/* First-time Shop Setup for Verified Supabase Users */}
    <Route
      path="/onboarding"
      element={
        <OnboardingRoute>
          <AuthPage initialView="onboarding" />
        </OnboardingRoute>
      }
    />

    {/* Protected Application Routes */}
    <Route element={<ProtectedShell />}>
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/billing" element={<BillingPage />} />
      <Route path="/inventory" element={<InventoryPage />} />
      <Route path="/udhaar" element={<UdhaarPage />} />
      <Route path="/suppliers" element={<SuppliersPage />} />
      <Route path="/galla" element={<GallaPage />} />
      <Route path="/analytics" element={<AnalyticsPage />} />
      <Route path="/plans" element={<PlansSettingsPage />} />
    </Route>

    <Route path="/" element={<Navigate to="/dashboard" replace />} />
    <Route path="*" element={<Navigate to="/dashboard" replace />} />
  </Routes>
);

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <StoreProvider>
            <DeviceProvider>
              <BrowserRouter>
                <AppRoutes />
              </BrowserRouter>
            </DeviceProvider>
          </StoreProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
