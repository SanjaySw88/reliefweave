import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, LogOut, ShieldBan } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getDashboardPathForRole, ROLE_LABELS } from '../../utils/roles';
import { AuthLayout } from './AuthLayout';

interface AccessDeniedPageProps {
  attemptedPath?: string;
}

export function AccessDeniedPage({ attemptedPath }: AccessDeniedPageProps) {
  const { state, signOut } = useAuth();
  const navigate = useNavigate();

  const verifiedRole = state.profile?.role ?? null;
  const homePath = verifiedRole ? getDashboardPathForRole(verifiedRole) : '/';

  const handleSignOut = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  return (
    <AuthLayout maxWidth="md">
      <div className="rounded-xl border border-rw-border bg-rw-surface p-6 sm:p-8 space-y-6">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-rw-danger-border bg-rw-danger-bg text-rw-danger">
          <ShieldBan className="h-6 w-6" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold text-rw-text">Access denied</h1>
          <p className="text-sm leading-relaxed text-rw-text-secondary">
            You do not have permission to open{' '}
            {attemptedPath ? (
              <code className="font-mono text-xs text-rw-text bg-rw-surface-secondary px-1.5 py-0.5 rounded">
                {attemptedPath}
              </code>
            ) : (
              'this workspace'
            )}
            .
            {verifiedRole && (
              <>
                {' '}
                Your verified account role is{' '}
                <span className="font-semibold text-rw-text">{ROLE_LABELS[verifiedRole]}</span>.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            to={homePath}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap"
          >
            <span>
              {verifiedRole ? `Go to ${ROLE_LABELS[verifiedRole]} portal` : 'Return to sign in'}
            </span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>

          {verifiedRole && (
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-4 py-2.5 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          )}
        </div>
      </div>
    </AuthLayout>
  );
}
