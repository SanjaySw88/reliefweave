import { toErrorMessage } from './errorMessage';

export interface LocationLike {
  hostname: string;
  protocol: string;
  pathname?: string;
}

export interface BackendConnectionStatus {
  connected: boolean;
  isStaticOnlyHost: boolean;
  reason: string | null;
}

const STATIC_HOST_SUFFIXES = ['.github.io', '.gitlab.io', '.bitbucket.io'] as const;

function getBrowserLocation(): LocationLike | null {
  if (typeof window === 'undefined' || !window.location) {
    return null;
  }
  return {
    hostname: window.location.hostname ?? '',
    protocol: window.location.protocol ?? '',
    pathname: window.location.pathname ?? '/',
  };
}

/**
 * Returns true when the app is served from a known static-only host
 * (such as GitHub Pages, GitLab Pages, Bitbucket Pages, or a local file URL)
 * that cannot run server-side /api functions or SPA rewrite rules.
 */
export function isStaticOnlyHost(loc: LocationLike | null = getBrowserLocation()): boolean {
  if (!loc) {
    return false;
  }

  if (loc.protocol === 'file:') {
    return true;
  }

  const host = loc.hostname.trim().toLowerCase();
  if (!host) {
    return false;
  }

  return STATIC_HOST_SUFFIXES.some(
    (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
  );
}

/**
 * Determines whether HashRouter should be used so routes stay valid under
 * subpath static deployments like https://user.github.io/repo-name/.
 */
export function shouldUseHashRouter(loc: LocationLike | null = getBrowserLocation()): boolean {
  return isStaticOnlyHost(loc);
}

/**
 * Probes /api/health to detect whether the server backend is connected.
 * Never swallows errors: reports a plain reason when the backend is missing
 * or when a static host returns HTML / 404 instead of JSON.
 */
export async function checkBackendConnection(
  fetchImpl: typeof fetch | undefined = typeof fetch === 'function' ? fetch : undefined,
  loc: LocationLike | null = getBrowserLocation()
): Promise<BackendConnectionStatus> {
  if (isStaticOnlyHost(loc)) {
    const hostLabel = loc?.hostname || 'this static host';
    return {
      connected: false,
      isStaticOnlyHost: true,
      reason: `This site is running on ${hostLabel}, which only serves static files and cannot execute /api server functions.`,
    };
  }

  if (!fetchImpl) {
    return {
      connected: false,
      isStaticOnlyHost: false,
      reason: 'Browser fetch API is unavailable; unable to contact /api/health.',
    };
  }

  try {
    const response = await fetchImpl('/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();

    if (!response.ok) {
      const likelyStatic = response.status === 404 || response.status === 405;
      return {
        connected: false,
        isStaticOnlyHost: likelyStatic,
        reason: likelyStatic
          ? `The /api/health endpoint returned HTTP ${response.status}. This host appears to be serving static files without the RELIEFWEAVE /api backend.`
          : `The /api/health endpoint returned HTTP ${response.status}.`,
      };
    }

    if (!contentType.includes('application/json')) {
      return {
        connected: false,
        isStaticOnlyHost: true,
        reason:
          'The /api/health check returned non-JSON content (typical of a static-only host fallback) instead of the RELIEFWEAVE backend.',
      };
    }

    const payload = (await response.json()) as { ok?: boolean } | null;
    if (!payload || payload.ok !== true) {
      return {
        connected: false,
        isStaticOnlyHost: false,
        reason: 'The /api/health endpoint returned an unexpected response.',
      };
    }

    return {
      connected: true,
      isStaticOnlyHost: false,
      reason: null,
    };
  } catch (err) {
    const extracted = toErrorMessage(err, 'Network error');
    const detail = extracted && extracted !== 'Network error' ? ` (${extracted})` : '';
    return {
      connected: false,
      isStaticOnlyHost: false,
      reason: `Unable to reach the /api backend service${detail}.`,
    };
  }
}
