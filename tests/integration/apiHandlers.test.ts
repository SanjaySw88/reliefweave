import { describe, expect, it } from 'vitest';
import type { ApiRequest, ApiResponse } from '../../api/_lib/http';
import healthHandler from '../../api/health';
import registerHandler from '../../api/auth/register';
import meHandler from '../../api/auth/me';
import verifyRoleHandler from '../../api/auth/verify-role';
import completeOAuthProfileHandler from '../../api/auth/complete-oauth-profile';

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
