import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../../src/server/handlers/_lib/http';
import * as supabaseAdminModule from '../../src/server/handlers/_lib/supabaseAdmin';
import catchAllHandler from '../../api/[...route]';
import indexHandler from '../../api/index';
import { API_ROUTE_HANDLERS, extractApiRoutePath } from '../../src/server/router';

interface MockResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
}

function createMockResponse(): { res: ApiResponse; state: MockResponseState } {
  const state: MockResponseState = {
    statusCode: 200,
    headers: {},
    body: null,
  };

  const res: ApiResponse = {
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
  };

  return { res, state };
}

interface AppApiEndpoint {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  route: string;
  expectedUnauthStatus: number;
}

/**
 * Every API route and HTTP method called by the frontend (src/services/* and src/utils/hosting.ts),
 * plus the server-side /api/auth/verify-role endpoint.
 */
const APP_API_ENDPOINTS: readonly AppApiEndpoint[] = [
  { method: 'GET', route: 'health', expectedUnauthStatus: 200 },
  { method: 'POST', route: 'auth/register', expectedUnauthStatus: 400 },
  { method: 'GET', route: 'auth/me', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'auth/verify-role', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'auth/complete-oauth-profile', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'resources', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'notifications', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'notifications', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'beneficiary/requests', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'beneficiary/requests', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'beneficiary/deliveries', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'beneficiary/profile', expectedUnauthStatus: 401 },
  { method: 'PUT', route: 'beneficiary/profile', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'provider/inventory', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'provider/inventory', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'provider/contributions', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'provider/contributions', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'provider/deliveries', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'provider/deliveries', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/requests', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'admin/request-review', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/allocations', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'admin/allocations', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/orders', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'admin/orders', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/deliveries', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/analytics', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/beneficiaries', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'admin/beneficiaries/update', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/providers', expectedUnauthStatus: 401 },
  { method: 'POST', route: 'admin/providers/update', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/inventory', expectedUnauthStatus: 401 },
  { method: 'GET', route: 'admin/operations', expectedUnauthStatus: 401 },
];

function createRoleStubSupabaseClient(role: 'admin' | 'provider' | 'beneficiary'): SupabaseClient {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: `user-${role}` } },
        error: null,
      }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: `user-${role}`,
              full_name: `Test ${role}`,
              email: `${role}@example.org`,
              phone: '+15551234567',
              role,
              account_status: 'active',
            },
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

