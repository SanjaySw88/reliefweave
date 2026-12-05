import { describe, expect, it, vi } from 'vitest';
import { validateClientEnv } from '../../src/utils/env';
import {
  checkBackendConnection,
  isStaticOnlyHost,
  shouldUseHashRouter,
} from '../../src/utils/hosting';

describe('hosting & deployment helpers', () => {
  it('detects static-only hosts like GitHub Pages and file:// URLs', () => {
    expect(isStaticOnlyHost({ hostname: 'alice.github.io', protocol: 'https:' })).toBe(true);
    expect(isStaticOnlyHost({ hostname: 'org.gitlab.io', protocol: 'https:' })).toBe(true);
    expect(isStaticOnlyHost({ hostname: '', protocol: 'file:' })).toBe(true);

    expect(isStaticOnlyHost({ hostname: 'localhost', protocol: 'http:' })).toBe(false);
    expect(isStaticOnlyHost({ hostname: 'reliefweave.vercel.app', protocol: 'https:' })).toBe(
      false
    );
    expect(isStaticOnlyHost({ hostname: 'reliefweave.org', protocol: 'https:' })).toBe(false);
  });

  it('uses HashRouter only on static-only subpath hosts', () => {
    expect(shouldUseHashRouter({ hostname: 'user.github.io', protocol: 'https:' })).toBe(true);
    expect(shouldUseHashRouter({ hostname: 'reliefweave.vercel.app', protocol: 'https:' })).toBe(
      false
    );
  });

  it('reports disconnected immediately on GitHub Pages without hiding the error', async () => {
    const fetchMock = vi.fn();
    const status = await checkBackendConnection(fetchMock as unknown as typeof fetch, {
      hostname: 'user.github.io',
      protocol: 'https:',
    });

    expect(status.connected).toBe(false);
    expect(status.isStaticOnlyHost).toBe(true);
    expect(status.reason).toContain('user.github.io');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports connected when /api/health returns 200 JSON with ok: true', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, service: 'reliefweave-api' }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      })
    );

    const status = await checkBackendConnection(fetchMock as unknown as typeof fetch, {
      hostname: 'reliefweave.vercel.app',
      protocol: 'https:',
    });

    expect(status.connected).toBe(true);
    expect(status.isStaticOnlyHost).toBe(false);
    expect(status.reason).toBeNull();
  });

  it('flags static host when /api/health returns 404 or non-JSON HTML fallback', async () => {
    const htmlFallbackFetch = vi.fn().mockResolvedValue(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    const htmlStatus = await checkBackendConnection(
      htmlFallbackFetch as unknown as typeof fetch,
      { hostname: 'custom-domain.example', protocol: 'https:' }
    );
    expect(htmlStatus.connected).toBe(false);
    expect(htmlStatus.isStaticOnlyHost).toBe(true);
    expect(htmlStatus.reason).toContain('non-JSON');

    const notFoundFetch = vi.fn().mockResolvedValue(
      new Response('Not Found', {
        status: 404,
        headers: { 'content-type': 'text/plain' },
      })
    );
    const notFoundStatus = await checkBackendConnection(
      notFoundFetch as unknown as typeof fetch,
      { hostname: 'custom-domain.example', protocol: 'https:' }
    );
    expect(notFoundStatus.connected).toBe(false);
    expect(notFoundStatus.isStaticOnlyHost).toBe(true);
    expect(notFoundStatus.reason).toContain('404');
  });

  it('surfaces a clear reason when /api/health fails with a network error', async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    const status = await checkBackendConnection(failingFetch as unknown as typeof fetch, {
      hostname: 'localhost',
      protocol: 'http:',
    });

    expect(status.connected).toBe(false);
    expect(status.reason).toContain('Failed to fetch');
  });

  it('validates missing VITE_SUPABASE env vars safely without throwing', () => {
    const result = validateClientEnv({});
    expect(result.isConfigured).toBe(false);
    expect(result.missingVars).toEqual(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']);
  });
});
