import { describe, expect, it } from 'vitest';
import type { ApiRequest, ApiResponse } from '../../src/server/handlers/_lib/http';
import healthHandler from '../../src/server/handlers/health';
import registerHandler from '../../src/server/handlers/auth/register';
import meHandler from '../../src/server/handlers/auth/me';
import verifyRoleHandler from '../../src/server/handlers/auth/verify-role';
import completeOAuthProfileHandler from '../../src/server/handlers/auth/complete-oauth-profile';
import catchAllHandler from '../../api/[...route]';
import { API_ROUTE_HANDLERS } from '../../src/server/router';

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

describe('Serverless API route handlers (Stages 1 & 2)', () => {
  it('GET /api/health returns HTTP 200 service status without exposing secrets', () => {
    const req: ApiRequest = { method: 'GET', headers: {} };
    const { res, state } = createMockResponse();

    healthHandler(req, res);

    expect(state.statusCode).toBe(200);
    expect(state.body).toMatchObject({
      ok: true,
      service: 'reliefweave-api',
    });
  });

  it('rejects unauthenticated requests to /api/auth/me with 401', async () => {
    const req: ApiRequest = { method: 'GET', headers: {} };
    const { res, state } = createMockResponse();

    await meHandler(req, res);

    expect(state.statusCode).toBe(401);
    expect(state.headers['cache-control']).toBe('no-store');
  });

  it('rejects unsupported methods on /api/auth/me with 405', async () => {
    const req: ApiRequest = { method: 'POST', headers: {} };
    const { res, state } = createMockResponse();

    await meHandler(req, res);

    expect(state.statusCode).toBe(405);
  });

  it('rejects admin role on POST /api/auth/register with 403', async () => {
    const req: ApiRequest = {
      method: 'POST',
      headers: {},
      body: {
        role: 'admin',
        fullName: 'Malicious Admin',
        phone: '+1 555 234 5678',
        email: 'admin-attempt@example.org',
        password: 'SafePassword1',
      },
    };
    const { res, state } = createMockResponse();

    await registerHandler(req, res);

    expect(state.statusCode).toBe(403);
    expect(state.headers['cache-control']).toBe('no-store');
  });

  it('rejects invalid postal code and coordinates on POST /api/auth/register with 400 and fieldErrors', async () => {
    const req: ApiRequest = {
      method: 'POST',
      headers: {},
      body: {
        role: 'provider',
        fullName: 'Amina Al-Mansoor',
        phone: '+1 555 234 5678',
        email: 'amina@example.org',
        password: 'SafePassword1',
        postalCode: '!!!',
        latitude: 120,
        longitude: -200,
      },
    };
    const { res, state } = createMockResponse();

    await registerHandler(req, res);

    expect(state.statusCode).toBe(400);
    const body = state.body as { fieldErrors?: Record<string, string> };
    expect(body.fieldErrors?.postalCode).toBeTruthy();
    expect(body.fieldErrors?.latitude).toBeTruthy();
    expect(body.fieldErrors?.longitude).toBeTruthy();
  });

  it('rejects GET on /api/auth/register with 405', async () => {
    const req: ApiRequest = { method: 'GET', headers: {} };
    const { res, state } = createMockResponse();

    await registerHandler(req, res);

    expect(state.statusCode).toBe(405);
  });

  it('rejects unauthenticated requests to /api/auth/verify-role with 401', async () => {
    const req: ApiRequest = { method: 'GET', headers: {} };
    const { res, state } = createMockResponse();

    await verifyRoleHandler(req, res);

    expect(state.statusCode).toBe(401);
    expect(state.headers['cache-control']).toBe('no-store');
  });

  it('rejects unsupported methods on /api/auth/verify-role with 405', async () => {
    const req: ApiRequest = { method: 'POST', headers: {} };
    const { res, state } = createMockResponse();

    await verifyRoleHandler(req, res);

    expect(state.statusCode).toBe(405);
  });

  it('rejects unauthenticated requests to /api/auth/complete-oauth-profile with 401', async () => {
    const req: ApiRequest = {
      method: 'POST',
      headers: {},
      body: { role: 'provider', fullName: 'Test User', phone: '+15550001111' },
    };
    const { res, state } = createMockResponse();

    await completeOAuthProfileHandler(req, res);

    expect(state.statusCode).toBe(401);
  });

  it('rejects admin role on /api/auth/complete-oauth-profile with 403', async () => {
    const req: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer dummy-token-for-validation-check' },
      body: { role: 'admin', fullName: 'Test Admin', phone: '+15550001111' },
    };
    const { res, state } = createMockResponse();

    await completeOAuthProfileHandler(req, res);

    expect(state.statusCode).toBe(403);
  });
});

describe('Consolidated catch-all api/[...route].ts router', () => {
  it('registers all 25 API endpoint routes', () => {
    expect(Object.keys(API_ROUTE_HANDLERS)).toHaveLength(25);
  });

  it('routes GET /api/health to the health handler', async () => {
    const req: ApiRequest = {
      method: 'GET',
      url: '/api/health',
      headers: {},
    };
    const { res, state } = createMockResponse();

    await catchAllHandler(req, res);

    expect(state.statusCode).toBe(200);
    expect(state.body).toMatchObject({ ok: true, service: 'reliefweave-api' });
  });

  it('preserves 401 bearer-token guard on nested routes via URL and via query.route', async () => {
    const reqByUrl: ApiRequest = {
      method: 'POST',
      url: '/api/admin/beneficiaries/update?from=test',
      headers: {},
      body: { beneficiaryId: '00000000-0000-4000-8000-000000000001', verificationStatus: 'verified' },
    };
    const resByUrl = createMockResponse();
    await catchAllHandler(reqByUrl, resByUrl.res);
    expect(resByUrl.state.statusCode).toBe(401);

    const reqByQuery: ApiRequest = {
      method: 'POST',
      url: '/api/[...route]',
      query: { route: ['admin', 'beneficiaries', 'update'] },
      headers: {},
      body: { beneficiaryId: '00000000-0000-4000-8000-000000000001', verificationStatus: 'verified' },
    };
    const resByQuery = createMockResponse();
    await catchAllHandler(reqByQuery, resByQuery.res);
    expect(resByQuery.state.statusCode).toBe(401);
  });

  it('preserves 403 admin-role rejection on POST /api/auth/register through catch-all', async () => {
    const req: ApiRequest = {
      method: 'POST',
      url: '/api/auth/register',
      headers: {},
      body: {
        role: 'admin',
        fullName: 'Unauthorized Admin',
        email: 'admin-attempt@example.org',
        password: 'StrongPassword123!',
        phone: '+15551234567',
      },
    };
    const { res, state } = createMockResponse();

    await catchAllHandler(req, res);

    expect(state.statusCode).toBe(403);
  });

  it('returns 404 for unknown API paths', async () => {
    const req: ApiRequest = {
      method: 'GET',
      url: '/api/does-not-exist',
      headers: {},
    };
    const { res, state } = createMockResponse();

    await catchAllHandler(req, res);

    expect(state.statusCode).toBe(404);
    expect(state.body).toEqual({ error: 'API route not found.' });
  });
});