describe('API route coverage and Vercel catch-all path resolution', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('covers every registered route in API_ROUTE_HANDLERS', () => {
    const testedRoutes = new Set(APP_API_ENDPOINTS.map((entry) => entry.route));
    const registeredRoutes = Object.keys(API_ROUTE_HANDLERS);
    for (const registered of registeredRoutes) {
      expect(testedRoutes.has(registered)).toBe(true);
    }
  });

  it('routes every app endpoint without returning 404 across direct, trailing-slash, Vercel rewrite, and segment-array forms', async () => {
    for (const { method, route, expectedUnauthStatus } of APP_API_ENDPOINTS) {
      const variants: Array<{ label: string; invoke: (req: ApiRequest, res: ApiResponse) => Promise<void>; req: ApiRequest }> = [
        {
          label: `direct /api/${route}`,
          invoke: catchAllHandler,
          req: { method, url: `/api/${route}`, headers: {}, body: {} },
        },
        {
          label: `trailing slash /api/${route}/`,
          invoke: catchAllHandler,
          req: { method, url: `/api/${route}/`, headers: {}, body: {} },
        },
        {
          label: `Vercel rewrite /api/index?route=${route}`,
          invoke: indexHandler,
          req: {
            method,
            url: `/api/index?route=${route}`,
            query: { route },
            headers: {},
            body: {},
          },
        },
        {
          label: `Vercel rewrite raw URL without req.query /api/index?route=${encodeURIComponent(route)}`,
          invoke: indexHandler,
          req: {
            method,
            url: `/api/index?route=${encodeURIComponent(route)}&extra=1`,
            headers: {},
            body: {},
          },
        },
        {
          label: `catch-all segments query.route=[${route.split('/').join(', ')}]`,
          invoke: catchAllHandler,
          req: {
            method,
            url: '/api/[...route]',
            query: { route: route.split('/') },
            headers: {},
            body: {},
          },
        },
      ];

      for (const variant of variants) {
        const { res, state } = createMockResponse();
        await variant.invoke(variant.req, res);
        expect(state.statusCode, `${method} ${variant.label} returned ${state.statusCode}`).not.toBe(404);
        expect(state.statusCode, `${method} ${variant.label} returned ${state.statusCode}`).not.toBe(405);
        expect(state.statusCode, `${method} ${variant.label}`).toBe(expectedUnauthStatus);
      }
    }
  });

  it('extracts normalized route paths from full URLs, trailing slashes, and query params', () => {
    expect(
      extractApiRoutePath({
        method: 'GET',
        url: 'https://reliefweave.vercel.app/api/beneficiary/requests/?status=submitted',
        headers: {},
      })
    ).toBe('beneficiary/requests');

    expect(
      extractApiRoutePath({
        method: 'GET',
        url: '/api/index?route=/api/beneficiary/profile/',
        query: { route: '/api/beneficiary/profile/' },
        headers: {},
      })
    ).toBe('beneficiary/profile');

    expect(
      extractApiRoutePath({
        method: 'POST',
        url: '/api/index?route=admin&route=beneficiaries&route=update',
        headers: {},
      })
    ).toBe('admin/beneficiaries/update');

    expect(
      extractApiRoutePath({
        method: 'GET',
        url: '/api/[...route]',
        query: { '...route': ['provider', 'deliveries'] },
        headers: {},
      })
    ).toBe('provider/deliveries');

    expect(
      extractApiRoutePath({
        method: 'GET',
        url: '/beneficiary/deliveries/',
        headers: {},
      })
    ).toBe('beneficiary/deliveries');
  });

  it('returns JSON 404 with a clear error message for unmatched API paths', async () => {
    const unmatchedRequests: ApiRequest[] = [
      { method: 'GET', url: '/api/does-not-exist', headers: {} },
      { method: 'GET', url: '/api/admin/unknown/path/', headers: {} },
      { method: 'GET', url: '/api', headers: {} },
      { method: 'GET', url: '/api/', headers: {} },
      { method: 'GET', url: '/api/index', headers: {} },
      { method: 'GET', url: '/api/index?route=', query: { route: '' }, headers: {} },
      { method: 'GET', url: '/api/[...route]', headers: {} },
    ];

    for (const req of unmatchedRequests) {
      const { res, state } = createMockResponse();
      await indexHandler(req, res);
      expect(state.statusCode, `Expected 404 for ${req.url}`).toBe(404);
      expect(state.body).toEqual({ error: 'API route not found.' });
      expect(state.headers['cache-control']).toBe('no-store');
    }
  });

  it('returns 403 when an authenticated user calls a route for another role', async () => {
    const beneficiaryClient = createRoleStubSupabaseClient('beneficiary');
    vi.spyOn(supabaseAdminModule, 'getSupabaseAdminClient').mockReturnValue({
      client: beneficiaryClient,
      error: null,
    });

    const adminReq: ApiRequest = {
      method: 'GET',
      url: '/api/index?route=admin/beneficiaries',
      query: { route: 'admin/beneficiaries' },
      headers: { authorization: 'Bearer valid-beneficiary-token' },
    };
    const adminRes = createMockResponse();
    await indexHandler(adminReq, adminRes.res);
    expect(adminRes.state.statusCode).toBe(403);
    expect(adminRes.state.body).toEqual({
      error: 'You do not have permission to access this resource.',
    });

    const providerReq: ApiRequest = {
      method: 'GET',
      url: '/api/provider/inventory',
      headers: { authorization: 'Bearer valid-beneficiary-token' },
    };
    const providerRes = createMockResponse();
    await catchAllHandler(providerReq, providerRes.res);
    expect(providerRes.state.statusCode).toBe(403);
    expect(providerRes.state.body).toEqual({
      error: 'You do not have permission to access this resource.',
    });

    const providerClient = createRoleStubSupabaseClient('provider');
    vi.spyOn(supabaseAdminModule, 'getSupabaseAdminClient').mockReturnValue({
      client: providerClient,
      error: null,
    });

    const beneficiaryReq: ApiRequest = {
      method: 'GET',
      url: '/api/index?route=beneficiary/requests',
      query: { route: 'beneficiary/requests' },
      headers: { authorization: 'Bearer valid-provider-token' },
    };
    const beneficiaryRes = createMockResponse();
    await indexHandler(beneficiaryReq, beneficiaryRes.res);
    expect(beneficiaryRes.state.statusCode).toBe(403);
    expect(beneficiaryRes.state.body).toEqual({
      error: 'You do not have permission to access this resource.',
    });
  });

  it('configures vercel.json to rewrite all /api/:path* routes before the SPA fallback and keeps /api <= 12 functions', () => {
    const vercelConfigPath = path.resolve(process.cwd(), 'vercel.json');
    const vercelConfig = JSON.parse(fs.readFileSync(vercelConfigPath, 'utf8')) as {
      rewrites?: Array<{ source: string; destination: string }>;
    };

    expect(Array.isArray(vercelConfig.rewrites)).toBe(true);
    const rewrites = vercelConfig.rewrites ?? [];
    const apiRewriteIndex = rewrites.findIndex(
      (rule) => rule.source === '/api/:path*' && rule.destination === '/api/index?route=:path*'
    );
    const spaRewriteIndex = rewrites.findIndex((rule) => rule.destination === '/index.html');

    expect(apiRewriteIndex).toBeGreaterThanOrEqual(0);
    expect(spaRewriteIndex).toBeGreaterThan(apiRewriteIndex);

    const apiDir = path.resolve(process.cwd(), 'api');
    const apiFiles = fs.readdirSync(apiDir).filter((name) => name.endsWith('.ts'));
    expect(apiFiles.length).toBeLessThanOrEqual(12);
    expect(apiFiles).toContain('index.ts');
    expect(apiFiles).toContain('[...route].ts');
  });
});
