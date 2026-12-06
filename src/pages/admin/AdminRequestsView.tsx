import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  FileCheck2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchAdminRequestDetail,
  fetchAdminRequests,
  submitAdminItemAdjustment,
  submitAdminReviewDecision,
} from '../../services/stage3/stage3Service';
import type {
  AuditLogView,
  ReliefRequestItemView,
  ReliefRequestPriority,
  ReliefRequestStatus,
  ReliefRequestView,
} from '../../types/stage3';
import { toErrorMessage } from '../../utils/errorMessage';
import {
  AUDIT_ACTION_LABELS,
  formatDateTime,
  getPriorityToneClass,
  getStatusToneClass,
  REQUEST_PRIORITY_LABELS,
  REQUEST_STATUS_LABELS,
} from '../../utils/stage3Formatting';
import {
  adjustItemQuantitySchema,
  reviewRequestDecisionSchema,
} from '../../utils/stage3Validation';

const STATUS_FILTER_OPTIONS: ReadonlyArray<{ value: ReliefRequestStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All Statuses' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_review', label: 'Under Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

const PRIORITY_FILTER_OPTIONS: ReadonlyArray<{
  value: ReliefRequestPriority | 'all';
  label: string;
}> = [
  { value: 'all', label: 'All Priorities' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'standard', label: 'Standard' },
];

function StatusIcon({ status }: { status: ReliefRequestStatus }) {
  if (status === 'approved' || status === 'allocated' || status === 'delivered') {
    return <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  if (status === 'rejected' || status === 'cancelled') {
    return <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  return <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

export function AdminRequestsView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  // List state
  const [statusFilter, setStatusFilter] = useState<ReliefRequestStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<ReliefRequestPriority | 'all'>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [requests, setRequests] = useState<ReliefRequestView[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);

  // Selected request detail state
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [detailRequest, setDetailRequest] = useState<ReliefRequestView | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogView[]>([]);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Review decision state
  const [reviewReason, setReviewReason] = useState<string>('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState<'approved' | 'rejected' | null>(null);

  // Item adjustment state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [adjustQtyInput, setAdjustQtyInput] = useState<string>('0');
  const [adjustExplanation, setAdjustExplanation] = useState<string>('');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustSuccess, setAdjustSuccess] = useState<string | null>(null);
  const [submittingAdjust, setSubmittingAdjust] = useState<boolean>(false);

  const loadRequests = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    setLoadingList(true);
    setListError(null);
    const result = await fetchAdminRequests(accessToken, {
      status: statusFilter,
      priority: priorityFilter,
      search: searchInput,
    });
    if (result.error || !result.data) {
      setListError(toErrorMessage(result.error, 'Unable to load relief requests.'));
    } else {
      setRequests(result.data.requests);
    }
    setLoadingList(false);
  }, [accessToken, statusFilter, priorityFilter, searchInput]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const loadRequestDetail = useCallback(
    async (requestId: string) => {
      if (!accessToken) {
        return;
      }
      setLoadingDetail(true);
      setDetailError(null);
      const result = await fetchAdminRequestDetail(accessToken, requestId);
      if (result.error || !result.data) {
        setDetailError(toErrorMessage(result.error, 'Unable to load relief request details.'));
      } else {
        setDetailRequest(result.data.request);
        setAuditLogs(result.data.auditLogs);
      }
      setLoadingDetail(false);
    },
    [accessToken]
  );

  const openDetail = (requestId: string) => {
    setSelectedRequestId(requestId);
    setReviewReason('');
    setReviewError(null);
    setReviewSuccess(null);
    setEditingItemId(null);
    setAdjustError(null);
    setAdjustSuccess(null);
    void loadRequestDetail(requestId);
  };

  const closeDetail = () => {
    setSelectedRequestId(null);
    setDetailRequest(null);
    setAuditLogs([]);
    setEditingItemId(null);
    void loadRequests();
  };

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    if (!accessToken || !detailRequest || submittingDecision) {
      return;
    }

    setReviewError(null);
    setReviewSuccess(null);

    const parsed = reviewRequestDecisionSchema.safeParse({
      action: 'review',
      requestId: detailRequest.id,
      decision,
      reason: reviewReason,
    });

    if (!parsed.success) {
      setReviewError(
        parsed.error.issues[0]?.message ?? 'Please enter a clear reason (at least 5 characters).'
      );
      return;
    }

    setSubmittingDecision(decision);
    const result = await submitAdminReviewDecision(accessToken, parsed.data);
    setSubmittingDecision(null);

    if (result.error || !result.data) {
      setReviewError(toErrorMessage(result.error, 'Unable to save review decision.'));
      return;
    }

    setReviewSuccess(
      decision === 'approved'
        ? `Request ${detailRequest.request_code} approved and logged in the audit trail.`
        : `Request ${detailRequest.request_code} rejected and logged in the audit trail.`
    );
    setReviewReason('');
    await loadRequestDetail(detailRequest.id);
  };

  const startAdjustItem = (item: ReliefRequestItemView) => {
    setEditingItemId(item.id);
    setAdjustQtyInput(String(item.approved_quantity > 0 ? item.approved_quantity : item.requested_quantity));
    setAdjustExplanation('');
    setAdjustError(null);
    setAdjustSuccess(null);
  };

  const handleSaveAdjustment = async (item: ReliefRequestItemView) => {
    if (!accessToken || !detailRequest || submittingAdjust) {
      return;
    }

    setAdjustError(null);
    setAdjustSuccess(null);

    const parsed = adjustItemQuantitySchema.safeParse({
      action: 'adjust_item',
      requestId: detailRequest.id,
      requestItemId: item.id,
      approvedQuantity: Number(adjustQtyInput),
      explanation: adjustExplanation,
    });

    if (!parsed.success) {
      setAdjustError(
        parsed.error.issues[0]?.message ??
          'Enter a valid whole number and an explanation (at least 5 characters).'
      );
      return;
    }

    setSubmittingAdjust(true);
    const result = await submitAdminItemAdjustment(accessToken, parsed.data);
    setSubmittingAdjust(false);

    if (result.error || !result.data) {
      setAdjustError(toErrorMessage(result.error, 'Unable to adjust item quantity.'));
      return;
    }

    setAdjustSuccess(
      `Approved quantity for ${item.resource_name} updated to ${result.data.item.approved_quantity} ${item.unit}.`
    );
    setEditingItemId(null);
    setAdjustExplanation('');
    await loadRequestDetail(detailRequest.id);
  };

  // DETAIL VIEW
  if (selectedRequestId) {
    const canModifyItems =
      detailRequest &&
      (detailRequest.request_status === 'submitted' ||
        detailRequest.request_status === 'under_review' ||
        detailRequest.request_status === 'approved');
    const canReview =
      detailRequest &&
      (detailRequest.request_status === 'submitted' ||
        detailRequest.request_status === 'under_review');

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rw-border pb-4">
          <button
            type="button"
            onClick={closeDetail}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-3.5 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Back to Requests</span>
          </button>

          <button
            type="button"
            onClick={() => void loadRequestDetail(selectedRequestId)}
            disabled={loadingDetail}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-3.5 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${loadingDetail ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>

        {detailError && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-200"
          >
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{detailError}</p>
          </div>
        )}

        {loadingDetail && !detailRequest && (
          <div className="rounded-xl border border-rw-border bg-rw-surface p-8 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
            <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
            <span>Loading request details...</span>
          </div>
        )}

        {!loadingDetail && !detailError && !detailRequest && (
          <div className="rounded-xl border border-rw-border bg-rw-surface p-8 text-center text-sm text-rw-text-secondary">
            This relief request could not be found.
          </div>
        )}

        {detailRequest && (
          <div className="space-y-6">
            {/* Request header summary */}
            <section className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h2 className="font-heading text-xl sm:text-2xl font-bold font-mono tabular-nums text-rw-text">
                      {detailRequest.request_code}
                    </h2>
                    <span className="text-rw-text-secondary" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-sm font-semibold ${getStatusToneClass(detailRequest.request_status)}`}
                    >
                      <StatusIcon status={detailRequest.request_status} />
                      <span>{REQUEST_STATUS_LABELS[detailRequest.request_status]}</span>
                    </span>
                    <span className="text-rw-text-secondary" aria-hidden="true">
                      ·
                    </span>
                    <span className={`text-sm ${getPriorityToneClass(detailRequest.priority)}`}>
                      {REQUEST_PRIORITY_LABELS[detailRequest.priority]} priority
                    </span>
                  </div>
                  <p className="text-xs text-rw-text-secondary">
                    Submitted {formatDateTime(detailRequest.submitted_at)}
                    {detailRequest.reviewed_at
                      ? ` · Reviewed ${formatDateTime(detailRequest.reviewed_at)}${detailRequest.reviewed_by_name ? ` by ${detailRequest.reviewed_by_name}` : ''}`
                      : ''}
                  </p>
                </div>
              </div>

              {detailRequest.review_reason && (
                <div className="rounded-lg border border-rw-border bg-rw-surface-secondary/70 p-4 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                    Recorded Review Reason
                  </p>
                  <p className="mt-1 text-rw-text break-words">{detailRequest.review_reason}</p>
                </div>
              )}

              {/* Household info grid */}
              <div className="pt-4 border-t border-rw-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-base sm:text-sm">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                    Beneficiary &amp; Contact
                  </p>
                  <p className="font-semibold text-rw-text">
                    {detailRequest.household_summary?.contact_name ||
                      detailRequest.beneficiary_name ||
                      '—'}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-rw-text-secondary">
                    {detailRequest.beneficiary_code || '—'}
                  </p>
                  <p className="text-rw-text-secondary tabular-nums">
                    {detailRequest.household_summary?.contact_phone ||
                      detailRequest.beneficiary_phone ||
                      'No phone on file'}
                  </p>
                  {detailRequest.beneficiary_email && (
                    <p className="text-xs text-rw-text-secondary break-all">
                      {detailRequest.beneficiary_email}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                    Household Composition
                  </p>
                  <p className="font-semibold text-rw-text tabular-nums">
                    Family size: {detailRequest.family_size}
                  </p>
                  <p className="text-rw-text-secondary tabular-nums">
                    Infants: {detailRequest.household_summary?.infants_count ?? 0} · Elderly:{' '}
                    {detailRequest.household_summary?.elderly_count ?? 0}
                  </p>
                  <p className="text-rw-text break-words">
                    Special needs: {detailRequest.household_summary?.special_needs || 'None noted'}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                    Delivery Address &amp; Notes
                  </p>
                  <p className="text-rw-text break-words">{detailRequest.address}</p>
                  {detailRequest.additional_notes && (
                    <p className="text-xs text-rw-text-secondary break-words pt-1">
                      Notes: {detailRequest.additional_notes}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Requested items & inline approved_quantity adjustment */}
            <section className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-4">
              <div>
                <h3 className="font-heading text-base sm:text-lg font-semibold text-rw-text">
                  Requested Supplies
                </h3>
                <p className="text-xs sm:text-sm text-rw-text-secondary">
                  Review requested quantities or adjust an item’s approved quantity with a logged explanation.
                </p>
              </div>

              {adjustError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3.5 flex items-start gap-2.5 text-sm text-red-800 dark:text-red-200"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{adjustError}</p>
                </div>
              )}

              {adjustSuccess && (
                <div
                  role="status"
                  className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 flex items-start gap-2.5 text-sm text-emerald-800 dark:text-emerald-200"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{adjustSuccess}</p>
                </div>
              )}

              <div className="divide-y divide-rw-border rounded-lg border border-rw-border overflow-hidden">
                {detailRequest.items.map((item) => {
                  const isEditing = editingItemId === item.id;
                  return (
                    <div key={item.id} className="p-4 space-y-3 bg-rw-surface">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-rw-text">{item.resource_name}</p>
                          <p className="text-xs text-rw-text-secondary">
                            {item.resource_code} · {item.unit}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-sm">
                          <div className="text-right">
                            <p className="text-xs text-rw-text-secondary">Requested</p>
                            <p className="font-mono tabular-nums font-medium text-rw-text">
                              {item.requested_quantity}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs text-rw-text-secondary">Approved</p>
                            <p className="font-mono tabular-nums font-bold text-rw-accent">
                              {item.approved_quantity}
                            </p>
                          </div>
                          {canModifyItems && (
                            <button
                              type="button"
                              onClick={() =>
                                isEditing ? setEditingItemId(null) : startAdjustItem(item)
                              }
                              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-rw-border bg-rw-surface-secondary px-3.5 text-sm sm:text-xs font-semibold text-rw-text hover:bg-rw-bg cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                            >
                              <Edit3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{isEditing ? 'Cancel' : 'Adjust Qty'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && (
                        <div className="rounded-lg border border-rw-border bg-rw-bg/70 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                          <div className="lg:col-span-3 space-y-1">
                            <label
                              htmlFor={`adjust-qty-${item.id}`}
                              className="block text-sm sm:text-xs font-medium text-rw-text"
                            >
                              New Approved Qty ({item.unit})
                            </label>
                            <input
                              id={`adjust-qty-${item.id}`}
                              type="number"
                              min={0}
                              max={10000}
                              step={1}
                              value={adjustQtyInput}
                              onChange={(e) => setAdjustQtyInput(e.target.value)}
                              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-surface px-3 font-mono tabular-nums text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                            />
                          </div>

                          <div className="sm:col-span-2 lg:col-span-6 space-y-1">
                            <label
                              htmlFor={`adjust-reason-${item.id}`}
                              className="block text-sm sm:text-xs font-medium text-rw-text"
                            >
                              Required Explanation (logged in audit trail)
                            </label>
                            <input
                              id={`adjust-reason-${item.id}`}
                              type="text"
                              maxLength={500}
                              value={adjustExplanation}
                              onChange={(e) => setAdjustExplanation(e.target.value)}
                              placeholder="Explain why the approved quantity was adjusted..."
                              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-surface px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                            />
                          </div>

                          <div className="sm:col-span-2 lg:col-span-3">
                            <button
                              type="button"
                              onClick={() => void handleSaveAdjustment(item)}
                              disabled={submittingAdjust}
                              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                            >
                              {submittingAdjust ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                                  <span>Saving...</span>
                                </>
                              ) : (
                                <span>Save Adjustment</span>
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Approve / Reject Review Form */}
            <section className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="h-5 w-5 text-rw-accent shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="font-heading text-base sm:text-lg font-semibold text-rw-text">
                    Administrator Review Decision
                  </h3>
                  <p className="text-xs sm:text-sm text-rw-text-secondary">
                    A written reason is required for both approval and rejection and is permanently recorded in the audit log.
                  </p>
                </div>
              </div>

              {reviewError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3.5 flex items-start gap-2.5 text-sm text-red-800 dark:text-red-200"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{reviewError}</p>
                </div>
              )}

              {reviewSuccess && (
                <div
                  role="status"
                  className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 flex items-start gap-2.5 text-sm text-emerald-800 dark:text-emerald-200"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{reviewSuccess}</p>
                </div>
              )}

              {canReview ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="admin-review-reason" className="block text-sm font-medium text-rw-text">
                      Decision Reason (Required)
                    </label>
                    <textarea
                      id="admin-review-reason"
                      rows={3}
                      maxLength={500}
                      value={reviewReason}
                      onChange={(e) => setReviewReason(e.target.value)}
                      placeholder="Provide the verification or coordination rationale for approving or rejecting this request..."
                      className="w-full rounded-lg border border-rw-border bg-rw-bg p-3.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void handleDecision('approved')}
                      disabled={submittingDecision !== null}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-5 text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                    >
                      {submittingDecision === 'approved' ? (
                        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>Approve Request</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDecision('rejected')}
                      disabled={submittingDecision !== null}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-5 text-sm font-semibold text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950 disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                    >
                      {submittingDecision === 'rejected' ? (
                        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>Reject Request</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-rw-text-secondary">
                  This request is currently marked as{' '}
                  <span className="font-semibold text-rw-text">
                    {REQUEST_STATUS_LABELS[detailRequest.request_status]}
                  </span>
                  . Further approval or rejection actions are closed.
                </p>
              )}
            </section>

            {/* Audit Trail */}
            <section className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-rw-accent shrink-0" aria-hidden="true" />
                <h3 className="font-heading text-base sm:text-lg font-semibold text-rw-text">
                  Audit Trail ({auditLogs.length})
                </h3>
              </div>

              {auditLogs.length === 0 ? (
                <p className="text-sm text-rw-text-secondary">
                  No review actions or quantity adjustments have been recorded for this request yet.
                </p>
              ) : (
                <ol className="divide-y divide-rw-border">
                  {auditLogs.map((entry) => {
                    const reasonText =
                      typeof entry.metadata?.reason === 'string'
                        ? entry.metadata.reason
                        : typeof entry.metadata?.explanation === 'string'
                          ? entry.metadata.explanation
                          : null;
                    const hasQtyDiff =
                      typeof entry.metadata?.previous_approved_quantity === 'number' &&
                      typeof entry.metadata?.new_approved_quantity === 'number';
                    return (
                      <li key={entry.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-rw-text">
                            {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                            <span className="font-normal text-rw-text-secondary">
                              {' '}
                              · {entry.actor_name ?? 'Administrator'}
                            </span>
                          </p>
                          <span className="text-xs text-rw-text-secondary">
                            {formatDateTime(entry.created_at)}
                          </span>
                        </div>
                        {hasQtyDiff && (
                          <p className="text-xs font-mono tabular-nums text-rw-accent">
                            Approved quantity changed from{' '}
                            {String(entry.metadata.previous_approved_quantity)} to{' '}
                            {String(entry.metadata.new_approved_quantity)}
                          </p>
                        )}
                        {reasonText && (
                          <p className="text-rw-text-secondary break-words">{reasonText}</p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        )}
      </div>
    );
  }

  // LIST VIEW
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-5">
        <div>
          <p className="text-xs font-medium text-rw-highlight">Coordinator Review Queue</p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text mt-1">
            Beneficiary Relief Requests
          </h2>
        </div>

        <button
          type="button"
          onClick={() => void loadRequests()}
          disabled={loadingList}
          className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-4 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
        >
          <RefreshCw
            className={`h-4 w-4 shrink-0 ${loadingList ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filters bar */}
      <div className="rounded-xl border border-rw-border bg-rw-surface p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
        <div className="sm:col-span-2 lg:col-span-6 relative">
          <label htmlFor="admin-req-search" className="sr-only">
            Search requests
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-rw-text-secondary"
            aria-hidden="true"
          />
          <input
            id="admin-req-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by REQ code, beneficiary, or address..."
            className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg pl-10 pr-3.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
          />
        </div>

        <div className="lg:col-span-3">
          <label htmlFor="admin-req-status" className="sr-only">
            Filter by status
          </label>
          <select
            id="admin-req-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReliefRequestStatus | 'all')}
            className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
          >
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3">
          <label htmlFor="admin-req-priority" className="sr-only">
            Filter by priority
          </label>
          <select
            id="admin-req-priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as ReliefRequestPriority | 'all')}
            className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
          >
            {PRIORITY_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {listError && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-200"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{listError}</p>
        </div>
      )}

      {loadingList ? (
        <div className="rounded-xl border border-rw-border bg-rw-surface p-8 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
          <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
          <span>Loading relief requests...</span>
        </div>
      ) : listError && requests.length === 0 ? null : requests.length === 0 ? (
        <div className="rounded-xl border border-rw-border bg-rw-surface p-8 text-center space-y-1.5">
          <p className="font-heading text-base font-semibold text-rw-text">
            No relief requests match the current filters
          </p>
          <p className="text-sm text-rw-text-secondary">
            Adjust the status, priority, or search filters to view other submitted requests.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-rw-border bg-rw-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-rw-border bg-rw-surface-secondary/60 text-xs uppercase tracking-wide text-rw-text-secondary">
                  <th className="py-3 px-4 font-semibold">Request</th>
                  <th className="py-3 px-4 font-semibold">Beneficiary</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Priority</th>
                  <th className="py-3 px-4 font-semibold text-right">Household</th>
                  <th className="py-3 px-4 font-semibold text-right">Submitted</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rw-border">
                {requests.map((req) => (
                  <tr key={req.id} className="hover:bg-rw-surface-secondary/30">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <p className="font-mono tabular-nums font-bold text-rw-text">
                        {req.request_code}
                      </p>
                      <p className="text-xs text-rw-text-secondary tabular-nums">
                        {req.items.length} {req.items.length === 1 ? 'item' : 'items'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-rw-text">
                        {req.household_summary?.contact_name || req.beneficiary_name || '—'}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-rw-text-secondary">
                        {req.beneficiary_code || '—'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${getStatusToneClass(req.request_status)}`}
                      >
                        <StatusIcon status={req.request_status} />
                        <span>{REQUEST_STATUS_LABELS[req.request_status]}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={getPriorityToneClass(req.priority)}>
                        {REQUEST_PRIORITY_LABELS[req.priority]}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-rw-text">
                      {req.family_size}
                    </td>
                    <td className="py-3.5 px-4 text-right text-xs text-rw-text-secondary whitespace-nowrap">
                      {formatDateTime(req.submitted_at)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDetail(req.id)}
                        className="min-h-[44px] inline-flex items-center justify-center rounded-lg border border-rw-border bg-rw-surface-secondary px-4 text-sm sm:text-xs font-semibold text-rw-text hover:bg-rw-accent hover:text-white hover:border-rw-accent cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
