import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, ClipboardList, RefreshCw } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { formatDateTime } from '../../components/deliveries/DeliveryProgressBar';
import { fetchAdminOperations } from '../../services/directory/directoryService';
import type { AdminOperationsPayload } from '../../types/directory';
import { toErrorMessage } from '../../utils/errorMessage';

function formatStatusLabel(raw: string): string {
  return raw
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getOrderDestination(status: string): { to: string; label: string } {
  if (
    status === 'ready_for_dispatch' ||
    status === 'out_for_delivery' ||
    status === 'delivered' ||
    status === 'completed'
  ) {
    return { to: '/admin/deliveries', label: 'Deliveries' };
  }
  return { to: '/admin/allocations', label: 'Allocations & Orders' };
}

function getRequestDestination(status: string): { to: string; label: string } {
  if (status === 'out_for_delivery' || status === 'delivered') {
    return { to: '/admin/deliveries', label: 'Deliveries' };
  }
  return { to: '/admin/requests', label: 'Relief Requests' };
}

export function AdminOperationsView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [data, setData] = useState<AdminOperationsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadOperations = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchAdminOperations(accessToken);
    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to load live operations summary.'));
    } else {
      setData(res.data);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadOperations();
  }, [loadOperations]);

  const isEmpty =
    data !== null &&
    data.totalRequests === 0 &&
    data.totalOrders === 0 &&
    data.allocationsPendingConfirmation === 0 &&
    data.transfersAwaitingTotal === 0;

  return (
    <div className="space-y-6">
      {/* Header + Top Actionable Summary Counts */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Live Operations · Read-Only</p>
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
              Operations Summary
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Live operational queues across relief requests, allocations, orders, and stock transfers. Select any count to open the matching workspace.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {data && (
              <span className="hidden md:inline text-xs font-mono tabular-nums text-rw-text-secondary">
                Updated {formatDateTime(data.generatedAt)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadOperations()}
              disabled={loading}
              className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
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

        {loading && !data ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-4">
            Loading live operational counts…
          </p>
        ) : data ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Link
              to="/admin/requests"
              className="rounded-lg border border-rw-border bg-rw-bg p-4 hover:bg-rw-surface-secondary/60 transition-colors flex flex-col justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              <div className="space-y-1">
                <p className="text-xs text-rw-text-secondary">Relief Requests</p>
                <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-text">
                  {data.totalRequests}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rw-accent">
                <span>Open Relief Requests</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>

            <Link
              to="/admin/allocations"
              className="rounded-lg border border-rw-border bg-rw-bg p-4 hover:bg-rw-surface-secondary/60 transition-colors flex flex-col justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              <div className="space-y-1">
                <p className="text-xs text-rw-text-secondary">Allocations Pending Confirmation</p>
                <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-accent">
                  {data.allocationsPendingConfirmation}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rw-accent">
                <span>Open Allocations &amp; Orders</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>

            <Link
              to="/admin/allocations"
              className="rounded-lg border border-rw-border bg-rw-bg p-4 hover:bg-rw-surface-secondary/60 transition-colors flex flex-col justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              <div className="space-y-1">
                <p className="text-xs text-rw-text-secondary">Transfers Awaiting Handover / Receipt</p>
                <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-text">
                  {data.transfersAwaitingTotal}
                </p>
                <p className="text-xs text-rw-text-secondary tabular-nums">
                  {data.transfersAwaitingHandover} handover · {data.transfersAwaitingReceipt} receipt
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rw-accent">
                <span>Open Allocations &amp; Orders</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>

            <Link
              to="/admin/deliveries"
              className="rounded-lg border border-rw-border bg-rw-bg p-4 hover:bg-rw-surface-secondary/60 transition-colors flex flex-col justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              <div className="space-y-1">
                <p className="text-xs text-rw-text-secondary">Total Orders</p>
                <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-text">
                  {data.totalOrders}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rw-accent">
                <span>Open Deliveries</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>
          </div>
        ) : null}
      </section>

      {!loading && !error && (isEmpty || !data) && (
        <section className="rounded-xl border border-rw-border bg-rw-surface p-8 text-center space-y-2">
          <ClipboardList className="h-8 w-8 mx-auto text-rw-text-secondary/70" aria-hidden="true" />
          <p className="font-medium text-rw-text">No active operational records yet.</p>
          <p className="text-sm text-rw-text-secondary">
            Live counts will update automatically as relief requests, allocations, orders, and transfers are created.
          </p>
        </section>
      )}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {/* Requests by Status */}
          <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-rw-border pb-3">
              <div>
                <h3 className="font-heading text-lg font-semibold text-rw-text">
                  Requests by Status
                </h3>
                <p className="text-xs text-rw-text-secondary">
                  Live counts from public.relief_requests
                </p>
              </div>
              <Link
                to="/admin/requests"
                className="text-xs font-semibold text-rw-accent hover:underline whitespace-nowrap"
              >
                View all
              </Link>
            </div>

            <div className="divide-y divide-rw-border">
              {data.requestsByStatus.map((item) => {
                const dest = getRequestDestination(item.status);
                return (
                  <Link
                    key={item.status}
                    to={dest.to}
                    className="min-h-[44px] py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 hover:bg-rw-surface-secondary/50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                  >
                    <div className="min-w-0">
                      <p className="text-base sm:text-sm font-medium text-rw-text">
                        {formatStatusLabel(item.status)}
                      </p>
                      <p className="text-xs text-rw-text-secondary">{dest.label}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-base font-bold text-rw-text">
                        {item.count}
                      </span>
                      <ArrowRight className="h-4 w-4 text-rw-text-secondary" aria-hidden="true" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Orders by Status */}
          <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-rw-border pb-3">
              <div>
                <h3 className="font-heading text-lg font-semibold text-rw-text">
                  Orders by Status
                </h3>
                <p className="text-xs text-rw-text-secondary">
                  Live counts from public.orders
                </p>
              </div>
              <Link
                to="/admin/allocations"
                className="text-xs font-semibold text-rw-accent hover:underline whitespace-nowrap"
              >
                View all
              </Link>
            </div>

            <div className="divide-y divide-rw-border">
              {data.ordersByStatus.map((item) => {
                const dest = getOrderDestination(item.status);
                return (
                  <Link
                    key={item.status}
                    to={dest.to}
                    className="min-h-[44px] py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 hover:bg-rw-surface-secondary/50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                  >
                    <div className="min-w-0">
                      <p className="text-base sm:text-sm font-medium text-rw-text">
                        {formatStatusLabel(item.status)}
                      </p>
                      <p className="text-xs text-rw-text-secondary">{dest.label}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-base font-bold text-rw-text">
                        {item.count}
                      </span>
                      <ArrowRight className="h-4 w-4 text-rw-text-secondary" aria-hidden="true" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
