import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  DeliveryEventTimeline,
  DeliveryProgressStepper,
  DeliveryStatusLabel,
  formatDateTime,
} from '../../components/deliveries/DeliveryProgressBar';
import { fetchBeneficiaryDeliveries } from '../../services/stage5/stage5Service';
import type { DeliveryView, ReadyForDispatchOrderView } from '../../types/stage5';
import { toErrorMessage } from '../../utils/errorMessage';

export function BeneficiaryDeliveriesView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [deliveries, setDeliveries] = useState<DeliveryView[]>([]);
  const [pendingOrders, setPendingOrders] = useState<ReadyForDispatchOrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchBeneficiaryDeliveries(accessToken);
    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to load your assigned supplies and deliveries.'));
    } else {
      setDeliveries(res.data.deliveries);
      setPendingOrders(res.data.pendingOrders);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Household Delivery Tracking</p>
            <h2 className="font-heading text-xl font-bold text-rw-text">
              Allocated Supplies &amp; Deliveries
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Follow your assigned relief supplies from provider consolidation through dispatch and
              final delivery confirmation.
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Preparing for Dispatch</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-text mt-1">
              {pendingOrders.length}
            </p>
          </div>
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">In-Progress Deliveries</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-accent mt-1">
              {deliveries.filter((d) => d.delivery_status !== 'delivered').length}
            </p>
          </div>
          <div>
            <p className="text-xs text-rw-text-secondary">Completed Deliveries</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-success mt-1">
              {deliveries.filter((d) => d.delivery_status === 'delivered').length}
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

      {/* Active & Completed Deliveries */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
        <div className="border-b border-rw-border pb-3">
          <h3 className="font-heading text-lg font-semibold text-rw-text">Your Deliveries</h3>
          <p className="text-sm sm:text-xs text-rw-text-secondary">
            Live delivery milestones and coordinator updates recorded for your household.
          </p>
        </div>

        {loading && deliveries.length === 0 ? (
          <p className="text-sm text-rw-text-secondary py-6">Loading your deliveries…</p>
        ) : error && deliveries.length === 0 ? null : deliveries.length === 0 ? (
          <p className="text-sm text-rw-text-secondary py-6">
            No deliveries have been dispatched yet. Once your allocated order is ready and dispatched
            by the lead provider, full tracking will appear here.
          </p>
        ) : (
          <div className="divide-y divide-rw-border">
            {deliveries.map((delivery) => {
              const isExpanded = expandedId === delivery.id;
              return (
                <article key={delivery.id} className="py-5 first:pt-1 last:pb-1 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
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
                          {delivery.request_code} ({delivery.order_code})
                        </span>
                      </div>

                      <p className="text-sm text-rw-text">
                        Lead Provider: <span className="font-medium">{delivery.lead_provider_name}</span>{' '}
                        <span className="text-xs font-mono text-rw-text-secondary">
                          ({delivery.lead_provider_code})
                        </span>
                      </p>

                      <p className="text-xs text-rw-text-secondary break-words">
                        Delivery address: {delivery.destination_address}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-rw-text-secondary tabular-nums">
                        <span>Dispatched: {formatDateTime(delivery.dispatched_at)}</span>
                        {delivery.delivered_at && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Delivered: {formatDateTime(delivery.delivered_at)}</span>
                          </>
                        )}
                      </div>

                      {delivery.items.length > 0 && (
                        <p className="text-xs text-rw-text tabular-nums">
                          Supplies:{' '}
                          {delivery.items
                            .map((item) => `${item.quantity} ${item.unit} ${item.resource_name}`)
                            .join(' · ')}
                        </p>
                      )}

                      {delivery.delivery_notes && (
                        <p className="text-xs text-rw-text-secondary">
                          Delivery notes: {delivery.delivery_notes}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : delivery.id)}
                      className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-rw-border bg-rw-bg px-3 text-sm sm:text-xs font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Updates ({delivery.events.length})</span>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  <DeliveryProgressStepper status={delivery.delivery_status} />

                  {isExpanded && <DeliveryEventTimeline events={delivery.events} />}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Allocated Orders Awaiting Dispatch */}
      {pendingOrders.length > 0 && (
        <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
          <div className="border-b border-rw-border pb-3">
            <h3 className="font-heading text-lg font-semibold text-rw-text">
              Allocated Orders Awaiting Dispatch
            </h3>
            <p className="text-xs text-rw-text-secondary">
              Supplies assigned to your household that providers are preparing for dispatch.
            </p>
          </div>

          <div className="divide-y divide-rw-border">
            {pendingOrders.map((order) => (
              <div key={order.order_id} className="py-3.5 first:pt-1 last:pb-1 space-y-1">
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
                  <span className="text-xs font-medium text-rw-highlight capitalize">
                    {order.order_status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-xs text-rw-text-secondary tabular-nums">
                  {order.items
                    .map((item) => `${item.quantity} ${item.unit} ${item.resource_name}`)
                    .join(' · ') || 'Supplies assigned'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
