import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface ServerSupabaseResult {
  client: SupabaseClient | null;
  error: string | null;
}

/**
 * Creates a server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * This module must NEVER be imported by frontend code in src/.
 */
export function getSupabaseAdminClient(): ServerSupabaseResult {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!url || !serviceRoleKey) {
    return {
      client: null,
      error: 'Server Supabase configuration is incomplete (SUPABASE_SERVICE_ROLE_KEY or SUPABASE_URL missing).',
    };
  }

  const client = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return { client, error: null };
}

export function extractBearerToken(authorizationHeader: string | string[] | undefined): string | null {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match || !match[1]) {
    return null;
  }
  return match[1].trim();
}
