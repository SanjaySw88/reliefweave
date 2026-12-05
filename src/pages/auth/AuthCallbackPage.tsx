import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { useAuth } from '../../hooks/useAuth';
import { getSupabaseClient } from '../../services/auth/supabaseClient';
import { getDashboardPathForRole } from '../../utils/roles';
import { AuthLayout } from './AuthLayout';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const { refreshSessionAndProfile } = useAuth();
  const [callbackError, setCallbackError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const processCallback = async () => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        navigate('/', { replace: true });
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const oauthError = params.get('error');
      const oauthErrorDescription = params.get('error_description');

      if (oauthError) {
        if (active) {
          setCallbackError(
            oauthErrorDescription || 'Google sign-in was cancelled or could not be completed.'
          );
        }
        return;
      }

      const code = params.get('code');
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          if (active) {
            setCallbackError(
              'Unable to complete sign-in from the callback link. Please try signing in again.'
            );
          }
          return;
        }
      }

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) {
        if (active) {
          setCallbackError('No active session was returned. Please sign in again.');
        }
        return;
      }

      const profile = await refreshSessionAndProfile();
      if (!active) {
        return;
      }

      if (!profile) {
        navigate('/auth/complete-profile', { replace: true });
        return;
      }

      if (profile.account_status === 'suspended') {
        navigate('/account-suspended', { replace: true });
        return;
      }

      navigate(getDashboardPathForRole(profile.role), { replace: true });
    };

    void processCallback();

    return () => {
      active = false;
    };
  }, [navigate, refreshSessionAndProfile]);

  if (callbackError) {
    return (
      <AuthLayout maxWidth="md">
        <div className="rounded-xl border border-rw-border bg-rw-surface p-6 sm:p-8 space-y-5">
          <h1 className="font-heading text-xl font-bold text-rw-text">Sign-in could not complete</h1>
          <AlertBanner variant="error">{callbackError}</AlertBanner>
          <button
            type="button"
            onClick={() => navigate('/', { replace: true })}
            className="w-full min-h-[44px] rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            Return to sign in
          </button>
        </div>
      </AuthLayout>
    );
  }

  return <LoadingScreen message="Completing sign-in and verifying your role…" />;
}
