import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { LoadingScreen } from '../common/LoadingScreen';
import { useAuth } from '../../hooks/useAuth';
import { AccessDeniedPage } from '../../pages/auth/AccessDeniedPage';
import { SuspendedAccountPage } from '../../pages/auth/SuspendedAccountPage';
import type { UserRole } from '../../types/auth';
import { resolveRoleRouteAccess } from '../../utils/roles';

interface ProtectedRoleRouteProps {
  requiredRole: UserRole;
  children: ReactNode;
}

export function ProtectedRoleRoute({ requiredRole, children }: ProtectedRoleRouteProps) {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') {
    return <LoadingScreen message="Verifying your account access…" />;
  }

  if (state.status === 'needs_profile') {
    return <Navigate to="/auth/complete-profile" replace />;
  }

  if (state.status === 'suspended') {
    return <SuspendedAccountPage />;
  }

  if (state.status !== 'authenticated' || !state.profile) {
    return <Navigate to="/" replace />;
  }

  const access = resolveRoleRouteAccess(state.profile.role, location.pathname);
  if (!access.allowed || state.profile.role !== requiredRole) {
    return <AccessDeniedPage attemptedPath={location.pathname} />;
  }

  return <>{children}</>;
}
