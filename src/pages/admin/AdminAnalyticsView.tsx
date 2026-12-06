import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { formatDateTime } from '../../components/deliveries/DeliveryProgressBar';
import { fetchAdminAnalytics } from '../../services/stage5/stage5Service';
import type { AdminAnalyticsPayload } from '../../types/stage5';
import { toErrorMessage } from '../../utils/errorMessage';

function formatStatusLabel(raw: string): string {
  return raw
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function AdminAnalyticsView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [data, setData] = useState<AdminAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchAdminAnalytics(accessToken);
    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to load operational analytics.'));
    } else {
      setData(res.data);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const maxStatusCount = Math.max(
    1,
    ...(data?.requestStatusCounts.map((s) => s.count) ?? [1])
  );

  return (
    <div className="space-y-6">
      {/* Header & Top KPI Strip */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Live Operational Metrics</p>
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
              Relief Operations Analytics
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Computed directly from live relief requests, allocations, provider inventory,
              deliveries, and audit logs.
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
              onClick={() => void loadAnalytics()}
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
          <p className="text-base sm:text-sm text-rw-text-secondary py-4">Loading operational analytics…</p>
        ) : data ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
            <div>
              <p className="text-xs text-rw-text-secondary">Total Requests</p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-text mt-1">
                {data.kpis.totalRequests}
              </p>
              <p className="text-xs text-rw-text-secondary tabular-nums mt-1">
                {data.kpis.pendingReviewRequests} pending · {data.kpis.urgentRequests} urgent
              </p>
            </div>
            <div>
              <p className="text-xs text-rw-text-secondary">Fulfillment Rate</p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-success mt-1">
                {data.kpis.fulfillmentRatePercent}%
              </p>
              <p className="text-xs text-rw-text-secondary tabular-nums mt-1">
                {data.kpis.deliveredRequests} of {data.kpis.approvedOrActiveRequests} approved
              </p>
            </div>
            <div>
              <p className="text-xs text-rw-text-secondary">Deliveries Completed</p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-accent mt-1">
                {data.kpis.completedDeliveries}
              </p>
              <p className="text-xs text-rw-text-secondary tabular-nums mt-1">
                {data.kpis.avgDeliveryHours !== null
                  ? `Avg ${data.kpis.avgDeliveryHours}h dispatch → delivered`
                  : 'No completed delivery times yet'}
              </p>
            </div>
            <div>
              <p className="text-xs text-rw-text-secondary">Registered Network</p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rw-text mt-1">
                {data.kpis.totalProviders + data.kpis.totalBeneficiaries}
              </p>
              <p className="text-xs text-rw-text-secondary tabular-nums mt-1">
                {data.kpis.totalProviders} providers · {data.kpis.totalBeneficiaries} beneficiaries
              </p>
            </div>
          </div>
        ) : !error ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-4">
            No operational analytics data is available yet.
          </p>
        ) : null}
      </section>

      {data && (
        <>
          {/* Delivery Pipeline & Request Status Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
              <div className="border-b border-rw-border pb-3">
                <h3 className="font-heading text-lg font-semibold text-rw-text">
                  Delivery Pipeline
                </h3>
                <p className="text-sm sm:text-xs text-rw-text-secondary">
                  Current count of orders and deliveries across dispatch stages.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="py-2 border-b border-rw-border">
                  <p className="text-xs text-rw-text-secondary">Ready for Dispatch</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-rw-text mt-1">
                    {data.deliveryPipeline.ready_for_dispatch}
                  </p>
                </div>
                <div className="py-2 border-b border-rw-border">
                  <p className="text-xs text-rw-text-secondary">Dispatched</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-rw-accent mt-1">
                    {data.deliveryPipeline.dispatched}
                  </p>
                </div>
                <div className="py-2 border-b border-rw-border sm:border-b-0">
                  <p className="text-xs text-rw-text-secondary">Out for Delivery</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-rw-highlight mt-1">
                    {data.deliveryPipeline.out_for_delivery}
                  </p>
                </div>
                <div className="py-2">
                  <p className="text-xs text-rw-text-secondary">Delivered</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-rw-success mt-1">
                    {data.deliveryPipeline.delivered}
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
              <div className="border-b border-rw-border pb-3">
                <h3 className="font-heading text-lg font-semibold text-rw-text">
                  Requests by Status
                </h3>
                <p className="text-xs text-rw-text-secondary">
                  Distribution of all household relief requests in PostgreSQL.
                </p>
              </div>

              {data.requestStatusCounts.length === 0 ? (
                <p className="text-sm text-rw-text-secondary py-4">
                  No relief requests recorded yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {data.requestStatusCounts.map((entry) => {
                    const widthPct = Math.max(4, Math.round((entry.count / maxStatusCount) * 100));
                    return (
                      <div key={entry.status} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-rw-text">
                            {formatStatusLabel(entry.status)}
                          </span>
                          <span className="font-mono tabular-nums text-rw-text-secondary">
                            {entry.count}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-rw-bg overflow-hidden">
                          <div
                            className="h-full rounded-full bg-rw-accent"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Resource Supply, Demand & Delivery Table */}
          <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
            <div className="border-b border-rw-border pb-3">
              <h3 className="font-heading text-lg font-semibold text-rw-text">
                Resource Supply, Demand &amp; Delivered Quantities
              </h3>
              <p className="text-xs text-rw-text-secondary">
                Aggregated across active provider inventory, approved requests, and delivered
                allocation items.
              </p>
            </div>

            {data.resourceBreakdown.length === 0 ? (
              <p className="text-sm text-rw-text-secondary py-4">No active resources found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-rw-border text-xs text-rw-text-secondary">
                      <th className="py-2.5 pr-4 font-medium">Resource</th>
                      <th className="py-2.5 px-3 font-medium text-right">Available</th>
                      <th className="py-2.5 px-3 font-medium text-right">Reserved</th>
                      <th className="py-2.5 px-3 font-medium text-right">Approved</th>
                      <th className="py-2.5 px-3 font-medium text-right">Allocated</th>
                      <th className="py-2.5 px-3 font-medium text-right">Delivered</th>
                      <th className="py-2.5 pl-3 font-medium text-right">Coverage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rw-border">
                    {data.resourceBreakdown.map((row) => (
                      <tr key={row.resource_id} className="hover:bg-rw-surface-secondary/50">
                        <td className="py-3 pr-4">
                          <p className="font-medium text-rw-text">{row.resource_name}</p>
                          <p className="text-xs text-rw-text-secondary font-mono">
                            {row.resource_code} · {row.unit}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text">
                          {row.available_stock}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text-secondary">
                          {row.reserved_stock}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text">
                          {row.approved_quantity}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-accent">
                          {row.allocated_quantity}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-success">
                          {row.delivered_quantity}
                        </td>
                        <td className="py-3 pl-3 text-right font-mono tabular-nums text-rw-text">
                          {row.coverage_percent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Provider Fulfillment & Recent Audit Activity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
              <div className="border-b border-rw-border pb-3">
                <h3 className="font-heading text-lg font-semibold text-rw-text">
                  Provider Fulfillment Summary
                </h3>
                <p className="text-xs text-rw-text-secondary">
                  Current stock holdings, lead orders, and completed deliveries per provider.
                </p>
              </div>

              {data.providerPerformance.length === 0 ? (
                <p className="text-sm text-rw-text-secondary py-4">No providers registered yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-rw-border text-xs text-rw-text-secondary">
                        <th className="py-2 pr-3 font-medium">Provider</th>
                        <th className="py-2 px-2 font-medium text-right">Available</th>
                        <th className="py-2 px-2 font-medium text-right">Orders Led</th>
                        <th className="py-2 pl-2 font-medium text-right">Delivered</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rw-border">
                      {data.providerPerformance.map((p) => (
                        <tr key={p.provider_id} className="hover:bg-rw-surface-secondary/50">
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-rw-text">{p.provider_name}</p>
                            <p className="text-xs text-rw-text-secondary font-mono">
                              {p.provider_code}
                              {p.city ? ` · ${p.city}` : ''}
                            </p>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rw-text">
                            {p.available_stock}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rw-text-secondary">
                            {p.orders_led}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-rw-success">
                            {p.deliveries_completed}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4">
              <div className="border-b border-rw-border pb-3">
                <h3 className="font-heading text-lg font-semibold text-rw-text">
                  Recent Audit Activity
                </h3>
                <p className="text-xs text-rw-text-secondary">
                  Latest append-only events recorded in <code className="font-mono">audit_logs</code>.
                </p>
              </div>

              {data.recentActivity.length === 0 ? (
                <p className="text-sm text-rw-text-secondary py-4">
                  No audit events have been recorded yet.
                </p>
              ) : (
                <ol className="divide-y divide-rw-border">
                  {data.recentActivity.map((entry) => (
                    <li
                      key={entry.id}
                      className="py-2.5 first:pt-1 last:pb-1 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-rw-text">
                          {formatStatusLabel(entry.action)}
                        </p>
                        <p className="text-xs text-rw-text-secondary truncate">
                          {entry.actor_name} · {entry.entity_type}
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-rw-text-secondary whitespace-nowrap shrink-0">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
