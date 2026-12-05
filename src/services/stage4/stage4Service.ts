import type { Stage3ApiResult } from '../stage3/stage3Service';
import type {
  AllocationView,
  OrderStatus,
  OrderView,
  ProviderSummaryOption,
  ResourceSupplyDemandSummary,
  StockTransferView,
} from '../../types/stage4';

interface ErrorResponseShape {
  error?: string;
  fieldErrors?: Record<string, string>;
  code?: string;
}

async function authenticatedStage4Fetch<T>(
  url: string,
  accessToken: string,
  options?: { method?: 'GET' | 'POST'; body?: unknown }
): Promise<Stage3ApiResult<T>> {
  try {
    const method = options?.method ?? 'GET';
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    };
    if (options?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(url, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const parsed = (await response.json().catch(() => ({}))) as T & ErrorResponseShape;

    if (!response.ok) {
      return {
        data: null,
        error: parsed.error ?? 'The request could not be completed. Please try again.',
        fieldErrors: parsed.fieldErrors,
        code: parsed.code,
        status: response.status,
      };
    }

    return {
      data: parsed as T,
      error: null,
      status: response.status,
    };
  } catch {
    return {
      data: null,
      error: 'Unable to reach the server. Check your connection and try again.',
      status: 0,
    };
  }
}

export interface AdminAllocationsWorkspacePayload {
  supplyDemand: ResourceSupplyDemandSummary[];
  allocations: AllocationView[];
  providers: ProviderSummaryOption[];
}

export async function fetchAdminAllocations(
  accessToken: string
): Promise<Stage3ApiResult<AdminAllocationsWorkspacePayload>> {
  return authenticatedStage4Fetch<AdminAllocationsWorkspacePayload>(
    '/api/admin/allocations',
    accessToken
  );
}

export async function calculateProportionalAllocations(
  accessToken: string,
  payload: { resourceId?: string; notes?: string }
): Promise<Stage3ApiResult<{ calculatedCount: number; allocations: Array<Record<string, unknown>> }>> {
  return authenticatedStage4Fetch('/api/admin/allocations', accessToken, {
    method: 'POST',
    body: { action: 'calculate', ...payload },
  });
}

export async function confirmAllocationAndCreateOrder(
  accessToken: string,
  payload: { allocationId: string; leadProviderId: string; notes?: string }
): Promise<
  Stage3ApiResult<{
    order: {
      allocation_id: string;
      order_id: string;
      order_code: string;
      order_status: OrderStatus;
      contributor_count: number;
      transfer_count: number;
    };
  }>
> {
  return authenticatedStage4Fetch('/api/admin/allocations', accessToken, {
    method: 'POST',
    body: { action: 'confirm', ...payload },
  });
}

export async function cancelPendingAllocation(
  accessToken: string,
  payload: { allocationId: string; reason: string }
): Promise<Stage3ApiResult<{ allocation: { allocation_id: string; allocation_status: string } }>> {
  return authenticatedStage4Fetch('/api/admin/allocations', accessToken, {
    method: 'POST',
    body: { action: 'cancel', ...payload },
  });
}

export async function fetchAdminOrders(
  accessToken: string,
  statusFilter: OrderStatus | 'all' = 'all'
): Promise<Stage3ApiResult<{ orders: OrderView[] }>> {
  const query = statusFilter !== 'all' ? `?status=${encodeURIComponent(statusFilter)}` : '';
  return authenticatedStage4Fetch<{ orders: OrderView[] }>(
    `/api/admin/orders${query}`,
    accessToken
  );
}

export async function approveAdminOrder(
  accessToken: string,
  payload: { orderId: string; notes?: string }
): Promise<
  Stage3ApiResult<{
    order: { order_id: string; order_code: string; order_status: OrderStatus; approved_at: string };
  }>
> {
  return authenticatedStage4Fetch('/api/admin/orders', accessToken, {
    method: 'POST',
    body: { action: 'approve', ...payload },
  });
}

export async function cancelAdminOrder(
  accessToken: string,
  payload: { orderId: string; reason: string }
): Promise<
  Stage3ApiResult<{
    order: { order_id: string; order_status: OrderStatus; released_transactions: number };
  }>
> {
  return authenticatedStage4Fetch('/api/admin/orders', accessToken, {
    method: 'POST',
    body: { action: 'cancel', ...payload },
  });
}

export interface ProviderContributionsPayload {
  providerId: string;
  providerCode: string;
  outgoingHandovers: StockTransferView[];
  incomingReceipts: StockTransferView[];
}

export async function fetchProviderContributions(
  accessToken: string
): Promise<Stage3ApiResult<ProviderContributionsPayload>> {
  return authenticatedStage4Fetch<ProviderContributionsPayload>(
    '/api/provider/contributions',
    accessToken
  );
}

export async function confirmProviderHandover(
  accessToken: string,
  payload: { transferId: string; notes?: string }
): Promise<
  Stage3ApiResult<{
    handover: {
      transfer_id: string;
      transfer_status: string;
      order_id: string;
      order_status: OrderStatus;
      transaction_id: string;
    };
  }>
> {
  return authenticatedStage4Fetch('/api/provider/contributions', accessToken, {
    method: 'POST',
    body: { action: 'confirm_handover', ...payload },
  });
}

export async function confirmLeadProviderReceipt(
  accessToken: string,
  payload: { transferId: string; notes?: string }
): Promise<
  Stage3ApiResult<{
    receipt: {
      transfer_id: string;
      transfer_status: string;
      order_id: string;
      order_status: OrderStatus;
      transaction_id: string;
    };
  }>
> {
  return authenticatedStage4Fetch('/api/provider/contributions', accessToken, {
    method: 'POST',
    body: { action: 'confirm_receipt', ...payload },
  });
}
