import type { PublicRegistrableRole, RoleCardConfig, UserRole } from '../types/auth';

export const ROLE_DASHBOARD_PATHS: Record<UserRole, string> = {
  admin: '/admin',
  provider: '/provider',
  beneficiary: '/beneficiary',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  provider: 'Provider',
  beneficiary: 'Beneficiary',
};

export const ROLE_CARDS: readonly RoleCardConfig[] = [
  {
    role: 'admin',
    label: 'ADMINISTRATOR',
    description:
      'Manage relief operations, beneficiaries, providers, inventory, allocations and deliveries.',
    allowsPublicRegistration: false,
  },
  {
    role: 'provider',
    label: 'PROVIDER',
    description: 'Manage personal inventory and contribute relief supplies.',
    allowsPublicRegistration: true,
  },
  {
    role: 'beneficiary',
    label: 'BENEFICIARY',
    description: 'Submit relief requests and track allocated supplies.',
    allowsPublicRegistration: true,
  },
] as const;

export function isUserRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'provider' || value === 'beneficiary';
}

export function isPublicRegistrableRole(value: unknown): value is PublicRegistrableRole {
  return value === 'provider' || value === 'beneficiary';
}

export function getDashboardPathForRole(role: UserRole): string {
  return ROLE_DASHBOARD_PATHS[role];
}

export function getRequiredRoleForPath(pathname: string): UserRole | null {
  const normalized = pathname.trim().toLowerCase();
  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return 'admin';
  }
  if (normalized === '/provider' || normalized.startsWith('/provider/')) {
    return 'provider';
  }
  if (normalized === '/beneficiary' || normalized.startsWith('/beneficiary/')) {
    return 'beneficiary';
  }
  return null;
}

export function canRoleAccessPath(
  verifiedRole: UserRole | null | undefined,
  pathname: string
): boolean {
  const requiredRole = getRequiredRoleForPath(pathname);
  if (requiredRole === null) {
    return true;
  }
  if (!verifiedRole || !isUserRole(verifiedRole)) {
    return false;
  }
  return verifiedRole === requiredRole;
}

export interface RoleRouteResolution {
  allowed: boolean;
  redirectTo: string | null;
  reason: 'allowed' | 'unauthenticated' | 'access_denied';
}

export function resolveRoleRouteAccess(
  verifiedRole: UserRole | null | undefined,
  pathname: string
): RoleRouteResolution {
  const requiredRole = getRequiredRoleForPath(pathname);
  if (requiredRole === null) {
    return { allowed: true, redirectTo: null, reason: 'allowed' };
  }
  if (!verifiedRole || !isUserRole(verifiedRole)) {
    return { allowed: false, redirectTo: '/', reason: 'unauthenticated' };
  }
  if (verifiedRole !== requiredRole) {
    return { allowed: false, redirectTo: '/access-denied', reason: 'access_denied' };
  }
  return { allowed: true, redirectTo: null, reason: 'allowed' };
}
