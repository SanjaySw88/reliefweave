import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  History,
  Loader2,
  PackagePlus,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  addProviderStock,
  fetchProviderInventory,
} from '../../services/stage3/stage3Service';
import type {
  InventoryTransactionView,
  ProviderInventoryItemView,
  ResourceCatalogItem,
} from '../../types/stage3';
import { sanitizeFieldErrors, toErrorMessage } from '../../utils/errorMessage';
import { formatDateTime, INVENTORY_TX_LABELS } from '../../utils/stage3Formatting';
import { addStockSchema } from '../../utils/stage3Validation';

type InventoryTab = 'stock' | 'history';

export function ProviderInventoryView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [activeTab, setActiveTab] = useState<InventoryTab>('stock');
  const [providerCode, setProviderCode] = useState<string>(
    state.providerRecord?.provider_code ?? ''
  );
  const [inventory, setInventory] = useState<ProviderInventoryItemView[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransactionView[]>([]);
  const [resources, setResources] = useState<ResourceCatalogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add stock form state
  const [selectedResourceId, setSelectedResourceId] = useState<string>('');
  const [quantityInput, setQuantityInput] = useState<string>('10');
  const [notesInput, setNotesInput] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    if (!accessToken) {
      return;
    }
    setLoading(true);
    setLoadError(null);

    const result = await fetchProviderInventory(accessToken);
    if (result.error || !result.data) {
      setLoadError(toErrorMessage(result.error, 'Unable to load your inventory records.'));
    } else {
      setProviderCode(result.data.providerCode);
      setInventory(result.data.inventory);
      setTransactions(result.data.transactions);
      setResources(result.data.resources);
      setSelectedResourceId((current) =>
        current || (result.data?.resources[0]?.id ?? '')
      );
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const handleAddStock = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessToken || submitting) {
      return;
    }

    setFormError(null);
    setFieldErrors({});
    setSuccessMessage(null);

    const parsedQuantity = Number(quantityInput);
    const parsed = addStockSchema.safeParse({
      resourceId: selectedResourceId,
      quantity: parsedQuantity,
      notes: notesInput.trim() || undefined,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFormError(parsed.error.issues[0]?.message ?? 'Please review the stock entry fields.');
      return;
    }

    setSubmitting(true);
    const result = await addProviderStock(accessToken, {
      resourceId: parsed.data.resourceId,
      quantity: parsed.data.quantity,
      notes: parsed.data.notes,
    });
    setSubmitting(false);

    if (result.error || !result.data) {
      const safeFields = sanitizeFieldErrors(result.fieldErrors);
      if (safeFields) {
        setFieldErrors(safeFields);
      }
      setFormError(toErrorMessage(result.error, 'Unable to record stock addition.'));
      return;
    }

    const resourceMeta = resources.find((r) => r.id === parsed.data.resourceId);
    setSuccessMessage(
      `Added ${parsed.data.quantity} ${resourceMeta?.unit ?? 'units'} of ${resourceMeta?.resource_name ?? 'resource'}. Current available stock: ${result.data.result.available_quantity}.`
    );
    setQuantityInput('10');
    setNotesInput('');
    await loadInventory();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-5">
        <div className="min-w-0">
          <p className="text-xs font-medium text-rw-text-secondary">
            Provider ID:{' '}
            <span className="font-mono tabular-nums font-semibold text-rw-text">
              {providerCode || state.providerRecord?.provider_code || 'Pending'}
            </span>
          </p>
          <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text mt-1">
            Supply Inventory &amp; Ledger
          </h2>
        </div>

        <button
          type="button"
          onClick={() => void loadInventory()}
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

      {/* Add Stock Form Card */}
      <section
        aria-labelledby="add-stock-heading"
        className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <PackagePlus className="h-5 w-5 text-rw-accent shrink-0" aria-hidden="true" />
          <div>
            <h3 id="add-stock-heading" className="font-heading text-base sm:text-lg font-semibold text-rw-text">
              Record Incoming Stock
            </h3>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Every addition is logged in your immutable transaction ledger and updates available quantities atomically.
            </p>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3.5 flex items-start gap-2.5 text-sm text-red-800 dark:text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{formError}</p>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 flex items-start gap-2.5 text-sm text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{successMessage}</p>
          </div>
        )}

        <form onSubmit={(e) => void handleAddStock(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-4 space-y-1.5">
            <label htmlFor="stock-resource" className="block text-sm font-medium text-rw-text">
              Relief Resource
            </label>
            <select
              id="stock-resource"
              value={selectedResourceId}
              onChange={(e) => setSelectedResourceId(e.target.value)}
              disabled={resources.length === 0 || submitting}
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
              required
            >
              {resources.length === 0 ? (
                <option value="">Loading resources...</option>
              ) : (
                resources.map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.resource_name} ({resource.unit})
                  </option>
                ))
              )}
            </select>
            {fieldErrors.resourceId && (
              <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.resourceId}</p>
            )}
          </div>

          <div className="lg:col-span-2 space-y-1.5">
            <label htmlFor="stock-quantity" className="block text-sm font-medium text-rw-text">
              Quantity
            </label>
            <input
              id="stock-quantity"
              type="number"
              min={1}
              max={100000}
              step={1}
              value={quantityInput}
              onChange={(e) => setQuantityInput(e.target.value)}
              disabled={submitting}
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 font-mono tabular-nums text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
              required
            />
            {fieldErrors.quantity && (
              <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.quantity}</p>
            )}
          </div>

          <div className="lg:col-span-4 space-y-1.5">
            <label htmlFor="stock-notes" className="block text-sm font-medium text-rw-text">
              Ledger Note (Optional)
            </label>
            <input
              id="stock-notes"
              type="text"
              maxLength={300}
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              disabled={submitting}
              placeholder="e.g., Batch #42 received at North Depot"
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
            />
            {fieldErrors.notes && (
              <p className="text-xs text-red-700 dark:text-red-300">{fieldErrors.notes}</p>
            )}
          </div>

          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={submitting || resources.length === 0}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-rw-accent px-4 text-base sm:text-sm font-semibold text-white hover:bg-rw-accent-hover disabled:opacity-60 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>Add Stock</span>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Tabs for Stock vs Transaction History */}
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Inventory views"
          className="grid grid-cols-1 sm:inline-flex rounded-lg border border-rw-border bg-rw-surface-secondary p-1 gap-1 sm:gap-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stock'}
            onClick={() => setActiveTab('stock')}
            className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-md px-4 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
              activeTab === 'stock'
                ? 'bg-rw-surface text-rw-text border border-rw-border'
                : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
            }`}
          >
            <Boxes className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Current Inventory ({inventory.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-md px-4 text-base sm:text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
              activeTab === 'history'
                ? 'bg-rw-surface text-rw-text border border-rw-border'
                : 'text-rw-text-secondary hover:text-rw-text border border-transparent'
            }`}
          >
            <History className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Transaction History ({transactions.length})</span>
          </button>
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3 text-sm text-red-800 dark:text-red-200"
          >
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{loadError}</p>
          </div>
        )}

        {loading && (
          <div className="rounded-xl border border-rw-border bg-rw-surface p-8 flex items-center justify-center gap-3 text-sm text-rw-text-secondary">
            <Loader2 className="h-5 w-5 animate-spin text-rw-accent" aria-hidden="true" />
            <span>Loading inventory records...</span>
          </div>
        )}

        {/* Current Inventory Tab */}
        {!loading && activeTab === 'stock' && !(loadError && inventory.length === 0) && (
          <section
            aria-label="Current stock quantities"
            className="rounded-xl border border-rw-border bg-rw-surface overflow-hidden"
          >
            {inventory.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="font-heading text-base font-semibold text-rw-text">
                  No inventory recorded yet
                </p>
                <p className="text-sm text-rw-text-secondary max-w-md mx-auto">
                  Use the Incoming Stock form above to record your first relief supply quantities.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-rw-border bg-rw-surface-secondary/60 text-xs uppercase tracking-wide text-rw-text-secondary">
                      <th className="py-3 px-4 font-semibold">Resource</th>
                      <th className="py-3 px-4 font-semibold">Category</th>
                      <th className="py-3 px-4 font-semibold text-right">Total</th>
                      <th className="py-3 px-4 font-semibold text-right">Reserved</th>
                      <th className="py-3 px-4 font-semibold text-right">Available</th>
                      <th className="py-3 px-4 font-semibold text-right">Last Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rw-border">
                    {inventory.map((item) => (
                      <tr key={item.id} className="hover:bg-rw-surface-secondary/30">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-rw-text">{item.resource_name}</p>
                          <p className="text-xs text-rw-text-secondary">
                            {item.resource_code} · {item.unit}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 capitalize text-rw-text-secondary">
                          {item.category}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-rw-text">
                          {item.total_quantity}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-rw-text-secondary">
                          {item.reserved_quantity}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-rw-accent">
                          {item.available_quantity}
                        </td>
                        <td className="py-3.5 px-4 text-right text-xs text-rw-text-secondary whitespace-nowrap">
                          {formatDateTime(item.updated_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* Inventory Transaction History Tab */}
        {!loading && activeTab === 'history' && !(loadError && transactions.length === 0) && (
          <section
            aria-label="Inventory transaction history"
            className="rounded-xl border border-rw-border bg-rw-surface overflow-hidden"
          >
            {transactions.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="font-heading text-base font-semibold text-rw-text">
                  No inventory transactions yet
                </p>
                <p className="text-sm text-rw-text-secondary max-w-md mx-auto">
                  Every stock addition, reservation, or handover appears here with a complete timestamped audit trail.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-rw-border bg-rw-surface-secondary/60 text-xs uppercase tracking-wide text-rw-text-secondary">
                      <th className="py-3 px-4 font-semibold">Timestamp</th>
                      <th className="py-3 px-4 font-semibold">Type</th>
                      <th className="py-3 px-4 font-semibold">Resource</th>
                      <th className="py-3 px-4 font-semibold text-right">Quantity</th>
                      <th className="py-3 px-4 font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rw-border">
                    {transactions.map((tx) => {
                      const isPositive =
                        tx.transaction_type === 'stock_added' ||
                        tx.transaction_type === 'release' ||
                        tx.transaction_type === 'receipt_in';
                      return (
                        <tr key={tx.id} className="hover:bg-rw-surface-secondary/30">
                          <td className="py-3.5 px-4 text-xs text-rw-text-secondary whitespace-nowrap">
                            {formatDateTime(tx.created_at)}
                          </td>
                          <td className="py-3.5 px-4 font-medium text-rw-text whitespace-nowrap">
                            {INVENTORY_TX_LABELS[tx.transaction_type] ?? tx.transaction_type}
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-rw-text">{tx.resource_name}</p>
                            <p className="text-xs text-rw-text-secondary">{tx.unit}</p>
                          </td>
                          <td
                            className={`py-3.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              isPositive
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-rw-text'
                            }`}
                          >
                            {isPositive ? `+${tx.quantity}` : tx.quantity}
                          </td>
                          <td className="py-3.5 px-4 text-rw-text-secondary break-words max-w-xs">
                            {tx.notes || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
