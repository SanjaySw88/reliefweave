import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Calculator,
  CheckCircle2,
  Clock,
  GitFork,
  Loader2,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  approveAdminOrder,
  calculateProportionalAllocations,
  cancelAdminOrder,
  cancelPendingAllocation,
  confirmAllocationAndCreateOrder,
  fetchAdminAllocations,
  fetchAdminOrders,
} from '../../services/stage4/stage4Service';
import type {
  AllocationStatus,
  AllocationView,
  OrderStatus,
  OrderView,
  ProviderSummaryOption,
  ResourceSupplyDemandSummary,
  TransferStatus,
} from '../../types/stage4';
import { toErrorMessage } from '../../utils/errorMessage';
import { formatDateTime } from '../../utils/stage3Formatting';

type ActiveTab = 'allocations' | 'orders';

const ALLOCATION_STATUS_LABELS: Record<AllocationStatus, string> = {
  pending: 'Pending Admin Confirmation',
  confirmed: 'Confirmed & Reserved',
  partially_fulfilled: 'Partially Fulfilled',
  fulfilled: 'Fulfilled',
  cancelled: 'Cancelled',
};

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  created: 'Created — Awaiting Admin Approval',
  awaiting_collection: 'Awaiting Provider Handover',
  collecting: 'Collecting (Partial Handover)',
  ready_for_dispatch: 'Ready for Dispatch',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  pending: 'Awaiting Handover',
  in_transit: 'Handed Over — Awaiting Receipt',
  completed: 'Received by Lead Provider',
  cancelled: 'Cancelled',
};

function getOrderTone(status: OrderStatus): string {
  if (status === 'ready_for_dispatch' || status === 'delivered') {
    return 'text-emerald-700 dark:text-emerald-300';
  }
  if (status === 'cancelled') {
    return 'text-red-700 dark:text-red-300';
  }
  if (status === 'created') {
    return 'text-rw-highlight';
  }
  return 'text-rw-accent';
}

function getAllocationTone(status: AllocationStatus): string {
  if (status === 'confirmed' || status === 'fulfilled') {
    return 'text-emerald-700 dark:text-emerald-300';
  }
  if (status === 'cancelled') {
    return 'text-red-700 dark:text-red-300';
  }
  return 'text-rw-highlight';
}

function getTransferTone(status: TransferStatus): string {
  if (status === 'completed') {
    return 'text-emerald-700 dark:text-emerald-300';
  }
  if (status === 'cancelled') {
    return 'text-red-700 dark:text-red-300';
  }
  if (status === 'in_transit') {
    return 'text-rw-accent';
  }
  return 'text-rw-highlight';
}

