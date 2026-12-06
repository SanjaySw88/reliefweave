import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { HeartHandshake, Loader2, LogOut, PackageCheck } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { useAuth } from '../../hooks/useAuth';
import { completeOAuthProfile } from '../../services/auth/authService';
import type { PublicRegistrableRole } from '../../types/auth';
import { sanitizeFieldErrors, toErrorMessage } from '../../utils/errorMessage';
import {
  completeOAuthProfileSchema,
  extractFieldErrors,
  type FieldErrorMap,
} from '../../utils/registrationValidation';
import { getDashboardPathForRole } from '../../utils/roles';
import { AuthLayout } from './AuthLayout';

export function CompleteProfilePage() {
  const { state, oauthDefaults, applyVerifiedProfile, signOut } = useAuth();
  const navigate = useNavigate();

  const [role, setRole] = useState<PublicRegistrableRole | null>(null);
  const [fullName, setFullName] = useState(oauthDefaults?.fullName ?? '');
  const [phone, setPhone] = useState('');
  const [organisationName, setOrganisationName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  useEffect(() => {
    if (oauthDefaults?.fullName && !fullName) {
      setFullName(oauthDefaults.fullName);
    }
  }, [oauthDefaults, fullName]);

  useEffect(() => {
    if (state.status === 'authenticated' && state.profile) {
      navigate(getDashboardPathForRole(state.profile.role), { replace: true });
    } else if (state.status === 'unauthenticated' || state.status === 'session_expired') {
      navigate('/', { replace: true });
    }
  }, [state.status, state.profile, navigate]);

  if (state.status === 'loading') {
    return <LoadingScreen message="Loading your Google account details…" />;
  }

  if (state.status !== 'needs_profile' || !state.accessToken || !state.userId) {
    return null;
  }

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

    if (!role) {
      setFieldErrors({ role: 'Select Provider or Beneficiary.' });
      setErrorMessage('Please choose whether you are registering as a Provider or Beneficiary.');
      return;
    }

    const payload = {
      role,
      fullName,
      phone,
      organisationName: role === 'provider' ? organisationName : undefined,
      address,
      city,
      state: stateRegion,
      postalCode,
    };

    const parsed = completeOAuthProfileSchema.safeParse(payload);
    if (!parsed.success) {
      setFieldErrors(extractFieldErrors(parsed.error));
      setErrorMessage('Please correct the highlighted fields below.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await completeOAuthProfile(
        state.accessToken!,
        state.userId!,
        state.email ?? oauthDefaults?.email ?? '',
        oauthDefaults?.avatarUrl ?? null,
        payload
      );

      if (result.error || !result.data) {
        const safeFields = sanitizeFieldErrors(result.fieldErrors);
        if (safeFields) {
          setFieldErrors(safeFields);
        }
        setErrorMessage(toErrorMessage(result.error, 'Unable to complete your profile.'));
        return;
      }

      applyVerifiedProfile(result.data.profile, {
        providerRecord: result.data.providerRecord,
        beneficiaryRecord: result.data.beneficiaryRecord,
      });
      navigate(getDashboardPathForRole(result.data.profile.role), { replace: true });
    } catch (err) {
      setErrorMessage(toErrorMessage(err, 'Unable to complete your profile.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = async () => {
    await signOut();
    navigate('/', { replace: true });
  };

  const inputClass = (field: string) =>
    `w-full min-h-[44px] rounded-lg border bg-rw-surface px-3.5 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary/70 focus:outline-none focus:ring-2 disabled:opacity-60 ${
      fieldErrors[field]
        ? 'border-rw-danger focus:border-rw-danger focus:ring-rw-danger/25'
        : 'border-rw-border focus:border-rw-accent focus:ring-rw-accent/25'
    }`;

  return (
    <AuthLayout maxWidth="md">
      <div className="rounded-xl border border-rw-border bg-rw-surface p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-rw-highlight">First-Time Google Registration</p>
          <h1 className="font-heading text-2xl font-bold text-rw-text">
            Complete your RELIEFWEAVE profile
          </h1>
          <p className="text-sm text-rw-text-secondary leading-relaxed">
            Choose your account role before your profile is created. Signed in as{' '}
            <span className="font-medium text-rw-text">{state.email}</span>.
          </p>
        </div>

        {errorMessage && (
          <AlertBanner variant="error" onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </AlertBanner>
        )}

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-rw-text">Select your role</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setRole('provider');
                  clearFieldError('role');
                }}
                aria-pressed={role === 'provider'}
                disabled={isSubmitting}
                className={`text-left rounded-xl border p-4 min-h-[112px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                  role === 'provider'
                    ? 'border-rw-accent bg-rw-accent/10'
                    : 'border-rw-border bg-rw-surface hover:border-rw-border-strong'
                }`}
              >
                <PackageCheck className="h-5 w-5 text-rw-accent mb-2.5" aria-hidden="true" />
                <p className="font-heading text-sm font-semibold text-rw-text">PROVIDER</p>
                <p className="mt-1 text-xs leading-relaxed text-rw-text-secondary">
                  Manage personal inventory and contribute relief supplies.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRole('beneficiary');
                  clearFieldError('role');
                }}
                aria-pressed={role === 'beneficiary'}
                disabled={isSubmitting}
                className={`text-left rounded-xl border p-4 min-h-[112px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                  role === 'beneficiary'
                    ? 'border-rw-accent bg-rw-accent/10'
                    : 'border-rw-border bg-rw-surface hover:border-rw-border-strong'
                }`}
              >
                <HeartHandshake className="h-5 w-5 text-rw-accent mb-2.5" aria-hidden="true" />
                <p className="font-heading text-sm font-semibold text-rw-text">BENEFICIARY</p>
                <p className="mt-1 text-xs leading-relaxed text-rw-text-secondary">
                  Submit relief requests and track allocated supplies.
                </p>
              </button>
            </div>
            {fieldErrors.role && <p className="text-xs text-rw-danger">{fieldErrors.role}</p>}
          </fieldset>

          <div className="space-y-1.5">
            <label htmlFor="oauth-fullname" className="block text-sm font-medium text-rw-text">
              Full name
            </label>
            <input
              id="oauth-fullname"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              aria-invalid={Boolean(fieldErrors.fullName)}
              value={fullName}
              onChange={(event) => {
                setFullName(event.target.value);
                clearFieldError('fullName');
              }}
              disabled={isSubmitting}
              className={inputClass('fullName')}
            />
            {fieldErrors.fullName && (
              <p className="text-xs text-rw-danger">{fieldErrors.fullName}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="oauth-phone" className="block text-sm font-medium text-rw-text">
              Phone number
            </label>
            <input
              id="oauth-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              aria-invalid={Boolean(fieldErrors.phone)}
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                clearFieldError('phone');
              }}
              placeholder="+1 (555) 234-5678"
              disabled={isSubmitting}
              className={inputClass('phone')}
            />
            {fieldErrors.phone && <p className="text-xs text-rw-danger">{fieldErrors.phone}</p>}
          </div>

          {role === 'provider' && (
            <div className="space-y-1.5">
              <label htmlFor="oauth-org" className="block text-sm font-medium text-rw-text">
                Organisation name{' '}
                <span className="font-normal text-rw-text-secondary">(optional)</span>
              </label>
              <input
                id="oauth-org"
                name="organisationName"
                type="text"
                autoComplete="organization"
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
                <p className="text-xs text-rw-danger">{fieldErrors.organisationName}</p>
              )}
            </div>
          )}

          <div className="space-y-3 pt-2 border-t border-rw-border">
            <p className="text-xs font-medium text-rw-text-secondary">
              Location details (optional — can be completed later)
            </p>
            <div className="space-y-1.5">
              <label htmlFor="oauth-address" className="block text-sm font-medium text-rw-text">
                Street address
              </label>
              <input
                id="oauth-address"
                name="address"
                type="text"
                autoComplete="street-address"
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
                <p className="text-xs text-rw-danger">{fieldErrors.address}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="oauth-city" className="block text-sm font-medium text-rw-text">
                  City
                </label>
                <input
                  id="oauth-city"
                  name="city"
                  type="text"
                  autoComplete="address-level2"
                  value={city}
                  onChange={(event) => {
                    setCity(event.target.value);
                    clearFieldError('city');
                  }}
                  disabled={isSubmitting}
                  className={inputClass('city')}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="oauth-state" className="block text-sm font-medium text-rw-text">
                  State
                </label>
                <input
                  id="oauth-state"
                  name="state"
                  type="text"
                  autoComplete="address-level1"
                  value={stateRegion}
                  onChange={(event) => {
                    setStateRegion(event.target.value);
                    clearFieldError('state');
                  }}
                  disabled={isSubmitting}
                  className={inputClass('state')}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="oauth-postal" className="block text-sm font-medium text-rw-text">
                  Postal code
                </label>
                <input
                  id="oauth-postal"
                  name="postalCode"
                  type="text"
                  autoComplete="postal-code"
                  value={postalCode}
                  onChange={(event) => {
                    setPostalCode(event.target.value);
                    clearFieldError('postalCode');
                  }}
                  disabled={isSubmitting}
                  className={inputClass('postalCode')}
                />
                {fieldErrors.postalCode && (
                  <p className="text-xs text-rw-danger">{fieldErrors.postalCode}</p>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="submit"
              disabled={isSubmitting || !role}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 py-2.5 text-sm font-semibold text-rw-accent-text hover:bg-rw-accent-hover cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{isSubmitting ? 'Creating profile…' : 'Complete registration'}</span>
            </button>

            <button
              type="button"
              onClick={handleCancel}
              disabled={isSubmitting}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-4 py-2.5 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </form>
      </div>
    </AuthLayout>
  );
}
