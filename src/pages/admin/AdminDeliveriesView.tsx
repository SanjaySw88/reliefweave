import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  DeliveryEventTimeline,
  DeliveryProgressStepper,
  DeliveryStatusLabel,
  formatDateTime,
} from '../../components/deliveries/DeliveryProgressBar';
import {
  fetchAdminDeliveries,
  type AdminDeliveriesPayload,
} from '../../services/stage5/stage5Service';
import type { DeliveryStatus } from '../../types/stage5';
import { toErrorMessage } from '../../utils/errorMessage';

type AdminDeliveryFilter = 'all' | 'dispatched' | 'out_for_delivery' | 'delivered';

export function AdminDeliveriesView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [payload, setPayload] = useState<AdminDeliveriesPayload | null>(null);
  const [filter, setFilter] = useState<AdminDeliveryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchAdminDeliveries(
      accessToken,
      filter === 'all' ? 'all' : (filter as DeliveryStatus)
    );
    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to load deliveries.'));
    } else {
      setPayload(res.data);
    }
    setLoading(false);
  }, [accessToken, filter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredDeliveries = useMemo(() => {
    const list = payload?.deliveries ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (d) =>
        d.delivery_code.toLowerCase().includes(q) ||
        d.order_code.toLowerCase().includes(q) ||
        d.request_code.toLowerCase().includes(q) ||
        d.beneficiary_name.toLowerCase().includes(q) ||
        d.beneficiary_code.toLowerCase().includes(q) ||
        d.lead_provider_name.toLowerCase().includes(q)
    );
  }, [payload, searchQuery]);

  const summary = payload?.summary;

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Field Logistics Oversight</p>
            <h2 className="font-heading text-xl font-bold text-rw-text">
              System Delivery Tracking
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Monitor orders awaiting lead-provider dispatch, in-transit deliveries, completed
              fulfillments, and event audit trails.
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Ready to Dispatch</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-text mt-1">
              {summary?.readyForDispatchOrders ?? 0}
            </p>
          </div>
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Total Deliveries</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-text mt-1">
              {summary?.totalDeliveries ?? 0}
            </p>
          </div>
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Dispatched</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-accent mt-1">
              {summary?.dispatched ?? 0}
            </p>
          </div>
          <div className="border-b border-rw-border pb-3 sm:border-b-0 sm:pb-0">
            <p className="text-xs text-rw-text-secondary">Out for Delivery</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-highlight mt-1">
              {summary?.outForDelivery ?? 0}
            </p>
          </div>
          <div>
            <p className="text-xs text-rw-text-secondary">Delivered</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-rw-success mt-1">
              {summary?.delivered ?? 0}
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

      {/* Filter & Search Bar + Delivery List */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-rw-border pb-4">
          <div
            role="tablist"
            aria-label="Filter deliveries by status"
            className="grid grid-cols-1 sm:inline-flex sm:flex-wrap items-center gap-1 rounded-lg bg-rw-bg p-1 border border-rw-border"
          >
            {(
              [
                ['all', 'All'],
                ['dispatched', 'Dispatched'],
                ['out_for_delivery', 'Out for Delivery'],
                ['delivered', 'Delivered'],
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

          <div className="relative w-full lg:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-rw-text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search DEL, ORD, REQ, or provider"
              aria-label="Search deliveries"
              className="min-h-[44px] w-full rounded-lg border border-rw-border bg-rw-bg pl-9 pr-3 text-base sm:text-sm text-rw-text placeholder:text-rw-text-secondary focus-visible:outline-2 focus-visible:outline-rw-accent"
            />
          </div>
        </div>

        {loading && !payload ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-6">Loading deliveries…</p>
        ) : error && !payload ? null : filteredDeliveries.length === 0 ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-6">
            No deliveries found for the current filter.
          </p>
        ) : (
          <div className="divide-y divide-rw-border">
            {filteredDeliveries.map((delivery) => {
              const isExpanded = expandedId === delivery.id;
              return (
                <article key={delivery.id} className="py-5 first:pt-1 last:pb-1 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums text-base sm:text-sm font-bold text-rw-text">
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
                          {delivery.order_code} · {delivery.request_code}
                        </span>
                      </div>

                      <p className="text-base sm:text-sm text-rw-text">
                        {delivery.beneficiary_name}{' '}
                        <span className="text-xs font-mono text-rw-text-secondary">
                          ({delivery.beneficiary_code})
                        </span>{' '}
                        <span className="text-rw-text-secondary">via</span>{' '}
                        <span className="font-medium">{delivery.lead_provider_name}</span>{' '}
                        <span className="text-xs font-mono text-rw-text-secondary">
                          ({delivery.lead_provider_code})
                        </span>
                      </p>

                      <p className="text-sm sm:text-xs text-rw-text-secondary break-words">
                        Address: {delivery.destination_address}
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
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : delivery.id)}
                      className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-rw-border bg-rw-bg px-3 text-sm sm:text-xs font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Events ({delivery.events.length})</span>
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

      {/* Orders Awaiting Dispatch */}
      {payload && payload.readyOrders.length > 0 && (
        <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
          <div className="border-b border-rw-border pb-3">
            <h3 className="font-heading text-lg font-semibold text-rw-text">
              Orders Ready for Dispatch ({payload.readyOrders.length})
            </h3>
            <p className="text-sm sm:text-xs text-rw-text-secondary">
              Consolidated orders waiting for their lead provider to create a delivery record.
            </p>
          </div>
          <div className="divide-y divide-rw-border">
            {payload.readyOrders.map((order) => (
              <div
                key={order.order_id}
                className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-base sm:text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-rw-text">
                    <span className="font-mono tabular-nums">{order.order_code}</span> ·{' '}
                    <span className="font-mono tabular-nums text-xs text-rw-text-secondary">
                      {order.request_code}
                    </span>{' '}
                    · {order.beneficiary_name}
                  </p>
                  <p className="text-xs text-rw-text-secondary truncate">
                    {order.delivery_address}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-rw-text-secondary whitespace-nowrap shrink-0">
                  Created {formatDateTime(order.created_at)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
