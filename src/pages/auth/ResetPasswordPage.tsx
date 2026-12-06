import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { PasswordInput } from '../../components/forms/PasswordInput';
import { signOutUser, updateUserPassword } from '../../services/auth/authService';
import { getSupabaseClient } from '../../services/auth/supabaseClient';
import { toErrorMessage } from '../../utils/errorMessage';
import { AuthLayout } from './AuthLayout';

export function ResetPasswordPage() {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUpdated, setIsUpdated] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setIsCheckingSession(false);
      return;
    }

    let isMounted = true;

    const verifyRecovery = async () => {
      const urlParams = new URLSearchParams(window.location.search);
      const code = urlParams.get('code');

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error && isMounted) {
          setErrorMessage('This password reset link is invalid or has expired.');
          setHasRecoverySession(false);
          setIsCheckingSession(false);
          return;
        }
      }

      const { data } = await supabase.auth.getSession();
      if (isMounted) {
        setHasRecoverySession(Boolean(data.session));
        setIsCheckingSession(false);
      }
    };

    void verifyRecovery();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) {
        return;
      }
      if (event === 'PASSWORD_RECOVERY' || session) {
        setHasRecoverySession(true);
        setIsCheckingSession(false);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (newPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please re-enter them.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await updateUserPassword(newPassword);
      if (result.error) {
        setErrorMessage(
          toErrorMessage(result.error, 'Unable to update your password. Please try again.')
        );
        return;
      }
      await signOutUser();
      setIsUpdated(true);
    } catch (err) {
      setErrorMessage(toErrorMessage(err, 'Unable to update your password. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout maxWidth="md">
      <div className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-heading text-2xl font-bold text-rw-text">Choose a new password</h1>
          <p className="text-base sm:text-sm text-rw-text-secondary">
            Set a strong password of at least 8 characters for your RELIEFWEAVE account.
          </p>
        </div>

        {isCheckingSession ? (
          <div className="flex items-center gap-3 py-6 text-sm text-rw-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-rw-accent" aria-hidden="true" />
            <span>Validating reset link…</span>
          </div>
        ) : isUpdated ? (
          <div className="space-y-5">
            <AlertBanner variant="success" title="Password updated">
              Your password has been updated successfully. You can now sign in with your new
              password.
            </AlertBanner>
            <Link
              to="/"
              className="w-full min-h-[44px] inline-flex items-center justify-center rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              Sign in now
            </Link>
          </div>
        ) : !hasRecoverySession ? (
          <div className="space-y-5">
            <AlertBanner variant="error" title="Reset link expired or missing">
              {errorMessage ??
                'We could not verify an active password recovery link. Please request a new password reset email.'}
            </AlertBanner>
            <Link
              to="/forgot-password"
              className="w-full min-h-[44px] inline-flex items-center justify-center rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              Request a new reset link
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {errorMessage && (
              <AlertBanner variant="error" onDismiss={() => setErrorMessage(null)}>
                {errorMessage}
              </AlertBanner>
            )}

            <PasswordInput
              id="new-password"
              label="New password"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              minLength={8}
              disabled={isSubmitting}
            />

            <PasswordInput
              id="confirm-new-password"
              label="Confirm new password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              placeholder="Re-enter your new password"
              minLength={8}
              disabled={isSubmitting}
            />

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{isSubmitting ? 'Updating password…' : 'Update password'}</span>
            </button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
