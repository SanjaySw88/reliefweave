import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { requestPasswordResetEmail } from '../../services/auth/authService';
import { toErrorMessage } from '../../utils/errorMessage';
import { AuthLayout } from './AuthLayout';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.trim()) {
      setErrorMessage('Please enter your email address.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await requestPasswordResetEmail(email);
      if (result.error) {
        setErrorMessage(toErrorMessage(result.error, 'Unable to send reset link. Please try again.'));
        return;
      }
      setSubmitted(true);
    } catch (err) {
      setErrorMessage(toErrorMessage(err, 'Unable to send reset link. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout maxWidth="md">
      <div className="space-y-6">
        <Link
          to="/"
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-rw-text-secondary hover:text-rw-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent rounded-md"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to sign in</span>
        </Link>

        <div className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-bold text-rw-text">Reset your password</h1>
            <p className="text-base sm:text-sm text-rw-text-secondary leading-relaxed">
              Enter the email address linked to your RELIEFWEAVE account and we will send a
              password reset link.
            </p>
          </div>

          {errorMessage && (
            <AlertBanner variant="error" onDismiss={() => setErrorMessage(null)}>
              {errorMessage}
            </AlertBanner>
          )}

          {submitted ? (
            <div className="space-y-5">
              <AlertBanner variant="success" title="Check your inbox">
                If an account exists for <span className="font-medium">{email.trim()}</span>, a
                password reset link has been sent. Open the link on this device to choose a new
                password.
              </AlertBanner>
              <Link
                to="/"
                className="w-full min-h-[44px] inline-flex items-center justify-center rounded-lg bg-rw-accent px-4 py-2.5 text-base sm:text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
              >
                Return to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="reset-email" className="block text-sm font-medium text-rw-text">
                  Email address
                </label>
                <input
                  id="reset-email"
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

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-base sm:text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{isSubmitting ? 'Sending link…' : 'Send reset link'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </AuthLayout>
  );
}
