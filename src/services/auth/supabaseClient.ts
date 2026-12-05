import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { validateClientEnv } from '../../utils/env';

let cachedClient: SupabaseClient | null = null;

/**
 * Returns the browser Supabase client initialized strictly with the public
 * publishable key (VITE_SUPABASE_PUBLISHABLE_KEY). Never uses a service role key.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) {
    return cachedClient;
  }

  const envResult = validateClientEnv();
  if (!envResult.isConfigured || !envResult.config) {
    return null;
  }

  cachedClient = createClient(envResult.config.url, envResult.config.publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return cachedClient;
}
