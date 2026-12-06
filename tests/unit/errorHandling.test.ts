import { afterEach, describe, expect, it, vi } from 'vitest';
import { RootErrorBoundary } from '../../src/components/common/RootErrorBoundary';
import { ApiClientError, apiRequest, safeApiRequest } from '../../src/services/apiClient';
import { sanitizeFieldErrors, toErrorMessage } from '../../src/utils/errorMessage';

describe('toErrorMessage', () => {
  const FALLBACK = 'Fallback message.';

  it('returns err.message when given an Error instance', () => {
    expect(toErrorMessage(new Error('Database timeout'), FALLBACK)).toBe('Database timeout');
  });

  it('returns plain string errors trimmed and falls back on blank strings', () => {
    expect(toErrorMessage('  Invalid token  ', FALLBACK)).toBe('Invalid token');
    expect(toErrorMessage('   ', FALLBACK)).toBe(FALLBACK);
  });

  it('extracts message from raw { code, message } objects', () => {
    expect(
      toErrorMessage({ code: 'FUNCTION_INVOCATION_FAILED', message: 'Function crashed' }, FALLBACK)
    ).toBe('Function crashed');
  });

  it('extracts nested message from { error: { code, message } } API payloads', () => {
    expect(
      toErrorMessage(
        { error: { code: 'NOT_FOUND', message: 'Endpoint not found' } },
        FALLBACK
      )
    ).toBe('Endpoint not found');
  });

  it('falls back to code when message is missing', () => {
    expect(toErrorMessage({ code: 'ERR_GATEWAY_502' }, FALLBACK)).toBe('ERR_GATEWAY_502');
    expect(toErrorMessage({ error: { code: 'ERR_UPSTREAM' } }, FALLBACK)).toBe('ERR_UPSTREAM');
  });

  it('returns fallback for null, undefined, empty objects, HTML pages, and circular objects', () => {
    expect(toErrorMessage(null, FALLBACK)).toBe(FALLBACK);
    expect(toErrorMessage(undefined, FALLBACK)).toBe(FALLBACK);
    expect(toErrorMessage({}, FALLBACK)).toBe(FALLBACK);
    expect(toErrorMessage('<!DOCTYPE html><html><body>502</body></html>', FALLBACK)).toBe(
      FALLBACK
    );

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(toErrorMessage(circular, FALLBACK)).toBe(FALLBACK);
  });

  it('sanitizes fieldErrors so every value is a plain string', () => {
    const cleaned = sanitizeFieldErrors({
      phone: 'Invalid phone number',
      address: { code: 'TOO_SHORT', message: 'Address is too short' },
      empty: null,
    });
    expect(cleaned).toEqual({
      phone: 'Invalid phone number',
      address: 'Address is too short',
    });
  });
});

describe('apiClient (apiRequest and safeApiRequest)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('throws a real ApiClientError with a plain string message when API returns { error: { code, message } }', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'FUNCTION_INVOCATION_FAILED',
            message: 'A server error has occurred',
          },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      )
    ) as typeof fetch;

    let caught: unknown = null;
    try {
      await apiRequest('/api/beneficiary/profile', { accessToken: 'tok' });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).toBeInstanceOf(ApiClientError);
    expect(typeof (caught as ApiClientError).message).toBe('string');
    expect((caught as ApiClientError).message).toBe('A server error has occurred');
    expect((caught as ApiClientError).code).toBe('FUNCTION_INVOCATION_FAILED');
    expect((caught as ApiClientError).status).toBe(500);
  });

  it('safeApiRequest returns a plain string error and sanitized fieldErrors for object error payloads', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'VALIDATION_ERROR', message: 'Profile update failed' },
          fieldErrors: {
            fullName: { code: 'REQUIRED', message: 'Full name is required' },
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )
    ) as typeof fetch;

    const result = await safeApiRequest('/api/beneficiary/profile', {
      method: 'PUT',
      accessToken: 'tok',
      body: { fullName: '' },
    });

    expect(result.data).toBeNull();
    expect(typeof result.error).toBe('string');
    expect(result.error).toBe('Profile update failed');
    expect(result.code).toBe('VALIDATION_ERROR');
    expect(result.fieldErrors).toEqual({ fullName: 'Full name is required' });
    expect(result.status).toBe(400);
  });

  it('uses a readable fallback string when a gateway returns an HTML error page', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      })
    ) as typeof fetch;

    const result = await safeApiRequest('/api/beneficiary/requests', {
      accessToken: 'tok',
      fallbackError: 'Unable to load requests.',
    });

    expect(result.data).toBeNull();
    expect(result.error).toBe('Unable to load requests.');
    expect(result.status).toBe(502);
  });

  it('handles network rejection cleanly with a plain string message', async () => {
    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch')) as typeof fetch;

    const result = await safeApiRequest('/api/admin/beneficiaries', { accessToken: 'tok' });

    expect(result.data).toBeNull();
    expect(typeof result.error).toBe('string');
    expect(result.error).toContain('Unable to reach the server');
    expect(result.status).toBe(0);
  });
});

describe('RootErrorBoundary', () => {
  it('converts thrown raw { code, message } objects into a plain string errorMessage', () => {
    const derived = RootErrorBoundary.getDerivedStateFromError({
      code: 'REACT_31',
      message: 'Unexpected object thrown during render',
    });

    expect(derived.hasError).toBe(true);
    expect(typeof derived.errorMessage).toBe('string');
    expect(derived.errorMessage).toBe('Unexpected object thrown during render');
  });

  it('falls back to a readable string for unknown thrown values', () => {
    const derived = RootErrorBoundary.getDerivedStateFromError({});
    expect(derived.hasError).toBe(true);
    expect(derived.errorMessage).toBe('An unexpected application error occurred.');
  });
});
