export interface SupabaseClientConfig {
  url: string;
  publishableKey: string;
}

export interface EnvValidationResult {
  isConfigured: boolean;
  missingVars: readonly string[];
  invalidReason: string | null;
  config: SupabaseClientConfig | null;
}

export function validateClientEnv(
  env: Record<string, string | undefined> = import.meta.env
): EnvValidationResult {
  const rawUrl = (env.VITE_SUPABASE_URL ?? '').trim();
  const rawKey = (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

  const missingVars: string[] = [];
  if (!rawUrl) {
    missingVars.push('VITE_SUPABASE_URL');
  }
  if (!rawKey) {
    missingVars.push('VITE_SUPABASE_PUBLISHABLE_KEY');
  }

  if (missingVars.length > 0) {
    return {
      isConfigured: false,
      missingVars,
      invalidReason: null,
      config: null,
    };
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        isConfigured: false,
        missingVars: [],
        invalidReason: 'VITE_SUPABASE_URL must be a valid http(s) URL.',
        config: null,
      };
    }
  } catch {
    return {
      isConfigured: false,
      missingVars: [],
      invalidReason: 'VITE_SUPABASE_URL is not a valid URL.',
      config: null,
    };
  }

  return {
    isConfigured: true,
    missingVars: [],
    invalidReason: null,
    config: {
      url: rawUrl,
      publishableKey: rawKey,
    },
  };
}
