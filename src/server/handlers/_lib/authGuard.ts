import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest } from './http.ts';
import { extractBearerToken, getSupabaseAdminClient } from './supabaseAdmin.ts';

export type ServerUserRole = 'admin' | 'provider' | 'beneficiary';

export interface AuthenticatedServerProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: ServerUserRole;
  account_status: 'active' | 'suspended' | 'pending';
}

export type AuthGuardResult =
  | {
      ok: true;
      client: SupabaseClient;
      profile: AuthenticatedServerProfile;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      error: string;
    };

export function readQueryString(
  query: Record<string, string | string[] | undefined> | undefined,
  key: string
): string | null {
  const val = query?.[key];
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(val) && typeof val[0] === 'string') {
    const trimmed = val[0].trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

export async function authenticateApiRequest(
  req: ApiRequest,
  allowedRoles: readonly ServerUserRole[],
  clientOverride?: SupabaseClient
): Promise<AuthGuardResult> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  let client = clientOverride ?? null;
  if (!client) {
    const adminResult = getSupabaseAdminClient();
    if (!adminResult.client) {
      return {
        ok: false,
        status: 503,
        error: adminResult.error ?? 'Server Supabase configuration is incomplete.',
      };
    }
    client = adminResult.client;
  }

  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) {
    return { ok: false, status: 401, error: 'Session is invalid or has expired.' };
  }

  const { data: profile, error: profileError } = await client
    .from('profiles')
    .select('id, full_name, email, phone, role, account_status')
    .eq('id', userData.user.id)
    .maybeSingle<AuthenticatedServerProfile>();

  if (profileError || !profile) {
    return { ok: false, status: 403, error: 'Verified account profile not found.' };
  }

  if (profile.account_status !== 'active') {
    return { ok: false, status: 403, error: 'Your account is not active.' };
  }

  if (!allowedRoles.includes(profile.role)) {
    return {
      ok: false,
      status: 403,
      error: 'You do not have permission to access this resource.',
    };
  }

  return { ok: true, client, profile };
}
