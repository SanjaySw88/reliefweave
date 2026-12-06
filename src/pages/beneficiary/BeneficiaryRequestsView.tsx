import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPlus,
  Clock,
  FileText,
  Loader2,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchActiveResources,
  fetchBeneficiaryRequests,
  submitBeneficiaryRequest,
} from '../../services/stage3/stage3Service';
import type {
  ReliefRequestPriority,
  ReliefRequestStatus,
  ReliefRequestView,
  ResourceCatalogItem,
} from '../../types/stage3';
import { sanitizeFieldErrors, toErrorMessage } from '../../utils/errorMessage';
import {
  formatDateTime,
  generateIdempotencyKey,
  getPriorityToneClass,
  getStatusToneClass,
  REQUEST_PRIORITY_LABELS,
  REQUEST_STATUS_LABELS,
} from '../../utils/stage3Formatting';
import { reliefRequestSubmissionSchema } from '../../utils/stage3Validation';

type ActiveTab = 'list' | 'new';
type WizardStep = 1 | 2 | 3 | 4;

interface FormDraft {
  contactName: string;
  contactPhone: string;
  address: string;
  priority: ReliefRequestPriority;
  familySize: number;
  infantsCount: number;
  elderlyCount: number;
  specialNeeds: string;
  additionalNotes: string;
  quantities: Record<string, number>;
}

