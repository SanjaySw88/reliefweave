import { describe, expect, it } from 'vitest';
import { validateClientEnv } from '../../src/utils/env';

describe('Client Supabase environment validation', () => {
  it('flags missing Supabase browser variables', () => {
    const result = validateClientEnv({});
    expect(result.isConfigured).toBe(false);
    expect(result.missingVars).toEqual([
      'VITE_SUPABASE_URL',
      'VITE_SUPABASE_PUBLISHABLE_KEY',
    ]);
    expect(result.config).toBeNull();
  });

  it('rejects malformed URLs cleanly', () => {
    const result = validateClientEnv({
      VITE_SUPABASE_URL: 'not-a-url',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    });
    expect(result.isConfigured).toBe(false);
    expect(result.invalidReason).toContain('valid URL');
  });

  it('accepts valid public Supabase configuration', () => {
    const result = validateClientEnv({
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    });
    expect(result.isConfigured).toBe(true);
    expect(result.config).toEqual({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_example',
    });
  });
});
