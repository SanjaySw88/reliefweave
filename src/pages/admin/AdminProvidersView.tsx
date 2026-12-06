import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, Save, UserCheck } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchAdminProviders,
  updateAdminProviderStatus,
} from '../../services/directory/directoryService';
import type {
  AdminProviderRow,
  ProviderAvailabilityStatus,
  VerificationStatus,
} from '../../types/directory';
import { toErrorMessage } from '../../utils/errorMessage';

interface DraftStatus {
  verification_status: VerificationStatus;
  availability_status: ProviderAvailabilityStatus;
}

export function AdminProvidersView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [providers, setProviders] = useState<AdminProviderRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadProviders = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchAdminProviders(accessToken);
    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to load providers.'));
    } else {
      setProviders(res.data.providers);
      const nextDrafts: Record<string, DraftStatus> = {};
      for (const p of res.data.providers) {
        nextDrafts[p.id] = {
          verification_status: p.verification_status,
          availability_status: p.availability_status,
        };
      }
      setDrafts(nextDrafts);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const handleSaveStatus = async (provider: AdminProviderRow) => {
    if (!accessToken) return;
    const draft = drafts[provider.id];
    if (!draft) return;

    const hasVerificationChange = draft.verification_status !== provider.verification_status;
    const hasAvailabilityChange = draft.availability_status !== provider.availability_status;
    if (!hasVerificationChange && !hasAvailabilityChange) {
      return;
    }

    setSavingId(provider.id);
    setError(null);
    setSuccessMessage(null);

    const res = await updateAdminProviderStatus(accessToken, {
      providerId: provider.id,
      verificationStatus: hasVerificationChange ? draft.verification_status : undefined,
      availabilityStatus: hasAvailabilityChange ? draft.availability_status : undefined,
    });

    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to update provider status.'));
    } else {
      const updated = res.data.provider;
      setProviders((prev) =>
        prev.map((row) =>
          row.id === provider.id
            ? {
                ...row,
                verification_status: updated.verification_status,
                availability_status: updated.availability_status,
              }
            : row
        )
      );
      setSuccessMessage(
        `${provider.provider_code} updated (${updated.verification_status} · ${updated.availability_status}) and recorded in audit logs.`
      );
    }

    setSavingId(null);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Provider Oversight</p>
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
              Relief Providers
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Review provider verification, availability, and live stock totals. Stock quantities are managed only by each provider&apos;s inventory ledger.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadProviders()}
            disabled={loading}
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

        {loading && providers.length === 0 ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-6">Loading providers…</p>
        ) : error && providers.length === 0 ? null : providers.length === 0 ? (
          <div className="rounded-lg border border-rw-border bg-rw-bg p-8 text-center space-y-2">
            <UserCheck className="h-8 w-8 mx-auto text-rw-text-secondary/70" aria-hidden="true" />
            <p className="font-medium text-rw-text">No registered providers yet.</p>
            <p className="text-sm text-rw-text-secondary">
              Provider organisations will appear here once they complete registration.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-rw-border text-xs text-rw-text-secondary">
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Provider Code</th>
                  <th className="py-2.5 px-3 font-semibold">Organisation</th>
                  <th className="py-2.5 px-3 font-semibold">City</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Verification Status</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Availability Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Total Stock</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Reserved</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Available</th>
                  <th className="py-2.5 pl-3 font-semibold text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rw-border">
                {providers.map((provider) => {
                  const draft = drafts[provider.id] ?? {
                    verification_status: provider.verification_status,
                    availability_status: provider.availability_status,
                  };
                  const isDirty =
                    draft.verification_status !== provider.verification_status ||
                    draft.availability_status !== provider.availability_status;
                  const isSaving = savingId === provider.id;

                  return (
                    <tr key={provider.id} className="hover:bg-rw-surface-secondary/30">
                      <td className="py-3 pr-3 font-mono tabular-nums font-semibold text-rw-text whitespace-nowrap">
                        {provider.provider_code}
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-medium text-rw-text">
                          {provider.organisation_name || provider.contact_name}
                        </p>
                        {provider.organisation_name && (
                          <p className="text-xs text-rw-text-secondary">{provider.contact_name}</p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-rw-text-secondary whitespace-nowrap">
                        {provider.city || '—'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <select
                          aria-label={`Verification status for ${provider.provider_code}`}
                          value={draft.verification_status}
                          disabled={isSaving}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [provider.id]: {
                                ...draft,
                                verification_status: e.target.value as VerificationStatus,
                              },
                            }))
                          }
                          className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-rw-border bg-rw-bg px-2.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                        >
                          <option value="pending">Pending</option>
                          <option value="verified">Verified</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <select
                          aria-label={`Availability status for ${provider.provider_code}`}
                          value={draft.availability_status}
                          disabled={isSaving}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [provider.id]: {
                                ...draft,
                                availability_status: e.target.value as ProviderAvailabilityStatus,
                              },
                            }))
                          }
                          className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-rw-border bg-rw-bg px-2.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                        >
                          <option value="available">Available</option>
                          <option value="limited">Limited</option>
                          <option value="unavailable">Unavailable</option>
                        </select>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text">
                        {provider.total_stock.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text-secondary">
                        {provider.reserved_stock.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-rw-text">
                        {provider.available_stock.toLocaleString()}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!isDirty || isSaving}
                          onClick={() => void handleSaveStatus(provider)}
                          className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-rw-accent px-3.5 text-sm sm:text-xs font-semibold text-white hover:bg-rw-accent-hover cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{isSaving ? 'Saving…' : 'Save'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
