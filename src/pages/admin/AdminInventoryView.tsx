import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Boxes, RefreshCw } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { fetchAdminInventory } from '../../services/directory/directoryService';
import type { AdminInventoryPayload } from '../../types/directory';
import { toErrorMessage } from '../../utils/errorMessage';

export function AdminInventoryView() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [data, setData] = useState<AdminInventoryPayload | null>(null);
  const [selectedResourceId, setSelectedResourceId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadInventory = useCallback(
    async (resourceFilter: string) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      const res = await fetchAdminInventory(accessToken, resourceFilter || undefined);
      if (res.error || !res.data) {
        setError(toErrorMessage(res.error, 'Unable to load network inventory.'));
      } else {
        setData(res.data);
      }
      setLoading(false);
    },
    [accessToken]
  );

  useEffect(() => {
    void loadInventory(selectedResourceId);
  }, [loadInventory, selectedResourceId]);

  const resourceTotals = data?.resourceTotals ?? [];
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-6">
      {/* Header + Per-Resource Totals */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-rw-border pb-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-rw-highlight">Network Supply · Read-Only</p>
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-rw-text">
              Central Inventory Overview
            </h2>
            <p className="text-base sm:text-sm text-rw-text-secondary">
              Live stock totals across all providers by resource. Inventory quantities are read-only here.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadInventory(selectedResourceId)}
            disabled={loading}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-bg px-4 text-base sm:text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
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
            Loading resource totals…
          </p>
        ) : resourceTotals.length > 0 ? (
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-rw-text-secondary">
              Totals per Resource (click a card to filter)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {resourceTotals.map((item) => {
                const isSelected = selectedResourceId === item.resource_id;
                return (
                  <button
                    key={item.resource_id}
                    type="button"
                    onClick={() =>
                      setSelectedResourceId((prev) =>
                        prev === item.resource_id ? '' : item.resource_id
                      )
                    }
                    className={`text-left rounded-lg border p-4 space-y-2.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent ${
                      isSelected
                        ? 'border-rw-accent bg-rw-surface-secondary'
                        : 'border-rw-border bg-rw-bg hover:bg-rw-surface-secondary/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-rw-text text-base sm:text-sm">
                          {item.resource_name}
                        </p>
                        <p className="text-xs text-rw-text-secondary font-mono">
                          {item.resource_code} · {item.unit}
                        </p>
                      </div>
                      <span className="text-xs text-rw-text-secondary shrink-0">
                        {item.provider_count} {item.provider_count === 1 ? 'provider' : 'providers'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-rw-border text-xs">
                      <div>
                        <p className="text-rw-text-secondary">Total</p>
                        <p className="font-mono tabular-nums text-sm font-semibold text-rw-text">
                          {item.total_quantity.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-rw-text-secondary">Reserved</p>
                        <p className="font-mono tabular-nums text-sm font-semibold text-rw-text-secondary">
                          {item.reserved_quantity.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-rw-text-secondary">Available</p>
                        <p className="font-mono tabular-nums text-sm font-bold text-rw-accent">
                          {item.available_quantity.toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>

      {/* Provider Stock Table */}
      <section className="rounded-xl border border-rw-border bg-rw-surface p-4 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end border-b border-rw-border pb-4">
          <div className="sm:col-span-6 lg:col-span-5 space-y-1.5">
            <label
              htmlFor="inventory-resource-filter"
              className="block text-sm sm:text-xs font-medium text-rw-text"
            >
              Filter by resource
            </label>
            <select
              id="inventory-resource-filter"
              value={selectedResourceId}
              onChange={(e) => setSelectedResourceId(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-rw-border bg-rw-bg px-3 text-base sm:text-sm text-rw-text focus:outline-none focus:ring-2 focus:ring-rw-accent"
            >
              <option value="">All resources</option>
              {resourceTotals.map((resource) => (
                <option key={resource.resource_id} value={resource.resource_id}>
                  {resource.resource_name} ({resource.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-6 lg:col-span-7 flex items-center sm:justify-end min-h-[44px] text-sm text-rw-text-secondary">
            <span>
              Showing <strong className="font-mono tabular-nums text-rw-text">{rows.length}</strong>{' '}
              provider stock {rows.length === 1 ? 'record' : 'records'}
            </span>
          </div>
        </div>

        {loading && rows.length === 0 ? (
          <p className="text-base sm:text-sm text-rw-text-secondary py-6">
            Loading provider stock records…
          </p>
        ) : error && rows.length === 0 ? null : rows.length === 0 ? (
          <div className="rounded-lg border border-rw-border bg-rw-bg p-8 text-center space-y-2">
            <Boxes className="h-8 w-8 mx-auto text-rw-text-secondary/70" aria-hidden="true" />
            <p className="font-medium text-rw-text">
              {selectedResourceId
                ? 'No provider stock recorded for the selected resource.'
                : 'No provider inventory recorded yet.'}
            </p>
            <p className="text-sm text-rw-text-secondary">
              Stock rows appear here automatically as providers add inventory in their portal.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-rw-border text-xs text-rw-text-secondary">
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Provider Code</th>
                  <th className="py-2.5 px-3 font-semibold">Resource</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Total</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Reserved</th>
                  <th className="py-2.5 pl-3 font-semibold text-right whitespace-nowrap">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rw-border">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-rw-surface-secondary/30">
                    <td className="py-3 pr-3">
                      <p className="font-mono tabular-nums font-semibold text-rw-text whitespace-nowrap">
                        {row.provider_code}
                      </p>
                      {row.organisation_name && (
                        <p className="text-xs text-rw-text-secondary">{row.organisation_name}</p>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-medium text-rw-text">{row.resource_name}</p>
                      <p className="text-xs text-rw-text-secondary">{row.unit}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text">
                      {row.total_quantity.toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-rw-text-secondary">
                      {row.reserved_quantity.toLocaleString()}
                    </td>
                    <td className="py-3 pl-3 text-right font-mono tabular-nums font-semibold text-rw-accent">
                      {row.available_quantity.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
