import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, HeartHandshake, PackageCheck, ShieldCheck } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { SignInForm } from '../../components/forms/SignInForm';
import { SignUpForm } from '../../components/forms/SignUpForm';
import { useAuth } from '../../hooks/useAuth';
import { BRAND } from '../../styles/tokens';
import type { PublicRegistrableRole, UserRole } from '../../types/auth';
import {
  checkBackendConnection,
  isStaticOnlyHost,
  type BackendConnectionStatus,
} from '../../utils/hosting';
import { toErrorMessage } from '../../utils/errorMessage';
import { getDashboardPathForRole, ROLE_CARDS } from '../../utils/roles';
import { AuthLayout } from './AuthLayout';

type AuthFormMode = 'signin' | 'signup';

const ROLE_ICONS: Record<UserRole, typeof ShieldCheck> = {
  admin: ShieldCheck,
  provider: PackageCheck,
  beneficiary: HeartHandshake,
};

interface LocationState {
  authError?: string;
}

export function LoginPage() {
  const { state, refreshSessionAndProfile, dismissSessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as LocationState | null;

  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [formMode, setFormMode] = useState<AuthFormMode>('signin');
  const [bannerError, setBannerError] = useState<string | null>(
    locationState?.authError
      ? toErrorMessage(locationState.authError, 'Unable to complete sign-in.')
      : null
  );
  const [backendStatus, setBackendStatus] = useState<BackendConnectionStatus | null>(() =>
    isStaticOnlyHost()
      ? {
          connected: false,
          isStaticOnlyHost: true,
          reason:
            'This site is running on a static-only host, which cannot run the /api server functions.',
        }
      : null
  );

  useEffect(() => {
    let cancelled = false;
    checkBackendConnection().then((status) => {
      if (!cancelled) {
        setBackendStatus(status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (state.status === 'authenticated' && state.profile) {
      navigate(getDashboardPathForRole(state.profile.role), { replace: true });
    } else if (state.status === 'needs_profile') {
      navigate('/auth/complete-profile', { replace: true });
    }
  }, [state.status, state.profile, navigate]);

  const handleSelectRoleCard = (role: UserRole) => {
    setSelectedRole(role);
    setFormMode('signin');
    setBannerError(null);
  };

  const handleAuthenticatedSuccess = async () => {
    const profile = await refreshSessionAndProfile();
    if (profile) {
      navigate(getDashboardPathForRole(profile.role), { replace: true });
    }
  };

  const selectedConfig = selectedRole
    ? ROLE_CARDS.find((card) => card.role === selectedRole) ?? null
    : null;

  return (
    <AuthLayout maxWidth="xl">
      <div className="space-y-8">
        <div className="space-y-2.5 max-w-2xl">
          <p className="text-sm font-medium text-rw-highlight">{BRAND.tagline}</p>
          <h1 className="font-heading text-2xl sm:text-4xl font-bold tracking-tight text-rw-text leading-tight">
            {BRAND.headline}
          </h1>
          <p className="text-base text-rw-text-secondary leading-relaxed">
            Select your coordination portal below to sign in or create an account. Access is always
            enforced from your verified database profile.
          </p>
        </div>

        {backendStatus && !backendStatus.connected && (
          <AlertBanner variant="warning" title="Backend is not connected">
            <div className="space-y-1">
              <p>
                {backendStatus.isStaticOnlyHost
                  ? 'This deployment is running on a static-only host (such as GitHub Pages). The RELIEFWEAVE /api server endpoints require a server host like Vercel or Node.js, so actions that depend on /api will not work here.'
                  : 'The RELIEFWEAVE /api backend is currently not reachable from this page.'}
              </p>
              {backendStatus.reason && (
                <p className="text-xs opacity-90">{backendStatus.reason}</p>
              )}
            </div>
          </AlertBanner>
        )}

        {state.status === 'session_expired' && state.errorMessage && (
          <AlertBanner
            variant="warning"
            title="Session expired"
            onDismiss={dismissSessionExpired}
          >
            {state.errorMessage}
          </AlertBanner>
        )}

        {bannerError && (
          <AlertBanner variant="error" onDismiss={() => setBannerError(null)}>
            {bannerError}
          </AlertBanner>
        )}

        {!selectedConfig ? (
          <section aria-label="Choose your role portal" className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {ROLE_CARDS.map((card) => {
                const Icon = ROLE_ICONS[card.role];
                return (
                  <button
                    key={card.role}
                    type="button"
                    onClick={() => handleSelectRoleCard(card.role)}
                    className="group flex flex-col justify-between text-left rounded-xl border border-rw-border bg-rw-surface p-6 min-h-[220px] hover:border-rw-accent hover:bg-rw-surface-elevated cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                  >
                    <div className="space-y-4">
                      <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-rw-surface-secondary text-rw-accent border border-rw-border">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="space-y-2">
                        <h2 className="font-heading text-base font-semibold tracking-wide text-rw-text">
                          {card.label}
                        </h2>
                        <p className="text-base sm:text-sm leading-relaxed text-rw-text-secondary">
                          {card.description}
                        </p>
                      </div>
                    </div>

                    <div className="mt-6 pt-4 border-t border-rw-border flex items-center justify-between text-sm font-medium text-rw-accent">
                      <span>
                        {card.allowsPublicRegistration ? 'Sign in or register' : 'Sign in'}
                      </span>
                      <ArrowRight
                        className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          <section aria-label="Authentication form" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-4">
              <button
                type="button"
                onClick={() => {
                  setSelectedRole(null);
                  setFormMode('signin');
                }}
                className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-rw-text-secondary hover:text-rw-text cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent rounded-md px-1"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>All role portals</span>
              </button>

              <div className="space-y-2.5">
                {ROLE_CARDS.map((card) => {
                  const Icon = ROLE_ICONS[card.role];
                  const isSelected = card.role === selectedConfig.role;
                  return (
                    <button
                      key={card.role}
                      type="button"
                      onClick={() => handleSelectRoleCard(card.role)}
                      aria-pressed={isSelected}
                      className={`w-full text-left rounded-xl border p-4 min-h-[44px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                        isSelected
                          ? 'border-rw-accent bg-rw-surface-secondary'
                          : 'border-rw-border bg-rw-surface hover:border-rw-border-strong'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rw-surface text-rw-accent border border-rw-border">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-heading text-sm font-semibold tracking-wide text-rw-text">
                            {card.label}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-rw-text-secondary">
                            {card.description}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-rw-border bg-rw-surface p-6 sm:p-8 space-y-6">
              {selectedConfig.allowsPublicRegistration && (
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-1 rounded-lg border border-rw-border bg-rw-surface-secondary p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={formMode === 'signin'}
                    onClick={() => setFormMode('signin')}
                    className={`min-h-[44px] rounded-md px-3 text-base sm:text-sm font-medium cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap ${
                      formMode === 'signin'
                        ? 'bg-rw-surface text-rw-text border border-rw-border shadow-xs'
                        : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
                    }`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={formMode === 'signup'}
                    onClick={() => setFormMode('signup')}
                    className={`min-h-[44px] rounded-md px-3 text-base sm:text-sm font-medium cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent whitespace-nowrap ${
                      formMode === 'signup'
                        ? 'bg-rw-surface text-rw-text border border-rw-border shadow-xs'
                        : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
                    }`}
                  >
                    Create account
                  </button>
                </div>
              )}

              {formMode === 'signin' || !selectedConfig.allowsPublicRegistration ? (
                <SignInForm
                  selectedRoleHint={selectedConfig.role}
                  onSuccess={handleAuthenticatedSuccess}
                />
              ) : (
                <SignUpForm
                  key={selectedConfig.role}
                  initialRole={selectedConfig.role as PublicRegistrableRole}
                  onRegisteredSession={handleAuthenticatedSuccess}
                  onSwitchToSignIn={() => setFormMode('signin')}
                />
              )}
            </div>
          </section>
        )}
      </div>
    </AuthLayout>
  );
}
