import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  PackageCheck,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  DeliveryEventTimeline,
  DeliveryProgressStepper,
  DeliveryStatusLabel,
  formatDateTime,
} from '../../components/deliveries/DeliveryProgressBar';
import {
  advanceDeliveryStatus,
  createOrderDelivery,
  fetchProviderDeliveries,
} from '../../services/stage5/stage5Service';
import type {
  DeliveryStatus,
  DeliveryView,
  ReadyForDispatchOrderView,
} from '../../types/stage5';
import { toErrorMessage } from '../../utils/errorMessage';

type StatusFilter = 'all' | 'dispatched' | 'out_for_delivery' | 'delivered';

export function ProviderDeliveriesView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [readyOrders, setReadyOrders] = useState<ReadyForDispatchOrderView[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Inline note inputs keyed by orderId or deliveryId
  const [dispatchNotes, setDispatchNotes] = useState<Record<string, string>>({});
  const [deliveryNotes, setDeliveryNotes] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchProviderDeliveries(accessToken);
    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to load deliveries.'));
    } else {
      setReadyOrders(res.data.readyOrders);
      setDeliveries(res.data.deliveries);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDispatchOrder = async (order: ReadyForDispatchOrderView) => {
    if (!accessToken || busyId) return;
    setBusyId(order.order_id);
    setError(null);
    setFeedback(null);

    const res = await createOrderDelivery(accessToken, {
      orderId: order.order_id,
      notes: dispatchNotes[order.order_id]?.trim() || undefined,
    });

    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to dispatch delivery.'));
    } else {
      setFeedback(
        `Delivery ${res.data.delivery.delivery_code} created and dispatched for order ${order.order_code}. Beneficiary and administrators have been notified.`
      );
      setDispatchNotes((prev) => {
        const next = { ...prev };
        delete next[order.order_id];
        return next;
      });
      await loadData();
    }
    setBusyId(null);
  };

  const handleAdvanceStatus = async (
    delivery: DeliveryView,
    nextStatus: 'out_for_delivery' | 'delivered'
  ) => {
    if (!accessToken || busyId) return;
    setBusyId(delivery.id);
    setError(null);
    setFeedback(null);

    const res = await advanceDeliveryStatus(accessToken, {
      deliveryId: delivery.id,
      nextStatus,
      deliveryNotes: deliveryNotes[delivery.id]?.trim() || undefined,
    });

    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to update delivery status.'));
    } else {
      if (nextStatus === 'out_for_delivery') {
        setFeedback(
          `Delivery ${delivery.delivery_code} marked Out for Delivery. Event logged and notifications sent.`
        );
      } else {
        setFeedback(
          `Delivery ${delivery.delivery_code} marked Delivered. Order ${delivery.order_code} is now completed, request ${delivery.request_code} is delivered, and reserved inventory has been deducted.`
        );
      }
      setDeliveryNotes((prev) => {
        const next = { ...prev };
        delete next[delivery.id];
        return next;
      });
      await loadData();
    }
    setBusyId(null);
  };

  const filteredDeliveries =
    filter === 'all'
      ? deliveries
      : deliveries.filter((d) => d.delivery_status === (filter as DeliveryStatus));

  const counts = {
    ready: readyOrders.length,
    dispatched: deliveries.filter((d) => d.delivery_status === 'dispatched').length,
    outForDelivery: deliveries.filter((d) => d.delivery_status === 'out_for_delivery').length,
    delivered: deliveries.filter((d) => d.delivery_status === 'delivered').length,
  };

  return (
    <div className="space-y-6">
      {/* Summary Header */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Lead Provider Dispatch</p>
            <h2 className="font-heading text-xl font-bold text-rw-text">
              Delivery Dispatch &amp; Tracking
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Dispatch orders marked Ready for Dispatch and update each delivery strictly in order:
              Dispatched → Out for Delivery → Delivered.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Ready to Dispatch</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-text mt-1">
              {counts.ready}
            </p>
          </div>
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Dispatched</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-accent mt-1">
              {counts.dispatched}
            </p>
          </div>
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Out for Delivery</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-highlight mt-1">
              {counts.outForDelivery}
            </p>
          </div>
          <div>
            <p className="text-xs text-rw-text-secondary">Completed</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-success mt-1">
              {counts.delivered}
            </p>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rw-danger-border bg-rw-danger-bg p-4 flex items-start gap-3 text-base sm:text-sm text-rw-danger"
        >
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-rw-success/40 bg-rw-surface p-4 flex items-start gap-3 text-base sm:text-sm text-rw-success"
        >
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Section 1: Ready for Dispatch Orders */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-rw-border pb-3">
          <div>
            <h3 className="font-heading text-lg font-semibold text-rw-text">
              Orders Ready for Dispatch
            </h3>
            <p className="text-xs text-rw-text-secondary">
              Orders where all contributor stock has been consolidated with you as Lead Provider.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-rw-text-secondary">
            {readyOrders.length} awaiting dispatch
          </span>
        </div>

        {loading && readyOrders.length === 0 ? (
          <p className="text-sm text-rw-text-secondary py-4">Loading ready orders…</p>
        ) : error && readyOrders.length === 0 ? null : readyOrders.length === 0 ? (
          <p className="text-sm text-rw-text-secondary py-4">
            No orders are waiting for dispatch right now. Orders appear here once all contributor
            transfers are received in Handovers &amp; Receipts.
          </p>
        ) : (
          <div className="divide-y divide-rw-border">
            {readyOrders.map((order) => (
              <div key={order.order_id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono tabular-nums font-semibold text-rw-text">
                        {order.order_code}
                      </span>
                      <span aria-hidden="true" className="text-rw-text-secondary">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-xs text-rw-text-secondary">
                        {order.request_code}
                      </span>
                      <span aria-hidden="true" className="text-rw-text-secondary">
                        ·
                      </span>
                      <span className="text-xs font-medium text-rw-text">
                        {order.beneficiary_name} ({order.beneficiary_code})
                      </span>
                    </div>
                    <p className="text-xs text-rw-text-secondary break-words">
                      Destination: {order.delivery_address}
                    </p>
                    <p className="text-xs text-rw-text-secondary tabular-nums">
                      Items:{' '}
                      {order.items
                        .map((item) => `${item.quantity} ${item.unit} ${item.resource_name}`)
                        .join(' · ') || 'Allocated relief bundle'}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    <input
                      type="text"
                      value={dispatchNotes[order.order_id] ?? ''}
                      onChange={(e) =>
                        setDispatchNotes((prev) => ({
                          ...prev,
                          [order.order_id]: e.target.value,
                        }))
                      }
                      placeholder="Optional dispatch notes"
                      maxLength={500}
                      className="min-h-[44px] w-full sm:w-56 rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary focus-visible:outline-2 focus-visible:outline-rw-accent"
                    />
                    <button
                      type="button"
                      onClick={() => void handleDispatchOrder(order)}
                      disabled={busyId !== null}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <PackageCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {busyId === order.order_id ? 'Dispatching…' : 'Create & Dispatch'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Active & Completed Deliveries */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-rw-border pb-4">
          <div>
            <h3 className="font-heading text-lg font-semibold text-rw-text">
              Dispatched &amp; Completed Deliveries
            </h3>
            <p className="text-sm sm:text-xs text-rw-text-secondary">
              Every status transition is verified server-side and logged to delivery events and audit
              history.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter deliveries by status"
            className="grid grid-cols-1 sm:inline-flex sm:flex-wrap items-center gap-1 rounded-lg bg-rw-bg p-1 border border-rw-border"
          >
            {(
              [
                ['all', `All (${deliveries.length})`],
                ['dispatched', `Dispatched (${counts.dispatched})`],
                ['out_for_delivery', `Out (${counts.outForDelivery})`],
                ['delivered', `Delivered (${counts.delivered})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-sm sm:text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  filter === key
                    ? 'bg-rw-surface text-rw-text border border-rw-border'
                    : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading && deliveries.length === 0 ? (
          <p className="text-sm text-rw-text-secondary py-6">Loading deliveries…</p>
        ) : error && deliveries.length === 0 ? null : filteredDeliveries.length === 0 ? (
          <p className="text-sm text-rw-text-secondary py-6">
            No deliveries match this filter yet.
          </p>
        ) : (
          <div className="divide-y divide-rw-border">
            {filteredDeliveries.map((delivery) => {
              const isExpanded = expandedId === delivery.id;
              return (
                <article key={delivery.id} className="py-5 first:pt-1 last:pb-1 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums text-sm font-bold text-rw-text">
                          {delivery.delivery_code}
                        </span>
                        <span aria-hidden="true" className="text-rw-text-secondary">
                          ·
                        </span>
                        <DeliveryStatusLabel status={delivery.delivery_status} />
                        <span aria-hidden="true" className="text-rw-text-secondary">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-xs text-rw-text-secondary">
                          {delivery.order_code} / {delivery.request_code}
                        </span>
                      </div>

                      <p className="text-sm text-rw-text">
                        {delivery.beneficiary_name}{' '}
                        <span className="text-xs font-mono text-rw-text-secondary">
                          ({delivery.beneficiary_code})
                        </span>{' '}
                        — <span className="text-rw-text-secondary">{delivery.destination_address}</span>
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-rw-text-secondary tabular-nums">
                        <span>Dispatched: {formatDateTime(delivery.dispatched_at)}</span>
                        {delivery.delivered_at && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Delivered: {formatDateTime(delivery.delivered_at)}</span>
                          </>
                        )}
                        {delivery.items.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {delivery.items
                                .map((item) => `${item.quantity} ${item.unit} ${item.resource_name}`)
                                .join(', ')}
                            </span>
                          </>
                        )}
                      </div>

                      {delivery.delivery_notes && (
                        <p className="text-xs text-rw-text-secondary">
                          Notes: {delivery.delivery_notes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      {delivery.delivery_status === 'dispatched' && (
                        <>
                          <input
                            type="text"
                            value={deliveryNotes[delivery.id] ?? ''}
                            onChange={(e) =>
                              setDeliveryNotes((prev) => ({
                                ...prev,
                                [delivery.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional transit note"
                            maxLength={500}
                            className="min-h-[44px] w-full sm:w-52 rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary focus-visible:outline-2 focus-visible:outline-rw-accent"
                          />
                          <button
                            type="button"
                            onClick={() => void handleAdvanceStatus(delivery, 'out_for_delivery')}
                            disabled={busyId !== null}
                            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                              {busyId === delivery.id ? 'Updating…' : 'Mark Out for Delivery'}
                            </span>
                          </button>
                        </>
                      )}

                      {delivery.delivery_status === 'out_for_delivery' && (
                        <>
                          <input
                            type="text"
                            value={deliveryNotes[delivery.id] ?? ''}
                            onChange={(e) =>
                              setDeliveryNotes((prev) => ({
                                ...prev,
                                [delivery.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional delivery notes"
                            maxLength={500}
                            className="min-h-[44px] w-full sm:w-52 rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary focus-visible:outline-2 focus-visible:outline-rw-accent"
                          />
                          <button
                            type="button"
                            onClick={() => void handleAdvanceStatus(delivery, 'delivered')}
                            disabled={busyId !== null}
                            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                              {busyId === delivery.id ? 'Confirming…' : 'Confirm Delivered'}
                            </span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : delivery.id)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-rw-border bg-rw-bg px-3 text-sm sm:text-xs font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Timeline ({delivery.events.length})</span>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <DeliveryProgressStepper status={delivery.delivery_status} />

                  {isExpanded && <DeliveryEventTimeline events={delivery.events} />}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
