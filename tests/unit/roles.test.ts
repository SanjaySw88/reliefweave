import { describe, expect, it } from 'vitest';
import {
  canRoleAccessPath,
  getDashboardPathForRole,
  getRequiredRoleForPath,
  isPublicRegistrableRole,
  isUserRole,
  resolveRoleRouteAccess,
  ROLE_CARDS,
} from '../../src/utils/roles';

describe('Role validation and routing logic', () => {
  it('validates known user roles strictly', () => {
    expect(isUserRole('admin')).toBe(true);
    expect(isUserRole('provider')).toBe(true);
    expect(isUserRole('beneficiary')).toBe(true);
    expect(isUserRole('superadmin')).toBe(false);
    expect(isUserRole('')).toBe(false);
    expect(isUserRole(null)).toBe(false);
    expect(isUserRole(undefined)).toBe(false);
  });

  it('never permits admin in public registration', () => {
    expect(isPublicRegistrableRole('provider')).toBe(true);
    expect(isPublicRegistrableRole('beneficiary')).toBe(true);
    expect(isPublicRegistrableRole('admin')).toBe(false);

    const adminCard = ROLE_CARDS.find((card) => card.role === 'admin');
    expect(adminCard?.allowsPublicRegistration).toBe(false);
  });

  it('maps each verified role to its authoritative dashboard path', () => {
    expect(getDashboardPathForRole('admin')).toBe('/admin');
    expect(getDashboardPathForRole('provider')).toBe('/provider');
    expect(getDashboardPathForRole('beneficiary')).toBe('/beneficiary');
  });

  it('identifies the required role for protected paths and subpaths', () => {
    expect(getRequiredRoleForPath('/admin')).toBe('admin');
    expect(getRequiredRoleForPath('/admin/allocations')).toBe('admin');
    expect(getRequiredRoleForPath('/provider')).toBe('provider');
    expect(getRequiredRoleForPath('/provider/inventory')).toBe('provider');
    expect(getRequiredRoleForPath('/beneficiary')).toBe('beneficiary');
    expect(getRequiredRoleForPath('/beneficiary/requests')).toBe('beneficiary');
    expect(getRequiredRoleForPath('/')).toBeNull();
    expect(getRequiredRoleForPath('/forgot-password')).toBeNull();
  });

  it('allows access only when the verified database role matches the route group', () => {
    expect(canRoleAccessPath('admin', '/admin')).toBe(true);
    expect(canRoleAccessPath('admin', '/admin/deliveries')).toBe(true);
    expect(canRoleAccessPath('admin', '/provider')).toBe(false);
    expect(canRoleAccessPath('admin', '/beneficiary')).toBe(false);

    expect(canRoleAccessPath('provider', '/provider')).toBe(true);
    expect(canRoleAccessPath('provider', '/admin')).toBe(false);
    expect(canRoleAccessPath('provider', '/beneficiary')).toBe(false);

    expect(canRoleAccessPath('beneficiary', '/beneficiary')).toBe(true);
    expect(canRoleAccessPath('beneficiary', '/admin')).toBe(false);
    expect(canRoleAccessPath('beneficiary', '/provider')).toBe(false);
  });

  it('returns access_denied when an authenticated user visits another role URL', () => {
    expect(resolveRoleRouteAccess('beneficiary', '/admin')).toEqual({
      allowed: false,
      redirectTo: '/access-denied',
      reason: 'access_denied',
    });

    expect(resolveRoleRouteAccess('provider', '/admin/inventory')).toEqual({
      allowed: false,
      redirectTo: '/access-denied',
      reason: 'access_denied',
    });

    expect(resolveRoleRouteAccess('admin', '/provider/contributions')).toEqual({
      allowed: false,
      redirectTo: '/access-denied',
      reason: 'access_denied',
    });
  });

  it('redirects unauthenticated users away from protected routes to sign-in', () => {
    expect(resolveRoleRouteAccess(null, '/admin')).toEqual({
      allowed: false,
      redirectTo: '/',
      reason: 'unauthenticated',
    });

    expect(resolveRoleRouteAccess(undefined, '/beneficiary/requests')).toEqual({
      allowed: false,
      redirectTo: '/',
      reason: 'unauthenticated',
    });
  });

  it('allows public routes regardless of authentication state', () => {
    expect(resolveRoleRouteAccess(null, '/')).toEqual({
      allowed: true,
      redirectTo: null,
      reason: 'allowed',
    });
    expect(resolveRoleRouteAccess('provider', '/forgot-password')).toEqual({
      allowed: true,
      redirectTo: null,
      reason: 'allowed',
    });
  });
});
