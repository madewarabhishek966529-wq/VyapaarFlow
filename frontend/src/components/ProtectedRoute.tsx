import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { UserRole } from '@vyapaarflow/shared';
import { useStore } from '../context/StoreContext';

export const AuthLoadingSplash: React.FC = () => (
  <div className="min-h-screen bg-khata-bg flex items-center justify-center p-6">
    <div className="flex items-center gap-3 text-sm text-ink-secondary">
      <div className="w-8 h-8 rounded-lg bg-ochre text-white flex items-center justify-center font-mono text-xs font-medium">
        VF
      </div>
      <span>Opening shop ledger...</span>
    </div>
  </div>
);

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  children?: React.ReactNode;
}

/**
 * Guards authenticated shop routes:
 * - Waits for Supabase/session claim verification
 * - Sends verified users without a shop to /onboarding
 * - Sends unauthenticated visitors to /login while preserving intended return path
 * - Enforces optional RBAC allowedRoles
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRoles, children }) => {
  const { isAuthenticated, isLoading, needsOnboarding, user } = useStore();
  const location = useLocation();

  if (isLoading) {
    return <AuthLoadingSplash />;
  }

  if (needsOnboarding) {
    return <Navigate to="/onboarding" replace />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && user && !allowedRoles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};

interface PublicOnlyRouteProps {
  children: React.ReactNode;
}

function getSafeReturnPath(state: unknown): string {
  const from = (state as { from?: { pathname?: string; search?: string } } | null)?.from;
  const pathname = from?.pathname || '';
  if (pathname.startsWith('/') && !pathname.startsWith('//') && pathname !== '/login') {
    return `${pathname}${from?.search || ''}`;
  }
  return '/dashboard';
}

export const PublicOnlyRoute: React.FC<PublicOnlyRouteProps> = ({ children }) => {
  const { isAuthenticated, isLoading, needsOnboarding } = useStore();
  const location = useLocation();

  if (isLoading) {
    return <AuthLoadingSplash />;
  }

  if (needsOnboarding) {
    return <Navigate to="/onboarding" replace />;
  }

  if (isAuthenticated) {
    return <Navigate to={getSafeReturnPath(location.state)} replace />;
  }

  return <>{children}</>;
};

export const OnboardingRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, needsOnboarding } = useStore();

  if (isLoading) {
    return <AuthLoadingSplash />;
  }

  if (isAuthenticated && !needsOnboarding) {
    return <Navigate to="/dashboard" replace />;
  }

  if (!needsOnboarding) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};