const WIZARD_STEPS: ReadonlyArray<{ step: WizardStep; title: string; shortTitle: string }> = [
  { step: 1, title: 'Personal Details', shortTitle: 'Personal' },
  { step: 2, title: 'Household Details', shortTitle: 'Household' },
  { step: 3, title: 'Relief Requirements', shortTitle: 'Supplies' },
  { step: 4, title: 'Review & Submit', shortTitle: 'Review' },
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

export function BeneficiaryRequestsView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const defaultAddress = useMemo(() => {
    const rec = state.beneficiaryRecord;
    if (!rec) {
      return '';
    }
    return [rec.address, rec.city, rec.state, rec.postal_code].filter(Boolean).join(', ');
  }, [state.beneficiaryRecord]);

  const buildInitialDraft = useCallback(
    (): FormDraft => ({
      contactName: state.profile?.full_name ?? '',
      contactPhone: state.profile?.phone ?? '',
      address: defaultAddress,
      priority: 'standard',
      familySize: 1,
      infantsCount: 0,
      elderlyCount: 0,
      specialNeeds: '',
      additionalNotes: '',
      quantities: {},
    }),
    [state.profile?.full_name, state.profile?.phone, defaultAddress]
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('list');
  const [requests, setRequests] = useState<ReliefRequestView[]>([]);
  const [beneficiaryCode, setBeneficiaryCode] = useState<string>(
    state.beneficiaryRecord?.beneficiary_code ?? ''
  );
  const [resources, setResources] = useState<ResourceCatalogItem[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [loadingResources, setLoadingResources] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [expandedRequestIds, setExpandedRequestIds] = useState<Record<string, boolean>>({});

  // Multi-step form state
  const [step, setStep] = useState<WizardStep>(1);
  const [draft, setDraft] = useState<FormDraft>(buildInitialDraft);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const [stepError, setStepError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    requestCode: string;
    submittedAt: string;
  } | null>(null);

  const loadRequests = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    setLoadingList(true);
    setListError(null);
    const result = await fetchBeneficiaryRequests(accessToken);
    if (result.error || !result.data) {
      setListError(toErrorMessage(result.error, 'Unable to load your relief requests.'));
    } else {
      setRequests(result.data.requests);
      if (result.data.beneficiaryCode) {
        setBeneficiaryCode(result.data.beneficiaryCode);
      }
    }
    setLoadingList(false);
  }, [accessToken]);

  const loadResources = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    setLoadingResources(true);
    setResourceError(null);
    const result = await fetchActiveResources(accessToken);
    if (result.error || !result.data) {
      setResourceError(toErrorMessage(result.error, 'Unable to load the relief supply catalogue.'));
    } else {
      setResources(result.data.resources);
    }
    setLoadingResources(false);
  }, [accessToken]);

  useEffect(() => {
    void loadRequests();
    void loadResources();
  }, [loadRequests, loadResources]);

  const selectedItems = useMemo(
    () =>
      resources
        .map((resource) => ({
          resource,
          quantity: draft.quantities[resource.id] ?? 0,
        }))
        .filter((entry) => entry.quantity > 0),
    [resources, draft.quantities]
  );

  const toggleExpanded = (id: string) => {
    setExpandedRequestIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const updateResourceQuantity = (resourceId: string, nextValue: number) => {
    const safeValue = Number.isFinite(nextValue) ? Math.max(0, Math.min(10000, Math.floor(nextValue))) : 0;
    setDraft((prev) => ({
      ...prev,
      quantities: {
        ...prev.quantities,
        [resourceId]: safeValue,
      },
    }));
    setStepError(null);
    setFieldErrors((prev) => {
      if (!prev.items) {
        return prev;
      }
      const next = { ...prev };
      delete next.items;
      return next;
    });
  };

  const validateCurrentStep = (targetStep: WizardStep): boolean => {
    const errors: Record<string, string> = {};

    if (targetStep === 1) {
      if (draft.contactName.trim().length < 2) {
        errors.contactName = 'Full name must be at least 2 characters.';
      }
      if (!/^[+]?[0-9\s().-]{7,20}$/.test(draft.contactPhone.trim())) {
        errors.contactPhone = 'Please enter a valid contact phone number (7–20 digits).';
      }
      if (draft.address.trim().length < 5) {
        errors.address = 'Please enter a complete delivery address (at least 5 characters).';
      }
    }

    if (targetStep === 2) {
      if (!Number.isInteger(draft.familySize) || draft.familySize < 1 || draft.familySize > 50) {
        errors.familySize = 'Family size must be a whole number between 1 and 50.';
      }
      if (!Number.isInteger(draft.infantsCount) || draft.infantsCount < 0 || draft.infantsCount > 25) {
        errors.infantsCount = 'Infants count must be between 0 and 25.';
      }
      if (!Number.isInteger(draft.elderlyCount) || draft.elderlyCount < 0 || draft.elderlyCount > 25) {
        errors.elderlyCount = 'Elderly count must be between 0 and 25.';
      }
      if (draft.infantsCount + draft.elderlyCount > draft.familySize) {
        errors.familySize = 'Total infants and elderly members cannot exceed family size.';
      }
    }

    if (targetStep === 3) {
      if (selectedItems.length === 0) {
        errors.items = 'Select at least one relief item with quantity of 1 or more.';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setStepError(Object.values(errors)[0]);
      return false;
    }

    setFieldErrors({});
    setStepError(null);
    return true;
  };

  const handleNextStep = () => {
    if (!validateCurrentStep(step)) {
      return;
    }
    setStep((prev) => (prev < 4 ? ((prev + 1) as WizardStep) : prev));
  };

  const handlePreviousStep = () => {
    setStepError(null);
    setStep((prev) => (prev > 1 ? ((prev - 1) as WizardStep) : prev));
  };

  const startFreshRequest = () => {
    setDraft(buildInitialDraft());
    setIdempotencyKey(generateIdempotencyKey());
    setStep(1);
    setStepError(null);
    setFieldErrors({});
    setSubmittedConfirmation(null);
    setActiveTab('new');
  };

  const handleSubmitRequest = async () => {
    if (!accessToken || submitting) {
      return;
    }

    const payload = {
      idempotencyKey,
      contactName: draft.contactName.trim(),
      contactPhone: draft.contactPhone.trim(),
      address: draft.address.trim(),
      priority: draft.priority,
      familySize: draft.familySize,
      infantsCount: draft.infantsCount,
      elderlyCount: draft.elderlyCount,
      specialNeeds: draft.specialNeeds.trim() || undefined,
      additionalNotes: draft.additionalNotes.trim() || undefined,
      items: selectedItems.map((entry) => ({
        resourceId: entry.resource.id,
        requestedQuantity: entry.quantity,
      })),
    };

    const parsed = reliefRequestSubmissionSchema.safeParse(payload);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setStepError(parsed.error.issues[0]?.message ?? 'Please review the highlighted fields.');
      return;
    }

    setSubmitting(true);
    setStepError(null);
    setFieldErrors({});

    const result = await submitBeneficiaryRequest(accessToken, parsed.data);
    setSubmitting(false);

    if (result.error || !result.data) {
      const safeFields = sanitizeFieldErrors(result.fieldErrors);
      if (safeFields) {
        setFieldErrors(safeFields);
      }
      setStepError(
        result.status === 409
          ? 'This relief request has already been submitted. Check My Requests to view its status.'
          : toErrorMessage(result.error, 'Unable to submit your relief request. Please try again.')
      );
      return;
    }

    setSubmittedConfirmation({
      requestCode: result.data.request.request_code,
      submittedAt: result.data.request.submitted_at,
    });
    void loadRequests();
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-5">
        <div className="min-w-0">
          <p className="text-xs font-medium text-rw-text-secondary">
            Beneficiary ID:{' '}
            <span className="font-mono tabular-nums font-semibold text-rw-text">
              {beneficiaryCode || state.beneficiaryRecord?.beneficiary_code || 'Pending'}
            </span>
          </p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text mt-1">
            Household Relief Requests
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Relief request views"
            className="grid grid-cols-1 sm:inline-flex rounded-lg border border-rw-border bg-rw-surface-secondary p-1 gap-1 sm:gap-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'list'}
              onClick={() => setActiveTab('list')}
              className={`min-h-[44px] rounded-md px-3.5 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                activeTab === 'list'
                  ? 'bg-rw-surface text-rw-text border border-rw-border'
                  : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
              }`}
            >
              My Requests ({requests.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'new'}
              onClick={() => {
                if (submittedConfirmation) {
                  startFreshRequest();
                } else {
                  setActiveTab('new');
                }
              }}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                activeTab === 'new'
                  ? 'bg-rw-accent text-white border border-rw-accent'
                  : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
              }`}
            >
              <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>New Request</span>
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: MY REQUESTS LIST */}
      {activeTab === 'list' && (
        <section className="space-y-4" aria-label="Submitted relief requests">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Track the review status and approved supplies for requests submitted by your household.
            </p>
            <button
              type="button"
              onClick={() => void loadRequests()}
              disabled={loadingList}
              className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-3.5 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              <RefreshCw
                className={`h-4 w-4 shrink-0 ${loadingList ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>

          {listError && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-200"
            >
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">Could not load relief requests</p>
                <p className="mt-0.5">{listError}</p>
              </div>
            </div>
          )}

          {loadingList && (
            <div className="rounded-xl border border-rw-border bg-rw-surface p-8 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
              <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
              <span>Loading your relief requests...</span>
            </div>
          )}

          {!loadingList && !listError && requests.length === 0 && (
            <div className="rounded-xl border border-rw-border bg-rw-surface p-8 sm:p-10 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-rw-surface-secondary border border-rw-border text-rw-accent">
                <FileText className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="font-heading text-lg font-semibold text-rw-text">
                  No relief requests submitted yet
                </h3>
                <p className="text-sm text-rw-text-secondary">
                  Submit a household relief request to specify your family details and the essential supplies you need.
                </p>
              </div>
              <button
                type="button"
                onClick={startFreshRequest}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-5 text-sm font-semibold text-white hover:bg-rw-accent-hover cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
              >
                <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Start a Relief Request</span>
              </button>
            </div>
          )}

          {!loadingList && requests.length > 0 && (
            <div className="space-y-4">
              {requests.map((request) => {
                const isExpanded = Boolean(expandedRequestIds[request.id]);
                const summary = request.household_summary ?? {};
                return (
                  <article
                    key={request.id}
                    className="rounded-xl border border-rw-border bg-rw-surface overflow-hidden"
                  >
                    <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                          <span className="font-mono tabular-nums font-bold text-rw-text">
                            {request.request_code}
                          </span>
                          <span className="text-rw-text-secondary" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${getStatusToneClass(request.request_status)}`}
                          >
                            <StatusIcon status={request.request_status} />
                            <span>{REQUEST_STATUS_LABELS[request.request_status]}</span>
                          </span>
                          <span className="text-rw-text-secondary" aria-hidden="true">
                            ·
                          </span>
                          <span className={getPriorityToneClass(request.priority)}>
                            {REQUEST_PRIORITY_LABELS[request.priority]} priority
                          </span>
                        </div>

                        <p className="text-sm text-rw-text-secondary break-words">
                          {request.address}
                        </p>

                        <p className="text-xs text-rw-text-secondary tabular-nums">
                          Submitted {formatDateTime(request.submitted_at)} · Household of{' '}
                          {request.family_size} · {request.items.length}{' '}
                          {request.items.length === 1 ? 'item' : 'items'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleExpanded(request.id)}
                        aria-expanded={isExpanded}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-rw-border bg-rw-surface-secondary px-3.5 text-sm font-medium text-rw-text hover:bg-rw-bg cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                      >
                        <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {request.review_reason && (
                      <div className="px-5 sm:px-6 pb-4">
                        <div className="rounded-lg border border-rw-border bg-rw-surface-secondary/70 p-3.5 text-sm">
                          <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                            Coordinator Review Note
                            {request.reviewed_at ? ` · ${formatDateTime(request.reviewed_at)}` : ''}
                          </p>
                          <p className="mt-1 text-rw-text break-words">{request.review_reason}</p>
                        </div>
                      </div>
                    )}

                    {isExpanded && (
                      <div className="border-t border-rw-border bg-rw-bg/40 p-4 sm:p-6 space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-base sm:text-sm">
                          <div>
                            <p className="text-xs text-rw-text-secondary">Contact Person</p>
                            <p className="font-medium text-rw-text mt-0.5 break-words">
                              {summary.contact_name || state.profile?.full_name || '—'}
                            </p>
                            {summary.contact_phone && (
                              <p className="text-xs text-rw-text-secondary tabular-nums mt-0.5">
                                {summary.contact_phone}
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="text-xs text-rw-text-secondary">Household Breakdown</p>
                            <p className="font-medium text-rw-text tabular-nums mt-0.5">
                              {request.family_size} total · {summary.infants_count ?? 0} infants ·{' '}
                              {summary.elderly_count ?? 0} elderly
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-rw-text-secondary">Special Needs</p>
                            <p className="font-medium text-rw-text mt-0.5 break-words">
                              {summary.special_needs || 'None noted'}
                            </p>
                          </div>
                        </div>

                        {request.additional_notes && (
                          <div className="text-sm">
                            <p className="text-xs text-rw-text-secondary">Additional Notes</p>
                            <p className="text-rw-text mt-0.5 break-words">
                              {request.additional_notes}
                            </p>
                          </div>
                        )}

                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm border-collapse">
                            <thead>
                              <tr className="border-b border-rw-border text-xs uppercase tracking-wide text-rw-text-secondary">
                                <th className="py-2.5 pr-4 font-semibold">Resource</th>
                                <th className="py-2.5 px-3 font-semibold text-right">Requested</th>
                                <th className="py-2.5 pl-3 font-semibold text-right">Approved</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-rw-border">
                              {request.items.map((item) => (
                                <tr key={item.id}>
                                  <td className="py-2.5 pr-4">
                                    <p className="font-medium text-rw-text">{item.resource_name}</p>
                                    <p className="text-xs text-rw-text-secondary">{item.unit}</p>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rw-text">
                                    {item.requested_quantity}
                                  </td>
                                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-rw-text">
                                    {item.approved_quantity}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: MULTI-STEP RELIEF REQUEST WIZARD */}
      {activeTab === 'new' && (
        <section
          aria-label="New relief request form"
          className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 lg:p-8 space-y-6"
        >
          {submittedConfirmation ? (
            <div className="py-6 text-center space-y-5 max-w-lg mx-auto">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  Request Submitted
                </p>
                <h3 className="font-heading text-2xl font-bold text-rw-text font-mono tabular-nums">
                  {submittedConfirmation.requestCode}
                </h3>
                <p className="text-base sm:text-sm text-rw-text-secondary leading-relaxed">
                  Your relief request has been logged on{' '}
                  {formatDateTime(submittedConfirmation.submittedAt)} and queued for administrator
                  review.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('list')}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-5 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                >
                  <span>View My Requests</span>
                </button>
                <button
                  type="button"
                  onClick={startFreshRequest}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-5 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                >
                  <span>Start Another Request</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Stepper */}
              <nav aria-label="Request form progress" className="border-b border-rw-border pb-5">
                <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {WIZARD_STEPS.map((item) => {
                    const isCurrent = step === item.step;
                    const isCompleted = step > item.step;
                    return (
                      <li
                        key={item.step}
                        aria-current={isCurrent ? 'step' : undefined}
                        className={`rounded-lg border px-3 py-2.5 text-base sm:text-sm ${
                          isCurrent
                            ? 'border-rw-accent bg-rw-surface-secondary text-rw-text'
                            : isCompleted
                              ? 'border-rw-border bg-rw-bg/50 text-rw-text'
                              : 'border-rw-border bg-transparent text-rw-text-secondary'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums ${
                              isCurrent
                                ? 'bg-rw-accent text-white'
                                : isCompleted
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-rw-surface-secondary text-rw-text-secondary border border-rw-border'
                            }`}
                          >
                            {item.step}
                          </span>
                          <span className="font-medium truncate">
                            {item.title}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </nav>

              {stepError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-200"
                >
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{stepError}</p>
                </div>
              )}

              {/* STEP 1: PERSONAL DETAILS */}
              {step === 1 && (
                <div className="space-y-5">
                  <div>
                    <h3 className="font-heading text-lg font-semibold text-rw-text">
                      Step 1: Personal & Delivery Details
                    </h3>
                    <p className="text-sm text-rw-text-secondary mt-0.5">
                      Confirm the contact person and address where relief supplies are needed.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="req-contact-name" className="block text-sm font-medium text-rw-text">
                        Contact Full Name
                      </label>
                      <input
                        id="req-contact-name"
                        type="text"
                        value={draft.contactName}
                        onChange={(e) => setDraft((prev) => ({ ...prev, contactName: e.target.value }))}
                        className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                        required
                      />
                      {fieldErrors.contactName && (
                        <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.contactName}</p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="req-contact-phone" className="block text-sm font-medium text-rw-text">
                        Contact Phone Number
                      </label>
                      <input
                        id="req-contact-phone"
                        type="tel"
                        value={draft.contactPhone}
                        onChange={(e) => setDraft((prev) => ({ ...prev, contactPhone: e.target.value }))}
                        placeholder="+1 555 010 2020"
                        className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                        required
                      />
                      {fieldErrors.contactPhone && (
                        <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.contactPhone}</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="req-address" className="block text-sm font-medium text-rw-text">
                      Delivery or Shelter Address
                    </label>
                    <textarea
                      id="req-address"
                      rows={3}
                      value={draft.address}
                      onChange={(e) => setDraft((prev) => ({ ...prev, address: e.target.value }))}
                      placeholder="Street address, landmark, city, state, postal code"
                      className="w-full rounded-lg border border-rw-border bg-rw-bg p-3.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                      required
                    />
                    {fieldErrors.address && (
                      <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.address}</p>
                    )}
                  </div>

                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium text-rw-text">Urgency Level</legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(['standard', 'urgent'] as const).map((option) => {
                        const selected = draft.priority === option;
                        return (
                          <label
                            key={option}
                            className={`flex items-start gap-3 rounded-lg border p-4 cursor-pointer ${
                              selected
                                ? 'border-rw-accent bg-rw-surface-secondary'
                                : 'border-rw-border bg-rw-bg/40 hover:bg-rw-surface-secondary/50'
                            }`}
                          >
                            <input
                              type="radio"
                              name="request-priority"
                              value={option}
                              checked={selected}
                              onChange={() => setDraft((prev) => ({ ...prev, priority: option }))}
                              className="mt-1 h-4 w-4 accent-rw-accent"
                            />
                            <div>
                              <p className="text-sm font-semibold text-rw-text">
                                {option === 'urgent' ? 'Urgent Need' : 'Standard Relief'}
                              </p>
                              <p className="text-xs text-rw-text-secondary mt-0.5">
                                {option === 'urgent'
                                  ? 'Immediate essentials shortage affecting infants, elderly, or vulnerable household members.'
                                  : 'Essential household relief supplies needed within the standard coordination window.'}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                </div>
              )}

              {/* STEP 2: HOUSEHOLD DETAILS */}
              {step === 2 && (
                <div className="space-y-5">
                  <div>
                    <h3 className="font-heading text-lg font-semibold text-rw-text">
                      Step 2: Household Composition
                    </h3>
                    <p className="text-sm text-rw-text-secondary mt-0.5">
                      Share your household counts so coordinators can assess quantities accurately.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="req-family-size" className="block text-sm font-medium text-rw-text">
                        Total Family Size
                      </label>
                      <input
                        id="req-family-size"
                        type="number"
                        min={1}
                        max={50}
                        step={1}
                        value={draft.familySize}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            familySize: Math.max(0, Number.parseInt(e.target.value || '0', 10)),
                          }))
                        }
                        className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3.5 text-base sm:text-sm font-mono tabular-nums text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                        required
                      />
                      {fieldErrors.familySize && (
                        <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.familySize}</p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="req-infants-count" className="block text-sm font-medium text-rw-text">
                        Infants (Under 2 yrs)
                      </label>
                      <input
                        id="req-infants-count"
                        type="number"
                        min={0}
                        max={25}
                        step={1}
                        value={draft.infantsCount}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            infantsCount: Math.max(0, Number.parseInt(e.target.value || '0', 10)),
                          }))
                        }
                        className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3.5 text-base sm:text-sm font-mono tabular-nums text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                      />
                      {fieldErrors.infantsCount && (
                        <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.infantsCount}</p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="req-elderly-count" className="block text-sm font-medium text-rw-text">
                        Elderly (65+ yrs)
                      </label>
                      <input
                        id="req-elderly-count"
                        type="number"
                        min={0}
                        max={25}
                        step={1}
                        value={draft.elderlyCount}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            elderlyCount: Math.max(0, Number.parseInt(e.target.value || '0', 10)),
                          }))
                        }
                        className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3.5 text-base sm:text-sm font-mono tabular-nums text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                      />
                      {fieldErrors.elderlyCount && (
                        <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.elderlyCount}</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="req-special-needs" className="block text-sm font-medium text-rw-text">
                      Special Needs or Dietary Considerations (Optional)
                    </label>
                    <textarea
                      id="req-special-needs"
                      rows={3}
                      maxLength={500}
                      value={draft.specialNeeds}
                      onChange={(e) => setDraft((prev) => ({ ...prev, specialNeeds: e.target.value }))}
                      placeholder="e.g., lactose-free infant formula, mobility assistance, chronic care hygiene needs"
                      className="w-full rounded-lg border border-rw-border bg-rw-bg p-3.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                    />
                    <p className="text-xs text-rw-text-secondary">
                      Share only relief-relevant needs. Do not include sensitive medical ID numbers.
                    </p>
                  </div>
                </div>
              )}

              {/* STEP 3: RELIEF REQUIREMENTS */}
              {step === 3 && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="font-heading text-lg font-semibold text-rw-text">
                        Step 3: Relief Supply Requirements
                      </h3>
                      <p className="text-sm text-rw-text-secondary mt-0.5">
                        Specify quantities for each essential resource your household requires.
                      </p>
                    </div>
                    <p className="text-sm font-medium text-rw-accent tabular-nums whitespace-nowrap">
                      {selectedItems.length} {selectedItems.length === 1 ? 'item' : 'items'} selected
                    </p>
                  </div>

                  {resourceError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200 flex items-center justify-between gap-3"
                    >
                      <span>{resourceError}</span>
                      <button
                        type="button"
                        onClick={() => void loadResources()}
                        className="min-h-[44px] rounded-md border border-current px-3.5 text-sm sm:text-xs font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {loadingResources ? (
                    <div className="p-8 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
                      <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
                      <span>Loading relief resources...</span>
                    </div>
                  ) : resourceError && resources.length === 0 ? null : resources.length === 0 ? (
                    <div className="rounded-xl border border-rw-border bg-rw-bg p-6 text-center text-sm text-rw-text-secondary">
                      No relief supplies are currently listed in the catalogue.
                    </div>
                  ) : (
                    <div className="divide-y divide-rw-border rounded-xl border border-rw-border overflow-hidden">
                      {resources.map((resource) => {
                        const qty = draft.quantities[resource.id] ?? 0;
                        return (
                          <div
                            key={resource.id}
                            className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
                              qty > 0 ? 'bg-rw-surface-secondary/50' : 'bg-rw-surface'
                            }`}
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <Package className="h-4 w-4 text-rw-accent shrink-0" aria-hidden="true" />
                                <p className="font-semibold text-rw-text">{resource.resource_name}</p>
                                <span className="text-xs text-rw-text-secondary">
                                  · {resource.unit}
                                </span>
                              </div>
                              {resource.description && (
                                <p className="text-xs sm:text-sm text-rw-text-secondary leading-relaxed">
                                  {resource.description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                aria-label={`Decrease ${resource.resource_name}`}
                                onClick={() => updateResourceQuantity(resource.id, qty - 1)}
                                disabled={qty <= 0}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-rw-border bg-rw-surface text-rw-text hover:bg-rw-surface-secondary disabled:opacity-40 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                              >
                                <Minus className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                max={10000}
                                step={1}
                                aria-label={`${resource.resource_name} quantity in ${resource.unit}`}
                                value={qty}
                                onChange={(e) =>
                                  updateResourceQuantity(
                                    resource.id,
                                    Number.parseInt(e.target.value || '0', 10)
                                  )
                                }
                                className="h-11 w-20 rounded-lg border border-rw-border bg-rw-bg px-2 text-center font-mono tabular-nums text-base sm:text-sm font-semibold text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                              />
                              <button
                                type="button"
                                aria-label={`Increase ${resource.resource_name}`}
                                onClick={() => updateResourceQuantity(resource.id, qty + 1)}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-rw-border bg-rw-surface text-rw-text hover:bg-rw-surface-secondary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4: REVIEW & SUBMIT */}
              {step === 4 && (
                <div className="space-y-6">
                  <div>
                    <h3 className="font-heading text-lg font-semibold text-rw-text">
                      Step 4: Review & Submit Request
                    </h3>
                    <p className="text-base sm:text-sm text-rw-text-secondary mt-0.5">
                      Verify every detail before submitting your request for coordinator review.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="rounded-lg border border-rw-border bg-rw-bg/50 p-4 space-y-2 text-base sm:text-sm">
                      <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                        Personal & Delivery
                      </p>
                      <p className="font-semibold text-rw-text">{draft.contactName}</p>
                      <p className="text-rw-text-secondary tabular-nums">{draft.contactPhone}</p>
                      <p className="text-rw-text break-words">{draft.address}</p>
                      <p className={`text-xs ${getPriorityToneClass(draft.priority)}`}>
                        {REQUEST_PRIORITY_LABELS[draft.priority]} priority
                      </p>
                    </div>

                    <div className="rounded-lg border border-rw-border bg-rw-bg/50 p-4 space-y-2 text-base sm:text-sm">
                      <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                        Household Summary
                      </p>
                      <p className="font-semibold text-rw-text tabular-nums">
                        {draft.familySize} {draft.familySize === 1 ? 'person' : 'people'} total
                      </p>
                      <p className="text-rw-text-secondary tabular-nums">
                        Infants: {draft.infantsCount} · Elderly: {draft.elderlyCount}
                      </p>
                      <p className="text-rw-text break-words">
                        Special needs: {draft.specialNeeds.trim() || 'None noted'}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-rw-border overflow-hidden">
                    <div className="bg-rw-surface-secondary/70 px-4 py-2.5 border-b border-rw-border">
                      <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                        Requested Supplies ({selectedItems.length})
                      </p>
                    </div>
                    <ul className="divide-y divide-rw-border">
                      {selectedItems.map(({ resource, quantity }) => (
                        <li
                          key={resource.id}
                          className="px-4 py-3 flex items-center justify-between gap-4 text-base sm:text-sm"
                        >
                          <span className="font-medium text-rw-text">{resource.resource_name}</span>
                          <span className="font-mono tabular-nums font-semibold text-rw-text">
                            {quantity} {resource.unit}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="req-additional-notes" className="block text-sm font-medium text-rw-text">
                      Additional Delivery Instructions (Optional)
                    </label>
                    <textarea
                      id="req-additional-notes"
                      rows={3}
                      maxLength={1000}
                      value={draft.additionalNotes}
                      onChange={(e) => setDraft((prev) => ({ ...prev, additionalNotes: e.target.value }))}
                      placeholder="Gate codes, shelter block, best daytime hours for outreach..."
                      className="w-full rounded-lg border border-rw-border bg-rw-bg p-3.5 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                    />
                  </div>
                </div>
              )}

              {/* Footer navigation buttons */}
              <div className="pt-5 border-t border-rw-border flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  {step > 1 ? (
                    <button
                      type="button"
                      onClick={handlePreviousStep}
                      disabled={submitting}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-4 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                    >
                      <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Back</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('list')}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center rounded-lg border border-rw-border bg-rw-surface px-4 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                <div>
                  {step < 4 ? (
                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-5 text-sm font-semibold text-white hover:bg-rw-accent-hover cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                    >
                      <span>Continue</span>
                      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSubmitRequest()}
                      disabled={submitting}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-6 text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                          <span>Submitting Request...</span>
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Submit Relief Request</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