export function AdminAllocationsView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [activeTab, setActiveTab] = useState<ActiveTab>('allocations');
  const [supplyDemand, setSupplyDemand] = useState<ResourceSupplyDemandSummary[]>([]);
  const [allocations, setAllocations] = useState<AllocationView[]>([]);
  const [providers, setProviders] = useState<ProviderSummaryOption[]>([]);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatus | 'all'>('all');

  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  // Calculation controls
  const [selectedResourceFilter, setSelectedResourceFilter] = useState<string>('all');
  const [calcNotes, setCalcNotes] = useState<string>('');
  const [calculating, setCalculating] = useState<boolean>(false);

  // Per-allocation confirm / cancel state
  const [leadProviderSelections, setLeadProviderSelections] = useState<Record<string, string>>({});
  const [confirmNotes, setConfirmNotes] = useState<Record<string, string>>({});
  const [cancellingAllocId, setCancellingAllocId] = useState<string | null>(null);
  const [cancelAllocReason, setCancelAllocReason] = useState<string>('');
  const [busyAllocId, setBusyAllocId] = useState<string | null>(null);

  // Per-order approve / cancel state
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [cancelOrderReason, setCancelOrderReason] = useState<string>('');
  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>({});

  const loadWorkspace = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    setLoading(true);
    setErrorMessage(null);

    const [allocRes, orderRes] = await Promise.all([
      fetchAdminAllocations(accessToken),
      fetchAdminOrders(accessToken, orderStatusFilter),
    ]);

    if (allocRes.error || !allocRes.data) {
      setErrorMessage(toErrorMessage(allocRes.error, 'Unable to load allocation workspace.'));
    } else {
      setSupplyDemand(allocRes.data.supplyDemand);
      setAllocations(allocRes.data.allocations);
      setProviders(allocRes.data.providers);

      // Default lead provider selection to first participating provider if unset
      setLeadProviderSelections((prev) => {
        const next = { ...prev };
        for (const alloc of allocRes.data?.allocations ?? []) {
          if (!next[alloc.id]) {
            const firstProviderId = alloc.items[0]?.provider_id ?? allocRes.data?.providers[0]?.id;
            if (firstProviderId) {
              next[alloc.id] = firstProviderId;
            }
          }
        }
        return next;
      });
    }

    if (orderRes.error || !orderRes.data) {
      setErrorMessage(
        (prev) => prev ?? toErrorMessage(orderRes.error, 'Unable to load multi-provider orders.')
      );
    } else {
      setOrders(orderRes.data.orders);
    }

    setLoading(false);
  }, [accessToken, orderStatusFilter]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const pendingAllocations = useMemo(
    () => allocations.filter((a) => a.allocation_status === 'pending'),
    [allocations]
  );

  const historyAllocations = useMemo(
    () => allocations.filter((a) => a.allocation_status !== 'pending'),
    [allocations]
  );

  const handleCalculate = async () => {
    if (!accessToken || calculating) {
      return;
    }
    setCalculating(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    const result = await calculateProportionalAllocations(accessToken, {
      resourceId: selectedResourceFilter !== 'all' ? selectedResourceFilter : undefined,
      notes: calcNotes.trim() || undefined,
    });
    setCalculating(false);

    if (result.error || !result.data) {
      setErrorMessage(
        toErrorMessage(result.error, 'Unable to calculate proportional allocations.')
      );
      return;
    }

    if (result.data.calculatedCount === 0) {
      setFeedbackMessage(
        'No eligible approved demand or available stock found for the selected resource filter.'
      );
    } else {
      setFeedbackMessage(
        `Calculated ${result.data.calculatedCount} pending proportional ${result.data.calculatedCount === 1 ? 'allocation' : 'allocations'} using the largest remainder method. Review and confirm below to reserve stock.`
      );
      setCalcNotes('');
    }
    await loadWorkspace();
  };

  const handleConfirmAllocation = async (alloc: AllocationView) => {
    if (!accessToken || busyAllocId) {
      return;
    }
    const leadProviderId = leadProviderSelections[alloc.id];
    if (!leadProviderId) {
      setErrorMessage('Select a lead provider before confirming this allocation.');
      return;
    }

    setBusyAllocId(alloc.id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    const result = await confirmAllocationAndCreateOrder(accessToken, {
      allocationId: alloc.id,
      leadProviderId,
      notes: confirmNotes[alloc.id]?.trim() || undefined,
    });
    setBusyAllocId(null);

    if (result.error || !result.data) {
      setErrorMessage(
        toErrorMessage(result.error, 'Unable to confirm allocation and reserve stock.')
      );
      return;
    }

    setFeedbackMessage(
      `Reserved inventory and created order ${result.data.order.order_code} (${result.data.order.contributor_count} contributors, ${result.data.order.transfer_count} handovers). Approve the order in the Orders tab to authorize handovers.`
    );
    await loadWorkspace();
  };

  const handleCancelPendingAllocation = async (allocationId: string) => {
    if (!accessToken || busyAllocId) {
      return;
    }
    if (cancelAllocReason.trim().length < 5) {
      setErrorMessage('Enter a cancellation reason of at least 5 characters.');
      return;
    }

    setBusyAllocId(allocationId);
    setErrorMessage(null);
    setFeedbackMessage(null);

    const result = await cancelPendingAllocation(accessToken, {
      allocationId,
      reason: cancelAllocReason.trim(),
    });
    setBusyAllocId(null);

    if (result.error) {
      setErrorMessage(toErrorMessage(result.error, 'Unable to cancel pending allocation.'));
      return;
    }

    setCancellingAllocId(null);
    setCancelAllocReason('');
    setFeedbackMessage('Pending calculated allocation cancelled.');
    await loadWorkspace();
  };

  const handleApproveOrder = async (order: OrderView) => {
    if (!accessToken || busyOrderId) {
      return;
    }
    setBusyOrderId(order.id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    const result = await approveAdminOrder(accessToken, {
      orderId: order.id,
      notes: approvalNotes[order.id]?.trim() || undefined,
    });
    setBusyOrderId(null);

    if (result.error || !result.data) {
      setErrorMessage(toErrorMessage(result.error, 'Unable to approve order.'));
      return;
    }

    setFeedbackMessage(
      `Order ${result.data.order.order_code} approved (${ORDER_STATUS_LABELS[result.data.order.order_status]}).`
    );
    await loadWorkspace();
  };

  const handleCancelOrder = async (order: OrderView) => {
    if (!accessToken || busyOrderId) {
      return;
    }
    if (cancelOrderReason.trim().length < 5) {
      setErrorMessage('Enter a cancellation reason of at least 5 characters.');
      return;
    }

    setBusyOrderId(order.id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    const result = await cancelAdminOrder(accessToken, {
      orderId: order.id,
      reason: cancelOrderReason.trim(),
    });
    setBusyOrderId(null);

    if (result.error || !result.data) {
      setErrorMessage(toErrorMessage(result.error, 'Unable to cancel order.'));
      return;
    }

    setCancellingOrderId(null);
    setCancelOrderReason('');
    setFeedbackMessage(
      `Order ${order.order_code} cancelled and ${result.data.order.released_transactions} stock reservation release transaction(s) recorded.`
    );
    await loadWorkspace();
  };

  return (
    <div className="space-y-6">
      {/* Header & View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-5">
        <div>
          <p className="text-xs font-medium text-rw-highlight">
            Proportional Allocation &amp; Multi-Provider Consolidation
          </p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text mt-1">
            Allocations &amp; Orders
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Allocation workspace tabs"
            className="grid grid-cols-1 sm:inline-flex rounded-lg border border-rw-border bg-rw-surface-secondary p-1 gap-1 sm:gap-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'allocations'}
              onClick={() => setActiveTab('allocations')}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                activeTab === 'allocations'
                  ? 'bg-rw-surface text-rw-text border border-rw-border'
                  : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
              }`}
            >
              <GitFork className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Allocations ({pendingAllocations.length} pending)</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'orders'}
              onClick={() => setActiveTab('orders')}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                activeTab === 'orders'
                  ? 'bg-rw-surface text-rw-text border border-rw-border'
                  : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
              }`}
            >
              <ArrowRightLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Orders ({orders.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadWorkspace()}
            disabled={loading}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-3.5 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>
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

      {/* TAB 1: PROPORTIONAL ALLOCATIONS */}
      {activeTab === 'allocations' && (
        <div className="space-y-6">
          {/* Supply vs Approved Demand + Calculator Control */}
          <section className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-rw-border pb-4">
              <div className="space-y-1">
                <h3 className="font-heading text-base sm:text-lg font-semibold text-rw-text">
                  Supply vs. Approved Demand
                </h3>
                <p className="text-xs sm:text-sm text-rw-text-secondary">
                  Proportional allocation uses the largest remainder method across approved requests without altering approved quantities.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="py-6 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
                <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
                <span>Loading supply and approved demand...</span>
              </div>
            ) : errorMessage && supplyDemand.length === 0 ? null : supplyDemand.length === 0 ? (
              <p className="py-6 text-center text-sm text-rw-text-secondary">
                No active resources or approved supply-demand data found yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-rw-border text-xs uppercase tracking-wide text-rw-text-secondary">
                      <th className="py-2.5 pr-4 font-semibold">Resource</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Available Stock</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Approved Demand</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Waiting Requests</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Active Providers</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rw-border">
                    {supplyDemand.map((row) => (
                      <tr key={row.resource_id} className="hover:bg-rw-surface-secondary/30">
                        <td className="py-3 pr-4">
                          <p className="font-medium text-rw-text">{row.resource_name}</p>
                          <p className="text-xs text-rw-text-secondary">
                            {row.resource_code} · {row.unit}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-rw-accent">
                          {row.available_stock}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text">
                          {row.total_approved_demand}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text-secondary">
                          {row.waiting_request_count}
                        </td>
                        <td className="py-3 pl-3 text-right font-mono tabular-nums text-rw-text-secondary">
                          {row.provider_count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Calculate Action Bar */}
            <div className="pt-4 border-t border-rw-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-4 space-y-1.5">
                <label htmlFor="calc-resource-filter" className="block text-sm sm:text-xs font-medium text-rw-text">
                  Resource Scope
                </label>
                <select
                  id="calc-resource-filter"
                  value={selectedResourceFilter}
                  onChange={(e) => setSelectedResourceFilter(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                >
                  <option value="all">All Active Resources</option>
                  {supplyDemand.map((row) => (
                    <option key={row.resource_id} value={row.resource_id}>
                      {row.resource_name} ({row.available_stock} avail / {row.total_approved_demand} demand)
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-5 space-y-1.5">
                <label htmlFor="calc-notes" className="block text-sm sm:text-xs font-medium text-rw-text">
                  Audit Note (Optional)
                </label>
                <input
                  id="calc-notes"
                  type="text"
                  maxLength={500}
                  value={calcNotes}
                  onChange={(e) => setCalcNotes(e.target.value)}
                  placeholder="e.g., Morning regional proportional allocation run"
                  className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <button
                  type="button"
                  onClick={() => void handleCalculate()}
                  disabled={calculating || loading}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                >
                  {calculating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>Calculating...</span>
                    </>
                  ) : (
                    <>
                      <Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Run Calculation</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* Pending Allocations Awaiting Confirmation */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-heading text-lg font-semibold text-rw-text">
                Pending Allocations for Review ({pendingAllocations.length})
              </h3>
            </div>

            {loading && pendingAllocations.length === 0 ? null : errorMessage &&
              pendingAllocations.length === 0 ? null : pendingAllocations.length === 0 ? (
              <div className="rounded-xl border border-rw-border bg-rw-surface p-6 text-center text-sm text-rw-text-secondary">
                No pending calculated allocations. Run a proportional calculation above when approved requests and available stock are present.
              </div>
            ) : (
              <div className="space-y-4">
                {pendingAllocations.map((alloc) => {
                  const isBusy = busyAllocId === alloc.id;
                  const isCancelling = cancellingAllocId === alloc.id;
                  return (
                    <article
                      key={alloc.id}
                      className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                            <span className="font-mono tabular-nums font-bold text-rw-text">
                              {alloc.allocation_code}
                            </span>
                            <span className="text-rw-text-secondary" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums font-semibold text-rw-accent">
                              {alloc.request_code}
                            </span>
                            <span className="text-rw-text-secondary" aria-hidden="true">·</span>
                            <span className={`font-semibold ${getAllocationTone(alloc.allocation_status)}`}>
                              {ALLOCATION_STATUS_LABELS[alloc.allocation_status]}
                            </span>
                          </div>
                          <p className="text-sm text-rw-text">
                            {alloc.beneficiary_name}{' '}
                            <span className="font-mono text-xs text-rw-text-secondary">
                              ({alloc.beneficiary_code})
                            </span>
                          </p>
                          <p className="text-xs text-rw-text-secondary">
                            {alloc.delivery_address} · Calculated {formatDateTime(alloc.allocated_at)}
                          </p>
                        </div>
                      </div>

                      {/* Calculated vs Approved Comparison Table */}
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm border-collapse">
                          <thead>
                            <tr className="border-b border-rw-border text-xs uppercase tracking-wide text-rw-text-secondary">
                              <th className="py-2 pr-3 font-semibold">Resource</th>
                              <th className="py-2 px-3 font-semibold">Sourced Provider</th>
                              <th className="py-2 px-3 font-semibold text-right">Approved Qty</th>
                              <th className="py-2 pl-3 font-semibold text-right">Calculated Qty</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-rw-border">
                            {alloc.items.map((item) => (
                              <tr key={item.id}>
                                <td className="py-2.5 pr-3">
                                  <p className="font-medium text-rw-text">{item.resource_name}</p>
                                  <p className="text-xs text-rw-text-secondary">{item.unit}</p>
                                </td>
                                <td className="py-2.5 px-3">
                                  <p className="text-rw-text">{item.provider_name}</p>
                                  <p className="text-xs font-mono text-rw-text-secondary">
                                    {item.provider_code}
                                  </p>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rw-text-secondary">
                                  <span>{item.approved_quantity}</span>
                                  {item.already_allocated_quantity > 0 && (
                                    <span className="block text-xs text-rw-text-secondary">
                                      ({item.already_allocated_quantity} already allocated)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-bold text-rw-accent">
                                  {item.calculated_quantity}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="border-t border-rw-border text-xs font-semibold text-rw-text">
                              <td colSpan={3} className="py-2.5 pr-3 text-right">
                                Total Calculated for {alloc.request_code}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-rw-accent">
                                {alloc.items.reduce((sum, item) => sum + item.calculated_quantity, 0)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      {/* Lead Provider Selection & Confirm/Cancel Controls */}
                      <div className="pt-4 border-t border-rw-border space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                          <div className="lg:col-span-5 space-y-1.5">
                            <label
                              htmlFor={`lead-provider-${alloc.id}`}
                              className="block text-sm sm:text-xs font-semibold text-rw-text"
                            >
                              Lead Provider (Required for Consolidation)
                            </label>
                            <select
                              id={`lead-provider-${alloc.id}`}
                              value={leadProviderSelections[alloc.id] ?? ''}
                              onChange={(e) =>
                                setLeadProviderSelections((prev) => ({
                                  ...prev,
                                  [alloc.id]: e.target.value,
                                }))
                              }
                              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                            >
                              <option value="">Select lead provider...</option>
                              {providers.map((prv) => (
                                <option key={prv.id} value={prv.id}>
                                  {prv.provider_name} ({prv.provider_code})
                                  {prv.city ? ` — ${prv.city}` : ''}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="lg:col-span-4 space-y-1.5">
                            <label
                              htmlFor={`confirm-notes-${alloc.id}`}
                              className="block text-sm sm:text-xs font-medium text-rw-text"
                            >
                              Reservation Notes (Optional)
                            </label>
                            <input
                              id={`confirm-notes-${alloc.id}`}
                              type="text"
                              value={confirmNotes[alloc.id] ?? ''}
                              onChange={(e) =>
                                setConfirmNotes((prev) => ({
                                  ...prev,
                                  [alloc.id]: e.target.value,
                                }))
                              }
                              placeholder="Handover instructions..."
                              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                            />
                          </div>

                          <div className="sm:col-span-2 lg:col-span-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleConfirmAllocation(alloc)}
                              disabled={isBusy}
                              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                            >
                              {isBusy ? (
                                <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                              ) : (
                                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                              )}
                              <span>Confirm &amp; Reserve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancellingAllocId(isCancelling ? null : alloc.id);
                                setCancelAllocReason('');
                              }}
                              disabled={isBusy}
                              className="min-h-[44px] inline-flex items-center justify-center rounded-lg border border-rw-border bg-rw-surface px-3 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>

                        {isCancelling && (
                          <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/30 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                            <div className="flex-1 space-y-1">
                              <label
                                htmlFor={`cancel-alloc-reason-${alloc.id}`}
                                className="block text-sm sm:text-xs font-medium text-red-900 dark:text-red-200"
                              >
                                Cancellation Reason (Required)
                              </label>
                              <input
                                id={`cancel-alloc-reason-${alloc.id}`}
                                type="text"
                                value={cancelAllocReason}
                                onChange={(e) => setCancelAllocReason(e.target.value)}
                                placeholder="Why is this calculated allocation being cancelled?"
                                className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-surface px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-red-500"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleCancelPendingAllocation(alloc.id)}
                              disabled={isBusy}
                              className="min-h-[44px] inline-flex items-center justify-center rounded-lg bg-red-700 px-4 text-base sm:text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                            >
                              Confirm Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Past Confirmed / Cancelled Allocations */}
          {historyAllocations.length > 0 && (
            <section className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-3">
              <h3 className="font-heading text-base font-semibold text-rw-text">
                Recent Allocation History ({historyAllocations.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-rw-border text-xs uppercase tracking-wide text-rw-text-secondary">
                      <th className="py-2 pr-3 font-semibold">Allocation</th>
                      <th className="py-2 px-3 font-semibold">Request</th>
                      <th className="py-2 px-3 font-semibold">Status</th>
                      <th className="py-2 px-3 font-semibold text-right">Items</th>
                      <th className="py-2 pl-3 font-semibold text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rw-border">
                    {historyAllocations.slice(0, 15).map((alloc) => (
                      <tr key={alloc.id}>
                        <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold text-rw-text">
                          {alloc.allocation_code}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-rw-text-secondary">
                          {alloc.request_code}
                        </td>
                        <td className={`py-2.5 px-3 font-semibold ${getAllocationTone(alloc.allocation_status)}`}>
                          {ALLOCATION_STATUS_LABELS[alloc.allocation_status]}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rw-text">
                          {alloc.items.length}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-xs text-rw-text-secondary whitespace-nowrap">
                          {formatDateTime(alloc.confirmed_at ?? alloc.allocated_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: MULTI-PROVIDER ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-sm text-rw-text-secondary">
              Approve created orders to authorize provider handovers, monitor partial transfers, or cancel to release reserved stock.
            </p>
            <div className="w-full sm:w-64 shrink-0">
              <label htmlFor="order-status-filter" className="sr-only">
                Filter orders by status
              </label>
              <select
                id="order-status-filter"
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value as OrderStatus | 'all')}
                className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-surface px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
              >
                <option value="all">All Order Statuses</option>
                <option value="created">Created (Awaiting Approval)</option>
                <option value="awaiting_collection">Awaiting Handover</option>
                <option value="collecting">Collecting (Partial)</option>
                <option value="ready_for_dispatch">Ready for Dispatch</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="rounded-xl border border-rw-border bg-rw-surface p-8 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
              <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
              <span>Loading orders...</span>
            </div>
          ) : errorMessage && orders.length === 0 ? null : orders.length === 0 ? (
            <div className="rounded-xl border border-rw-border bg-rw-surface p-8 text-center text-sm text-rw-text-secondary">
              No multi-provider orders match the current filter. Confirm a pending allocation first to create an order.
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => {
                const isBusy = busyOrderId === order.id;
                const isCancelling = cancellingOrderId === order.id;
                const canCancel =
                  order.order_status !== 'cancelled' &&
                  order.order_status !== 'out_for_delivery' &&
                  order.order_status !== 'delivered' &&
                  order.order_status !== 'completed';
                const completedTransfers = order.transfers.filter(
                  (t) => t.transfer_status === 'completed'
                ).length;

                return (
                  <article
                    key={order.id}
                    className="rounded-xl border border-rw-border bg-rw-surface p-5 sm:p-6 space-y-5"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                          <span className="font-mono tabular-nums font-bold text-rw-text">
                            {order.order_code}
                          </span>
                          <span className="text-rw-text-secondary" aria-hidden="true">·</span>
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${getOrderTone(order.order_status)}`}>
                            {order.order_status === 'ready_for_dispatch' ? (
                              <PackageCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : order.order_status === 'cancelled' ? (
                              <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : (
                              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                            <span>{ORDER_STATUS_LABELS[order.order_status]}</span>
                          </span>
                        </div>

                        <p className="text-sm text-rw-text">
                          Request <span className="font-mono font-semibold">{order.request_code}</span> ·{' '}
                          Beneficiary {order.beneficiary_name} ({order.beneficiary_code})
                        </p>

                        <p className="text-xs text-rw-text-secondary">
                          Lead Provider:{' '}
                          <span className="font-semibold text-rw-text">
                            {order.lead_provider_name} ({order.lead_provider_code})
                          </span>{' '}
                          · {order.contributors.length} contributors · {completedTransfers}/
                          {order.transfers.length} handovers received · Created{' '}
                          {formatDateTime(order.created_at)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {order.order_status === 'created' && (
                          <button
                            type="button"
                            onClick={() => void handleApproveOrder(order)}
                            disabled={isBusy}
                            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
                          >
                            {isBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                            <span>Approve Order</span>
                          </button>
                        )}

                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingOrderId(isCancelling ? null : order.id);
                              setCancelOrderReason('');
                            }}
                            disabled={isBusy}
                            className="min-h-[44px] inline-flex items-center justify-center rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3.5 text-sm font-semibold text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            {isCancelling ? 'Close' : 'Cancel & Release Stock'}
                          </button>
                        )}
                      </div>
                    </div>

                    {order.order_status === 'created' && (
                      <div className="max-w-lg space-y-1">
                        <label
                          htmlFor={`approve-notes-${order.id}`}
                          className="block text-xs font-medium text-rw-text-secondary"
                        >
                          Optional Approval Note
                        </label>
                        <input
                          id={`approve-notes-${order.id}`}
                          type="text"
                          value={approvalNotes[order.id] ?? ''}
                          onChange={(e) =>
                            setApprovalNotes((prev) => ({
                              ...prev,
                              [order.id]: e.target.value,
                            }))
                          }
                          placeholder="Coordinator note recorded with order approval..."
                          className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
                        />
                      </div>
                    )}

                    {isCancelling && (
                      <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/30 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                        <div className="flex-1 space-y-1">
                          <label
                            htmlFor={`cancel-order-reason-${order.id}`}
                            className="block text-sm sm:text-xs font-medium text-red-900 dark:text-red-200"
                          >
                            Cancellation Reason (Required — releases reserved stock back to providers)
                          </label>
                          <input
                            id={`cancel-order-reason-${order.id}`}
                            type="text"
                            value={cancelOrderReason}
                            onChange={(e) => setCancelOrderReason(e.target.value)}
                            placeholder="Explain why this order is being cancelled..."
                            className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-surface px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-red-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCancelOrder(order)}
                          disabled={isBusy}
                          className="min-h-[44px] inline-flex items-center justify-center rounded-lg bg-red-700 px-4 text-base sm:text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          Confirm Cancellation
                        </button>
                      </div>
                    )}

                    {order.cancellation_reason && (
                      <div className="rounded-lg border border-rw-border bg-rw-surface-secondary/70 p-3.5 text-base sm:text-sm">
                        <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                          Cancellation Reason
                        </p>
                        <p className="mt-0.5 text-rw-text">{order.cancellation_reason}</p>
                      </div>
                    )}

                    {/* Contributors & Stock Transfers */}
                    <div className="pt-4 border-t border-rw-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-5">
                      <div className="lg:col-span-4 space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                          Order Contributors ({order.contributors.length})
                        </p>
                        <ul className="divide-y divide-rw-border rounded-lg border border-rw-border">
                          {order.contributors.map((contrib) => (
                            <li key={contrib.id} className="p-3 text-sm">
                              <p className="font-medium text-rw-text">
                                {contrib.provider_name}
                                {contrib.is_lead && (
                                  <span className="text-xs font-semibold text-rw-accent">
                                    {' '}
                                    · Lead Provider
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-rw-text-secondary capitalize">
                                {contrib.provider_code} · {contrib.contribution_status}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="lg:col-span-8 space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-rw-text-secondary">
                          Provider-to-Lead Handovers ({order.transfers.length})
                        </p>
                        {order.transfers.length === 0 ? (
                          <p className="text-sm text-rw-text-secondary rounded-lg border border-rw-border p-3">
                            Lead provider supplies all items directly — no inter-provider handovers required.
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-lg border border-rw-border">
                            <table className="w-full text-left text-sm border-collapse">
                              <thead>
                                <tr className="border-b border-rw-border bg-rw-surface-secondary/60 text-xs uppercase tracking-wide text-rw-text-secondary">
                                  <th className="py-2 px-3 font-semibold">Transfer</th>
                                  <th className="py-2 px-3 font-semibold">From → Lead</th>
                                  <th className="py-2 px-3 font-semibold text-right">Qty</th>
                                  <th className="py-2 px-3 font-semibold">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-rw-border">
                                {order.transfers.map((trf) => (
                                  <tr key={trf.id}>
                                    <td className="py-2.5 px-3 font-mono tabular-nums text-xs font-semibold text-rw-text whitespace-nowrap">
                                      {trf.transfer_code}
                                    </td>
                                    <td className="py-2.5 px-3 text-xs text-rw-text">
                                      <p className="font-medium">
                                        {trf.from_provider_name} → {trf.to_provider_name}
                                      </p>
                                      <p className="text-rw-text-secondary">{trf.resource_name}</p>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rw-text whitespace-nowrap">
                                      {trf.quantity} {trf.unit}
                                    </td>
                                    <td className="py-2.5 px-3 text-xs">
                                      <p className={`font-semibold ${getTransferTone(trf.transfer_status)}`}>
                                        {TRANSFER_STATUS_LABELS[trf.transfer_status]}
                                      </p>
                                      {trf.handover_confirmed_at && (
                                        <p className="text-rw-text-secondary">
                                          Out: {formatDateTime(trf.handover_confirmed_at)}
                                        </p>
                                      )}
                                      {trf.receipt_confirmed_at && (
                                        <p className="text-rw-text-secondary">
                                          In: {formatDateTime(trf.receipt_confirmed_at)}
                                        </p>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
