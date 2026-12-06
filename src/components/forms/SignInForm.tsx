import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AlertBanner } from '../common/AlertBanner';
import { PasswordInput } from './PasswordInput';
import { signInWithEmailPassword } from '../../services/auth/authService';
import type { UserRole } from '../../types/auth';
import { toErrorMessage } from '../../utils/errorMessage';
import { ROLE_LABELS } from '../../utils/roles';

interface SignInFormProps {
  selectedRoleHint: UserRole;
  onSuccess: () => Promise<void>;
}

export function SignInForm({ selectedRoleHint, onSuccess }: SignInFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signInWithEmailPassword(email, password);
      if (result.error) {
        setErrorMessage(
          toErrorMessage(result.error, 'Unable to sign in. Please check your credentials.')
        );
        return;
      }
      await onSuccess();
    } catch (err) {
      setErrorMessage(toErrorMessage(err, 'Unable to sign in. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-heading text-xl font-semibold text-rw-text">
          Sign in as {ROLE_LABELS[selectedRoleHint]}
        </h2>
        <p className="mt-1 text-base sm:text-sm text-rw-text-secondary">
          You will be routed to the workspace assigned to your verified account role.
        </p>
      </div>

      {errorMessage && (
        <AlertBanner variant="error" onDismiss={() => setErrorMessage(null)}>
          {errorMessage}
        </AlertBanner>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="signin-email" className="block text-sm font-medium text-rw-text">
            Email address
          </label>
          <input
            id="signin-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@organisation.org"
            disabled={isSubmitting}
            className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-surface px-3.5 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary/70 focus:border-rw-accent focus:outline-none focus:ring-2 focus:ring-rw-accent/25 disabled:opacity-60"
          />
        </div>

        <PasswordInput
          id="signin-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          disabled={isSubmitting}
        />

        <div className="flex items-center justify-end">
          <Link
            to="/forgot-password"
            className="min-h-[44px] inline-flex items-center text-base sm:text-sm font-medium text-rw-accent hover:text-rw-accent-hover underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent rounded"
          >
            Forgot password?
          </Link>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-base sm:text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{isSubmitting ? 'Signing in…' : 'Sign in'}</span>
        </button>
      </form>

      {selectedRoleHint === 'admin' && (
        <p className="text-xs leading-relaxed text-rw-text-secondary pt-1">
          Administrator accounts cannot be self-registered. New administrators are provisioned
          through the documented database setup process.
        </p>
      )}
    </div>
  );
}
