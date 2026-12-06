import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { AlertBanner } from '../common/AlertBanner';
import { PasswordInput } from './PasswordInput';
import { signUpWithEmailPassword } from '../../services/auth/authService';
import type { PublicRegistrableRole } from '../../types/auth';
import { sanitizeFieldErrors, toErrorMessage } from '../../utils/errorMessage';
import {
  extractFieldErrors,
  registrationSchema,
  type FieldErrorMap,
} from '../../utils/registrationValidation';

interface SignUpFormProps {
  initialRole: PublicRegistrableRole;
  onRegisteredSession: () => Promise<void>;
  onSwitchToSignIn: () => void;
}

interface RegistrationSuccessState {
  email: string;
  role: PublicRegistrableRole;
  requiresEmailConfirmation: boolean;
}

export function SignUpForm({
  initialRole,
  onRegisteredSession: _onRegisteredSession,
  onSwitchToSignIn,
}: SignUpFormProps) {
  const [role, setRole] = useState<PublicRegistrableRole>(initialRole);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [organisationName, setOrganisationName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [registrationSuccess, setRegistrationSuccess] =
    useState<RegistrationSuccessState | null>(null);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    setFieldErrors({});

    const payload = {
      role,
      fullName,
      phone,
      organisationName: role === 'provider' ? organisationName : undefined,
      address,
      city,
      state: stateRegion,
      postalCode,
      email,
      password,
    };

    const parsed = registrationSchema.safeParse(payload);
    const nextFieldErrors: FieldErrorMap = parsed.success
      ? {}
      : extractFieldErrors(parsed.error);

    if (!confirmPassword) {
      nextFieldErrors.confirmPassword = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      nextFieldErrors.confirmPassword = 'Passwords do not match.';
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorMessage('Please correct the highlighted fields below.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signUpWithEmailPassword(payload);

      if (result.error) {
        const safeFields = sanitizeFieldErrors(result.fieldErrors);
        if (safeFields) {
          setFieldErrors(safeFields);
        }
        setErrorMessage(
          toErrorMessage(result.error, 'Unable to complete registration. Please check your details.')
        );
        return;
      }

      setRegistrationSuccess({
        email: email.trim().toLowerCase(),
        role,
        requiresEmailConfirmation: result.data?.requiresEmailConfirmation ?? true,
      });
    } catch (err) {
      setErrorMessage(toErrorMessage(err, 'Unable to complete registration. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (registrationSuccess) {
    return (
      <div className="space-y-5">
        <AlertBanner variant="success" title="Registration complete">
          {registrationSuccess.requiresEmailConfirmation ? (
            <>
              Your {registrationSuccess.role === 'provider' ? 'Provider' : 'Beneficiary'} account
              for <span className="font-medium">{registrationSuccess.email}</span> has been
              created. Please check your inbox and confirm your email address, then sign in to open
              your portal.
            </>
          ) : (
            <>
              Your {registrationSuccess.role === 'provider' ? 'Provider' : 'Beneficiary'} account
              for <span className="font-medium">{registrationSuccess.email}</span> has been
              created. You can now sign in to access your portal and view your assigned account
              code.
            </>
          )}
        </AlertBanner>
        <button
          type="button"
          onClick={onSwitchToSignIn}
          className="w-full min-h-[44px] rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
        >
          Proceed to sign in
        </button>
      </div>
    );
  }

  const inputClass = (field: string) =>
    `w-full min-h-[44px] rounded-lg border bg-rw-surface px-3.5 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary/70 focus:outline-none focus:ring-2 disabled:opacity-60 ${
      fieldErrors[field]
        ? 'border-rw-danger focus:border-rw-danger focus:ring-rw-danger/25'
        : 'border-rw-border focus:border-rw-accent focus:ring-rw-accent/25'
    }`;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-heading text-xl font-semibold text-rw-text">
          Create a RELIEFWEAVE account
        </h2>
        <p className="mt-1 text-sm text-rw-text-secondary">
          Public registration is open to relief supply providers and beneficiaries only.
        </p>
      </div>

      {errorMessage && (
        <AlertBanner variant="error" onDismiss={() => setErrorMessage(null)}>
          {errorMessage}
        </AlertBanner>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-rw-text">Account role</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(['provider', 'beneficiary'] as const).map((option) => {
              const selected = role === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setRole(option);
                    clearFieldError('role');
                  }}
                  aria-pressed={selected}
                  disabled={isSubmitting}
                  className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-medium cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap ${
                    selected
                      ? 'border-rw-accent bg-rw-accent/10 text-rw-text'
                      : 'border-rw-border bg-rw-surface text-rw-text-secondary hover:text-rw-text hover:border-rw-border-strong'
                  }`}
                >
                  {option === 'provider' ? 'Provider' : 'Beneficiary'}
                </button>
              );
            })}
          </div>
          {fieldErrors.role && (
            <p className="text-xs text-rw-danger" role="alert">
              {fieldErrors.role}
            </p>
          )}
        </fieldset>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="signup-fullname" className="block text-sm font-medium text-rw-text">
              Full name
            </label>
            <input
              id="signup-fullname"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              aria-invalid={Boolean(fieldErrors.fullName)}
              aria-describedby={fieldErrors.fullName ? 'signup-fullname-error' : undefined}
              value={fullName}
              onChange={(event) => {
                setFullName(event.target.value);
                clearFieldError('fullName');
              }}
              placeholder="Amina Al-Mansoor"
              disabled={isSubmitting}
              className={inputClass('fullName')}
            />
            {fieldErrors.fullName && (
              <p id="signup-fullname-error" className="text-xs text-rw-danger">
                {fieldErrors.fullName}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="signup-phone" className="block text-sm font-medium text-rw-text">
              Phone number
            </label>
            <input
              id="signup-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={fieldErrors.phone ? 'signup-phone-error' : undefined}
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                clearFieldError('phone');
              }}
              placeholder="+1 (555) 234-5678"
              disabled={isSubmitting}
              className={inputClass('phone')}
            />
            {fieldErrors.phone && (
              <p id="signup-phone-error" className="text-xs text-rw-danger">
                {fieldErrors.phone}
              </p>
            )}
          </div>
        </div>

        {role === 'provider' && (
          <div className="space-y-1.5">
            <label htmlFor="signup-org" className="block text-sm font-medium text-rw-text">
              Organisation name{' '}
              <span className="font-normal text-rw-text-secondary">(optional)</span>
            </label>
            <input
              id="signup-org"
              name="organisationName"
              type="text"
              autoComplete="organization"
              aria-invalid={Boolean(fieldErrors.organisationName)}
              aria-describedby={fieldErrors.organisationName ? 'signup-org-error' : undefined}
              value={organisationName}
              onChange={(event) => {
                setOrganisationName(event.target.value);
                clearFieldError('organisationName');
              }}
              placeholder="Community Aid Network"
              disabled={isSubmitting}
              className={inputClass('organisationName')}
            />
            {fieldErrors.organisationName && (
              <p id="signup-org-error" className="text-xs text-rw-danger">
                {fieldErrors.organisationName}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="signup-email" className="block text-sm font-medium text-rw-text">
            Email address
          </label>
          <input
            id="signup-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearFieldError('email');
            }}
            placeholder="name@example.org"
            disabled={isSubmitting}
            className={inputClass('email')}
          />
          {fieldErrors.email && (
            <p id="signup-email-error" className="text-xs text-rw-danger">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="pt-2 border-t border-rw-border space-y-4">
          <p className="text-xs font-medium text-rw-text-secondary">
            Location details (optional at signup — can be completed later in your profile)
          </p>

          <div className="space-y-1.5">
            <label htmlFor="signup-address" className="block text-sm font-medium text-rw-text">
              Street address
            </label>
            <input
              id="signup-address"
              name="address"
              type="text"
              autoComplete="street-address"
              aria-invalid={Boolean(fieldErrors.address)}
              aria-describedby={fieldErrors.address ? 'signup-address-error' : undefined}
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
                clearFieldError('address');
              }}
              placeholder="124 Relief Way"
              disabled={isSubmitting}
              className={inputClass('address')}
            />
            {fieldErrors.address && (
              <p id="signup-address-error" className="text-xs text-rw-danger">
                {fieldErrors.address}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="signup-city" className="block text-sm font-medium text-rw-text">
                City
              </label>
              <input
                id="signup-city"
                name="city"
                type="text"
                autoComplete="address-level2"
                aria-invalid={Boolean(fieldErrors.city)}
                aria-describedby={fieldErrors.city ? 'signup-city-error' : undefined}
                value={city}
                onChange={(event) => {
                  setCity(event.target.value);
                  clearFieldError('city');
                }}
                placeholder="Portland"
                disabled={isSubmitting}
                className={inputClass('city')}
              />
              {fieldErrors.city && (
                <p id="signup-city-error" className="text-xs text-rw-danger">
                  {fieldErrors.city}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="signup-state" className="block text-sm font-medium text-rw-text">
                State
              </label>
              <input
                id="signup-state"
                name="state"
                type="text"
                autoComplete="address-level1"
                aria-invalid={Boolean(fieldErrors.state)}
                aria-describedby={fieldErrors.state ? 'signup-state-error' : undefined}
                value={stateRegion}
                onChange={(event) => {
                  setStateRegion(event.target.value);
                  clearFieldError('state');
                }}
                placeholder="Oregon"
                disabled={isSubmitting}
                className={inputClass('state')}
              />
              {fieldErrors.state && (
                <p id="signup-state-error" className="text-xs text-rw-danger">
                  {fieldErrors.state}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="signup-postal" className="block text-sm font-medium text-rw-text">
                Postal code
              </label>
              <input
                id="signup-postal"
                name="postalCode"
                type="text"
                autoComplete="postal-code"
                aria-invalid={Boolean(fieldErrors.postalCode)}
                aria-describedby={fieldErrors.postalCode ? 'signup-postal-error' : undefined}
                value={postalCode}
                onChange={(event) => {
                  setPostalCode(event.target.value);
                  clearFieldError('postalCode');
                }}
                placeholder="97204"
                disabled={isSubmitting}
                className={inputClass('postalCode')}
              />
              {fieldErrors.postalCode && (
                <p id="signup-postal-error" className="text-xs text-rw-danger">
                  {fieldErrors.postalCode}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <PasswordInput
            id="signup-password"
            label="Password"
            value={password}
            onChange={(val) => {
              setPassword(val);
              clearFieldError('password');
            }}
            autoComplete="new-password"
            placeholder="Minimum 8 characters"
            minLength={8}
            hint="Use at least 8 characters with at least one letter and one number."
            disabled={isSubmitting}
          />
          {fieldErrors.password && (
            <p className="text-xs text-rw-danger">{fieldErrors.password}</p>
          )}
        </div>

        <div className="space-y-1">
          <PasswordInput
            id="signup-confirm-password"
            label="Confirm password"
            value={confirmPassword}
            onChange={(val) => {
              setConfirmPassword(val);
              clearFieldError('confirmPassword');
            }}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            minLength={8}
            disabled={isSubmitting}
          />
          {fieldErrors.confirmPassword && (
            <p className="text-xs text-rw-danger">{fieldErrors.confirmPassword}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{isSubmitting ? 'Creating account…' : 'Create account'}</span>
        </button>
      </form>
    </div>
  );
}
