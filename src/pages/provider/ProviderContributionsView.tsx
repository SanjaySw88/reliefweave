import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  confirmLeadProviderReceipt,
  confirmProviderHandover,
  fetchProviderContributions,
} from '../../services/stage4/stage4Service';
import type { OrderStatus, StockTransferView, TransferStatus } from '../../types/stage4';
import { toErrorMessage } from '../../utils/errorMessage';
import { formatDateTime } from '../../utils/stage3Formatting';

type ContributionTab = 'outgoing' | 'incoming';

const TRANSFER_LABELS: Record<TransferStatus, string> = {
  pending: 'Awaiting Handover',
  in_transit: 'In Transit — Awaiting Lead Receipt',
  completed: 'Completed (Received)',
  cancelled: 'Cancelled',
};

const ORDER_LABELS: Record<OrderStatus, string> = {
  created: 'Awaiting Admin Approval',
  awaiting_collection: 'Approved — Awaiting Handover',
  collecting: 'Collecting (Partial Handover)',
  ready_for_dispatch: 'Ready for Dispatch',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function ProviderContributionsView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [activeTab, setActiveTab] = useState<ContributionTab>('outgoing');
  const [providerCode, setProviderCode] = useState<string>(
    state.providerRecord?.provider_code ?? ''
  );
  const [outgoingHandovers, setOutgoingHandovers] = useState<StockTransferView[]>([]);
  const [incomingReceipts, setIncomingReceipts] = useState<StockTransferView[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [busyTransferId, setBusyTransferId] = useState<string | null>(null);
  const [notesByTransfer, setNotesByTransfer] = useState<Record<string, string>>({});

  const loadContributions = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    setLoading(true);
    setErrorMessage(null);

    const result = await fetchProviderContributions(accessToken);
    if (result.error || !result.data) {
      setErrorMessage(
        toErrorMessage(result.error, 'Unable to load your handovers and receipts.')
      );
    } else {
      setProviderCode(result.data.providerCode);
      setOutgoingHandovers(result.data.outgoingHandovers);
      setIncomingReceipts(result.data.incomingReceipts);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadContributions();
  }, [loadContributions]);

  const handleConfirmHandover = async (transfer: StockTransferView) => {
    if (!accessToken || busyTransferId) {
      return;
    }
    setBusyTransferId(transfer.id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    const result = await confirmProviderHandover(accessToken, {
      transferId: transfer.id,
      notes: notesByTransfer[transfer.id]?.trim() || undefined,
    });
    setBusyTransferId(null);

    if (result.error || !result.data) {
      setErrorMessage(toErrorMessage(result.error, 'Unable to confirm handover.'));
      return;
    }

    setFeedbackMessage(
      `Handover confirmed for ${transfer.transfer_code}. Logged handover_out transaction and notified lead provider for receipt.`
    );
    await loadContributions();
  };

  const handleConfirmReceipt = async (transfer: StockTransferView) => {
    if (!accessToken || busyTransferId) {
      return;
    }
    setBusyTransferId(transfer.id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    const result = await confirmLeadProviderReceipt(accessToken, {
      transferId: transfer.id,
      notes: notesByTransfer[transfer.id]?.trim() || undefined,
    });
    setBusyTransferId(null);

    if (result.error || !result.data) {
      setErrorMessage(toErrorMessage(result.error, 'Unable to confirm receipt.'));
      return;
    }

    setFeedbackMessage(
      `Receipt confirmed for ${transfer.transfer_code}. Logged receipt_in transaction (Order status: ${ORDER_LABELS[result.data.receipt.order_status]}).`
    );
    await loadContributions();
  };

  const activeList = activeTab === 'outgoing' ? outgoingHandovers : incomingReceipts;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-5">
        <div>
          <p className="text-xs font-medium text-rw-text-secondary">
            Provider ID:{' '}
            <span className="font-mono tabular-nums font-semibold text-rw-text">
              {providerCode || state.providerRecord?.provider_code || 'Pending'}
            </span>
          </p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text mt-1">
            Order Handovers &amp; Lead Receipts
          </h2>
        </div>

        <button
          type="button"
          onClick={() => void loadContributions()}
          disabled={loading}
          className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-4 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
        >
          <RefreshCw
            className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Provider transfer views"
        className="grid grid-cols-1 sm:inline-flex rounded-lg border border-rw-border bg-rw-surface-secondary p-1 gap-1 sm:gap-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'outgoing'}
          onClick={() => setActiveTab('outgoing')}
          className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-md px-4 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
            activeTab === 'outgoing'
              ? 'bg-rw-surface text-rw-text border border-rw-border'
              : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
          }`}
        >
          <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Outgoing Handovers ({outgoingHandovers.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'incoming'}
          onClick={() => setActiveTab('incoming')}
          className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-md px-4 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
            activeTab === 'incoming'
              ? 'bg-rw-surface text-rw-text border border-rw-border'
              : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
          }`}
        >
          <ArrowDownLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Lead Provider Receipts ({incomingReceipts.length})</span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-200"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      {feedbackMessage && (
        <div
          role="status"
          className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-start gap-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{feedbackMessage}</p>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-rw-border bg-rw-surface p-8 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
          <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
          <span>Loading transfer assignments...</span>
        </div>
      ) : errorMessage && activeList.length === 0 ? null : activeList.length === 0 ? (
        <div className="rounded-xl border border-rw-border bg-rw-surface p-8 text-center space-y-1.5">
          <p className="font-heading text-base font-semibold text-rw-text">
            {activeTab === 'outgoing'
              ? 'No outgoing handovers assigned'
              : 'No incoming lead-provider receipts'}
          </p>
          <p className="text-sm text-rw-text-secondary max-w-md mx-auto">
            {activeTab === 'outgoing'
              ? 'When your reserved inventory is assigned to a multi-provider order, handover confirmations appear here.'
              : 'When you are designated as the lead provider for a multi-provider order, incoming transfers from contributors appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {activeList.map((trf) => {
            const isBusy = busyTransferId === trf.id;
            const orderApproved =
              trf.order_status === 'awaiting_collection' || trf.order_status === 'collecting';
            const canConfirmHandover =
              activeTab === 'outgoing' && trf.transfer_status === 'pending' && orderApproved;
            const canConfirmReceipt =
              activeTab === 'incoming' && trf.transfer_status === 'in_transit' && orderApproved;

            return (
              <article
                key={trf.id}
                className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                      <span className="font-mono tabular-nums font-bold text-rw-text">
                        {trf.transfer_code}
                      </span>
                      <span className="text-rw-text-secondary" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-rw-accent font-semibold">
                        {trf.order_code}
                      </span>
                      <span className="text-rw-text-secondary" aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-rw-text">
                        {trf.transfer_status === 'completed' ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-300 shrink-0" aria-hidden="true" />
                        ) : (
                          <Clock className="h-4 w-4 text-rw-highlight shrink-0" aria-hidden="true" />
                        )}
                        <span>{TRANSFER_LABELS[trf.transfer_status]}</span>
                      </span>
                    </div>

                    <p className="text-sm text-rw-text">
                      <span className="font-mono tabular-nums font-bold">
                        {trf.quantity} {trf.unit}
                      </span>{' '}
                      of <span className="font-semibold">{trf.resource_name}</span>
                    </p>

                    <p className="text-xs text-rw-text-secondary">
                      {activeTab === 'outgoing'
                        ? `Hand over to Lead Provider: ${trf.to_provider_name} (${trf.to_provider_code})`
                        : `Receive from Contributor: ${trf.from_provider_name} (${trf.from_provider_code})`}{' '}
                      · Order status:{' '}
                      <span className="font-medium text-rw-text">
                        {trf.order_status ? ORDER_LABELS[trf.order_status] : 'Pending'}
                      </span>
                    </p>

                    {(trf.handover_confirmed_at || trf.receipt_confirmed_at) && (
                      <p className="text-xs text-rw-text-secondary">
                        {trf.handover_confirmed_at
                          ? `Handover confirmed: ${formatDateTime(trf.handover_confirmed_at)}`
                          : ''}
                        {trf.handover_confirmed_at && trf.receipt_confirmed_at ? ' · ' : ''}
                        {trf.receipt_confirmed_at
                          ? `Receipt confirmed: ${formatDateTime(trf.receipt_confirmed_at)}`
                          : ''}
                      </p>
                    )}
                  </div>
                </div>

                {(canConfirmHandover || canConfirmReceipt) && (
                  <div className="pt-3 border-t border-rw-border flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                    <div className="flex-1 space-y-1">
                      <label
                        htmlFor={`transfer-note-${trf.id}`}
                        className="block text-xs font-medium text-rw-text-secondary"
                      >
                        Optional Confirmation Note
                      </label>
                      <input
                        id={`transfer-note-${trf.id}`}
                        type="text"
                        maxLength={300}
                        value={notesByTransfer[trf.id] ?? ''}
                        onChange={(e) =>
                          setNotesByTransfer((prev) => ({
                            ...prev,
                            [trf.id]: e.target.value,
                          }))
                        }
                        placeholder={
                          canConfirmHandover
                            ? 'e.g., Sealed cartons handed over at loading bay'
                            : 'e.g., Verified full quantity received in good condition'
                        }
                        className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        void (canConfirmHandover
                          ? handleConfirmHandover(trf)
                          : handleConfirmReceipt(trf))
                      }
                      disabled={isBusy}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-5 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                    >
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {canConfirmHandover ? 'Confirm Handover' : 'Confirm Receipt'}
                      </span>
                    </button>
                  </div>
                )}

                {activeTab === 'outgoing' &&
                  trf.transfer_status === 'pending' &&
                  trf.order_status === 'created' && (
                    <p className="text-xs text-rw-highlight">
                      Waiting for administrator order approval before handover can be confirmed.
                    </p>
                  )}

                {activeTab === 'incoming' && trf.transfer_status === 'pending' && (
                  <p className="text-xs text-rw-text-secondary">
                    Receipt confirmation will become available after the contributing provider confirms handover.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
