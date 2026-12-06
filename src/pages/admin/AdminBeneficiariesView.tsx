import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, Save, Search, Users, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchAdminBeneficiaries,
  updateAdminBeneficiaryVerification,
} from '../../services/directory/directoryService';
import type { AdminBeneficiaryRow, VerificationStatus } from '../../types/directory';
import { toErrorMessage } from '../../utils/errorMessage';

export function AdminBeneficiariesView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [rows, setRows] = useState<AdminBeneficiaryRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, VerificationStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [searchInput, setSearchInput] = useState<string>('');
  const [activeSearch, setActiveSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadBeneficiaries = useCallback(
    async (query: string) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      const res = await fetchAdminBeneficiaries(accessToken, query);
      if (res.error || !res.data) {
        setError(toErrorMessage(res.error, 'Unable to load beneficiaries.'));
      } else {
        setRows(res.data.beneficiaries);
        setTotalCount(res.data.totalCount);
        const nextDrafts: Record<string, VerificationStatus> = {};
        for (const row of res.data.beneficiaries) {
          nextDrafts[row.id] = row.verification_status;
        }
        setDrafts(nextDrafts);
      }
      setLoading(false);
    },
    [accessToken]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    void loadBeneficiaries(activeSearch);
  }, [loadBeneficiaries, activeSearch]);

  const handleSaveVerification = async (row: AdminBeneficiaryRow) => {
    if (!accessToken) return;
    const nextStatus = drafts[row.id];
    if (!nextStatus || nextStatus === row.verification_status) {
      return;
    }

    setSavingId(row.id);
    setError(null);
    setSuccessMessage(null);

    const res = await updateAdminBeneficiaryVerification(accessToken, {
      beneficiaryId: row.id,
      verificationStatus: nextStatus,
    });

    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to update beneficiary verification status.'));
    } else {
      const updated = res.data.beneficiary;
      setRows((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? {
                ...item,
                verification_status: updated.verification_status,
              }
            : item
        )
      );
      setDrafts((prev) => ({
        ...prev,
        [row.id]: updated.verification_status,
      }));
      setSuccessMessage(
        `${row.beneficiary_code} verification status updated to ${updated.verification_status} and recorded in audit logs.`
      );
    }

    setSavingId(null);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Beneficiary Oversight</p>
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
              Registered Beneficiaries
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Review beneficiary households, manage verification statuses, and inspect submitted relief request counts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadBeneficiaries(activeSearch)}
            disabled={loading}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {/* Search bar */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-8 lg:col-span-6 space-y-1.5">
            <label
              htmlFor="beneficiaries-search"
              className="block text-sm sm:text-xs font-medium text-rw-text"
            >
              Search by name or beneficiary code
            </label>
            <div className="relative flex items-center">
              <Search
                className="h-4 w-4 text-rw-text-secondary absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="beneficiaries-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="e.g., Asha or BEN-000001"
                className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg pl-9 pr-10 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary/70 focus:outline-none focus:ring-2 focus:ring-rw-accent"
              />
              {searchInput.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="absolute right-1 inline-flex h-10 w-10 items-center justify-center rounded-md text-rw-text-secondary hover:text-rw-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="sm:col-span-4 lg:col-span-6 flex items-center sm:justify-end min-h-[44px] text-sm text-rw-text-secondary">
            <span>
              Showing <strong className="font-mono tabular-nums text-rw-text">{rows.length}</strong>{' '}
              of <strong className="font-mono tabular-nums text-rw-text">{totalCount}</strong>{' '}
              {totalCount === 1 ? 'beneficiary' : 'beneficiaries'}
            </span>
          </div>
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

        {loading && rows.length === 0 ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-6">
            Loading beneficiaries…
          </p>
        ) : error && rows.length === 0 ? null : rows.length === 0 ? (
          <div className="rounded-lg border border-rw-border bg-rw-bg p-8 text-center space-y-2">
            <Users className="h-8 w-8 mx-auto text-rw-text-secondary/70" aria-hidden="true" />
            <p className="font-medium text-rw-text">
              {activeSearch
                ? `No beneficiaries found matching "${activeSearch}".`
                : 'No registered beneficiaries yet.'}
            </p>
            <p className="text-sm text-rw-text-secondary">
              {activeSearch
                ? 'Try a different full name or beneficiary code.'
                : 'Beneficiary accounts will appear here once households complete registration.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-rw-border text-xs text-rw-text-secondary">
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Beneficiary Code</th>
                  <th className="py-2.5 px-3 font-semibold">Full Name</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Phone</th>
                  <th className="py-2.5 px-3 font-semibold">City</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Verification Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Requests</th>
                  <th className="py-2.5 pl-3 font-semibold text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rw-border">
                {rows.map((row) => {
                  const draftStatus = drafts[row.id] ?? row.verification_status;
                  const isDirty = draftStatus !== row.verification_status;
                  const isSaving = savingId === row.id;

                  return (
                    <tr key={row.id} className="hover:bg-rw-surface-secondary/30">
                      <td className="py-3 pr-3 font-mono tabular-nums font-semibold text-rw-text whitespace-nowrap">
                        {row.beneficiary_code}
                      </td>
                      <td className="py-3 px-3 text-rw-text font-medium">{row.full_name}</td>
                      <td className="py-3 px-3 font-mono tabular-nums text-rw-text-secondary whitespace-nowrap">
                        {row.phone || '—'}
                      </td>
                      <td className="py-3 px-3 text-rw-text-secondary whitespace-nowrap">
                        {row.city || '—'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <select
                          aria-label={`Verification status for ${row.beneficiary_code}`}
                          value={draftStatus}
                          disabled={isSaving}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [row.id]: e.target.value as VerificationStatus,
                            }))
                          }
                          className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-rw-border bg-rw-bg px-2.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                        >
                          <option value="pending">Pending</option>
                          <option value="verified">Verified</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-rw-text">
                        {row.request_count}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!isDirty || isSaving}
                          onClick={() => void handleSaveVerification(row)}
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
