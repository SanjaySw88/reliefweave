import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, Save, UserCircle } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchBeneficiaryProfile,
  updateBeneficiaryProfile,
} from '../../services/directory/directoryService';
import type { BeneficiaryProfileData } from '../../types/directory';
import { sanitizeFieldErrors, toErrorMessage } from '../../utils/errorMessage';
import {
  beneficiaryProfileUpdateSchema,
  extractDirectoryFieldErrors,
} from '../../utils/profileValidation';

interface ProfileFormState {
  fullName: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
}

const EMPTY_FORM: ProfileFormState = {
  fullName: '',
  phone: '',
  address: '',
  city: '',
  state: '',
  postalCode: '',
};

export function BeneficiaryProfileView() {
  const { state, refreshSessionAndProfile } = useAuth();
  const accessToken = state.accessToken;

  const [profile, setProfile] = useState<BeneficiaryProfileData | null>(null);
  const [form, setForm] = useState<ProfileFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const hydrateForm = (data: BeneficiaryProfileData) => {
    setProfile(data);
    setForm({
      fullName: data.full_name ?? '',
      phone: data.phone ?? '',
      address: data.address ?? '',
      city: data.city ?? '',
      state: data.state ?? '',
      postalCode: data.postal_code ?? '',
    });
  };

  const loadProfile = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchBeneficiaryProfile(accessToken);
    if (res.error || !res.data?.profile) {
      setError(toErrorMessage(res.error, 'Unable to load your profile details.'));
    } else {
      hydrateForm(res.data.profile);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accessToken) return;

    setError(null);
    setSuccessMessage(null);
    setFieldErrors({});

    const parsed = beneficiaryProfileUpdateSchema.safeParse(form);
    if (!parsed.success) {
      const nextErrors = extractDirectoryFieldErrors(parsed.error);
      setFieldErrors(nextErrors);
      setError('Please fix the highlighted fields before saving.');
      return;
    }

    setSaving(true);
    const res = await updateBeneficiaryProfile(accessToken, parsed.data);
    if (res.error || !res.data?.profile) {
      const safeFields = sanitizeFieldErrors(res.fieldErrors);
      if (safeFields) {
        setFieldErrors(safeFields);
      }
      setError(toErrorMessage(res.error, 'Unable to save your profile changes.'));
    } else {
      hydrateForm(res.data.profile);
      setSuccessMessage(res.data.message ?? 'Profile updated successfully.');
      void refreshSessionAndProfile();
    }
    setSaving(false);
  };

  const updateField = (key: keyof ProfileFormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (successMessage) {
      setSuccessMessage(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Household Account</p>
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
              My Profile
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Keep your contact number and delivery address accurate so providers can reach your household.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadProfile()}
            disabled={loading || saving}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rw-danger-border bg-rw-danger-bg p-4 flex items-start gap-3 text-base sm:text-sm text-rw-danger"
          >
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-start gap-3 text-base sm:text-sm text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        {loading && !profile ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-6">
            Loading your profile…
          </p>
        ) : error && !profile ? null : !profile ? (
          <div className="rounded-lg border border-rw-border bg-rw-bg p-8 text-center space-y-2">
            <UserCircle className="h-8 w-8 mx-auto text-rw-text-secondary/70" aria-hidden="true" />
            <p className="font-medium text-rw-text">Profile details are currently unavailable.</p>
            <p className="text-sm text-rw-text-secondary">
              Try refreshing this page or signing in again.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Read-Only Account Identity */}
            <div className="rounded-lg border border-rw-border bg-rw-bg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-base sm:text-sm">
              <div>
                <p className="text-xs text-rw-text-secondary">Beneficiary Code (read-only)</p>
                <p className="font-mono tabular-nums font-semibold text-rw-text mt-0.5">
                  {profile.beneficiary_code}
                </p>
              </div>
              <div>
                <p className="text-xs text-rw-text-secondary">Account Email (read-only)</p>
                <p className="font-medium text-rw-text mt-0.5 break-all">{profile.email}</p>
              </div>
              <div>
                <p className="text-xs text-rw-text-secondary">Verification Status (read-only)</p>
                <p className="font-medium text-rw-text mt-0.5 capitalize">
                  {profile.verification_status}
                </p>
              </div>
            </div>

            {/* Editable Profile Form */}
            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-full-name"
                    className="block text-sm sm:text-xs font-medium text-rw-text"
                  >
                    Full Name
                  </label>
                  <input
                    id="profile-full-name"
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => updateField('fullName', e.target.value)}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                  />
                  {fieldErrors.fullName && (
                    <p className="text-xs text-rw-danger">{fieldErrors.fullName}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-phone"
                    className="block text-sm sm:text-xs font-medium text-rw-text"
                  >
                    Phone Number
                  </label>
                  <input
                    id="profile-phone"
                    type="tel"
                    required
                    value={form.phone}
                    onChange={(e) => updateField('phone', e.target.value)}
                    placeholder="+91 98765 43210"
                    aria-invalid={Boolean(fieldErrors.phone)}
                    className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                  />
                  {fieldErrors.phone && (
                    <p className="text-xs text-rw-danger">{fieldErrors.phone}</p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-address"
                  className="block text-sm sm:text-xs font-medium text-rw-text"
                >
                  Street Address
                </label>
                <input
                  id="profile-address"
                  type="text"
                  required
                  value={form.address}
                  onChange={(e) => updateField('address', e.target.value)}
                  placeholder="House / street / shelter location"
                  aria-invalid={Boolean(fieldErrors.address)}
                  className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                />
                {fieldErrors.address && (
                  <p className="text-xs text-rw-danger">{fieldErrors.address}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-city"
                    className="block text-sm sm:text-xs font-medium text-rw-text"
                  >
                    City
                  </label>
                  <input
                    id="profile-city"
                    type="text"
                    required
                    value={form.city}
                    onChange={(e) => updateField('city', e.target.value)}
                    aria-invalid={Boolean(fieldErrors.city)}
                    className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                  />
                  {fieldErrors.city && (
                    <p className="text-xs text-rw-danger">{fieldErrors.city}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-state"
                    className="block text-sm sm:text-xs font-medium text-rw-text"
                  >
                    State / Province
                  </label>
                  <input
                    id="profile-state"
                    type="text"
                    required
                    value={form.state}
                    onChange={(e) => updateField('state', e.target.value)}
                    aria-invalid={Boolean(fieldErrors.state)}
                    className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                  />
                  {fieldErrors.state && (
                    <p className="text-xs text-rw-danger">{fieldErrors.state}</p>
                  )}
                </div>

                <div className="sm:col-span-2 lg:col-span-1 space-y-1.5">
                  <label
                    htmlFor="profile-postal-code"
                    className="block text-sm sm:text-xs font-medium text-rw-text"
                  >
                    Postal Code
                  </label>
                  <input
                    id="profile-postal-code"
                    type="text"
                    required
                    value={form.postalCode}
                    onChange={(e) => updateField('postalCode', e.target.value)}
                    placeholder="e.g., 600001 or SW1A 1AA"
                    aria-invalid={Boolean(fieldErrors.postalCode)}
                    className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 font-mono text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                  />
                  {fieldErrors.postalCode && (
                    <p className="text-xs text-rw-danger">{fieldErrors.postalCode}</p>
                  )}
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-5 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saving ? 'Saving changes…' : 'Save Profile'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </section>
    </div>
  );
}
