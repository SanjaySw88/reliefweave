import { useNavigate } from 'react-router-dom';
import { LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { AuthLayout } from './AuthLayout';

export function SuspendedAccountPage() {
  const { state, signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  return (
    <AuthLayout maxWidth="md">
      <div className="rounded-xl border border-rw-border bg-rw-surface p-6 sm:p-8 space-y-6">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-rw-warning-border bg-rw-warning-bg text-rw-warning">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold text-rw-text">Account suspended</h1>
          <p className="text-sm leading-relaxed text-rw-text-secondary">
            {state.errorMessage ??
              'Your RELIEFWEAVE account is currently suspended. Please contact your relief coordination administrator for assistance.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </AuthLayout>
  );
}
