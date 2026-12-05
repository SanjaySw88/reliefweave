import { Database, KeyRound, RefreshCw, Terminal } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import type { EnvValidationResult } from '../../utils/env';
import { isStaticOnlyHost } from '../../utils/hosting';
import { AuthLayout } from './AuthLayout';

interface SupabaseSetupPageProps {
  validation: EnvValidationResult;
}

export function SupabaseSetupPage({ validation }: SupabaseSetupPageProps) {
  const staticHost = isStaticOnlyHost();

  const handleReload = () => {
    window.location.reload();
  };

  return (
    <AuthLayout maxWidth="lg">
      <div className="space-y-8">
        <div className="space-y-3">
          <p className="text-sm font-medium text-rw-highlight">Environment Setup Required</p>
          <h1 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-rw-text">
            Connect RELIEFWEAVE to Supabase
          </h1>
          <p className="text-base text-rw-text-secondary max-w-2xl leading-relaxed">
            Authentication and role verification require a live Supabase project. Configure the
            required environment variables below, then reload this page to open the sign-in portal.
          </p>
        </div>

        {staticHost && (
          <AlertBanner variant="warning" title="Static-only host detected — backend is not connected">
            This deployment appears to be running on a static-only host (such as GitHub Pages).
            The RELIEFWEAVE <code className="font-mono font-semibold">/api</code> server endpoints
            require a server host such as Vercel or Node.js to operate.
          </AlertBanner>
        )}

        <AlertBanner variant="warning" title="Missing or invalid client configuration">
          {validation.missingVars.length > 0 ? (
            <span>
              The following required browser variables are not configured:{' '}
              <code className="font-mono font-semibold">
                {validation.missingVars.join(', ')}
              </code>
              .
            </span>
          ) : (
            <span>{validation.invalidReason}</span>
          )}
        </AlertBanner>

        <div className="rounded-xl border border-rw-border bg-rw-surface p-6 sm:p-8 space-y-6">
          <h2 className="font-heading text-lg font-semibold text-rw-text">
            Configuration Checklist
          </h2>

          <ol className="space-y-5 text-sm text-rw-text-secondary">
            <li className="flex items-start gap-3.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rw-surface-secondary text-xs font-semibold text-rw-text">
                1
              </span>
              <div className="space-y-1 min-w-0">
                <p className="font-medium text-rw-text flex items-center gap-2">
                  <Database className="h-4 w-4 text-rw-accent shrink-0" aria-hidden="true" />
                  <span>Create a Supabase project and run the Stage 1 migration</span>
                </p>
                <p className="leading-relaxed">
                  In Supabase Dashboard, open the SQL Editor and execute{' '}
                  <code className="font-mono text-xs text-rw-text bg-rw-surface-secondary px-1.5 py-0.5 rounded">
                    database/migrations/001_profiles.sql
                  </code>{' '}
                  to create the <code className="font-mono text-xs text-rw-text">profiles</code>{' '}
                  table, signup trigger, role index, and Row Level Security policies.
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rw-surface-secondary text-xs font-semibold text-rw-text">
                2
              </span>
              <div className="space-y-2 min-w-0 flex-1">
                <p className="font-medium text-rw-text flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-rw-accent shrink-0" aria-hidden="true" />
                  <span>Add environment variables to .env (or Vercel Project Settings)</span>
                </p>
                <p className="leading-relaxed">
                  Copy <code className="font-mono text-xs text-rw-text">.env.example</code> to{' '}
                  <code className="font-mono text-xs text-rw-text">.env</code> and populate your
                  Supabase project values. Keep{' '}
                  <code className="font-mono text-xs text-rw-text">SUPABASE_SERVICE_ROLE_KEY</code>{' '}
                  strictly on the server.
                </p>
                <pre className="overflow-x-auto rounded-lg border border-rw-border bg-rw-bg p-4 font-mono text-xs text-rw-text leading-relaxed">
{`VITE_SUPABASE_URL="https://your-project-ref.supabase.co"
VITE_SUPABASE_PUBLISHABLE_KEY="your-supabase-publishable-key"
SUPABASE_SERVICE_ROLE_KEY="your-server-only-service-role-key"`}
                </pre>
              </div>
            </li>

            <li className="flex items-start gap-3.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rw-surface-secondary text-xs font-semibold text-rw-text">
                3
              </span>
              <div className="space-y-1 min-w-0">
                <p className="font-medium text-rw-text flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-rw-accent shrink-0" aria-hidden="true" />
                  <span>Restart the development server and verify</span>
                </p>
                <p className="leading-relaxed">
                  Restart the server so Vite picks up the new{' '}
                  <code className="font-mono text-xs text-rw-text">VITE_*</code> variables. Full
                  instructions for Google OAuth, first administrator provisioning, and Vercel
                  deployment are documented in{' '}
                  <code className="font-mono text-xs text-rw-text">README.md</code>.
                </p>
              </div>
            </li>
          </ol>

          <div className="pt-2 border-t border-rw-border flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-rw-text-secondary">
              No mock data or demo login mode is enabled.
            </p>
            <button
              type="button"
              onClick={handleReload}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Check configuration</span>
            </button>
          </div>
        </div>
      </div>
    </AuthLayout>
  );
}
