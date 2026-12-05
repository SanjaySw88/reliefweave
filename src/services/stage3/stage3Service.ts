import type {
  AuditLogView,
  InventoryTransactionView,
  ProviderInventoryItemView,
  ReliefRequestPriority,
  ReliefRequestStatus,
  ReliefRequestView,
  ResourceCatalogItem,
} from '../../types/stage3';
import type {
  ValidatedAddStockInput,
  ValidatedAdjustItemInput,
  ValidatedReliefRequestSubmission,
  ValidatedReviewDecisionInput,
} from '../../utils/stage3Validation';

export interface Stage3ApiResult<T> {
  data: T | null;
  error: string | null;
  fieldErrors?: Record<string, string>;
  code?: string;
  status: number;
}

interface ErrorResponseShape {
  error?: string;
  fieldErrors?: Record<string, string>;
  code?: string;
}

async function authenticatedFetch<T>(
  url: string,
  accessToken: string,
  options?: {
    method?: 'GET' | 'POST';
    body?: unknown;
  }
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

export async function fetchActiveResources(
  accessToken: string
): Promise<Stage3ApiResult<{ resources: ResourceCatalogItem[] }>> {
  return authenticatedFetch<{ resources: ResourceCatalogItem[] }>('/api/resources', accessToken);
}

export async function fetchBeneficiaryRequests(
  accessToken: string
): Promise<Stage3ApiResult<{ beneficiaryCode: string; requests: ReliefRequestView[] }>> {
  return authenticatedFetch<{ beneficiaryCode: string; requests: ReliefRequestView[] }>(
    '/api/beneficiary/requests',
    accessToken
  );
}

export interface SubmitReliefRequestResponse {
  request: {
    request_id: string;
    request_code: string;
    request_status: ReliefRequestStatus;
    submitted_at: string;
  };
}

export async function submitBeneficiaryRequest(
  accessToken: string,
  payload: ValidatedReliefRequestSubmission
): Promise<Stage3ApiResult<SubmitReliefRequestResponse>> {
  return authenticatedFetch<SubmitReliefRequestResponse>('/api/beneficiary/requests', accessToken, {
    method: 'POST',
    body: payload,
  });
}

export interface ProviderInventoryPayload {
  providerId: string;
  providerCode: string;
  inventory: ProviderInventoryItemView[];
  transactions: InventoryTransactionView[];
  resources: ResourceCatalogItem[];
}

export async function fetchProviderInventory(
  accessToken: string
): Promise<Stage3ApiResult<ProviderInventoryPayload>> {
  return authenticatedFetch<ProviderInventoryPayload>('/api/provider/inventory', accessToken);
}

export interface AddStockResponse {
  result: {
    inventory_id: string;
    transaction_id: string;
    total_quantity: number;
    reserved_quantity: number;
    available_quantity: number;
  };
}

export async function addProviderStock(
  accessToken: string,
  payload: Omit<ValidatedAddStockInput, 'providerId'>
): Promise<Stage3ApiResult<AddStockResponse>> {
  return authenticatedFetch<AddStockResponse>('/api/provider/inventory', accessToken, {
    method: 'POST',
    body: payload,
  });
}

export interface AdminRequestFilters {
  status?: ReliefRequestStatus | 'all';
  priority?: ReliefRequestPriority | 'all';
  search?: string;
}

export async function fetchAdminRequests(
  accessToken: string,
  filters: AdminRequestFilters = {}
): Promise<Stage3ApiResult<{ requests: ReliefRequestView[] }>> {
  const params = new URLSearchParams();
  if (filters.status && filters.status !== 'all') {
    params.set('status', filters.status);
  }
  if (filters.priority && filters.priority !== 'all') {
    params.set('priority', filters.priority);
  }
  if (filters.search && filters.search.trim().length > 0) {
    params.set('search', filters.search.trim());
  }

  const queryString = params.toString();
  const url = queryString ? `/api/admin/requests?${queryString}` : '/api/admin/requests';
  return authenticatedFetch<{ requests: ReliefRequestView[] }>(url, accessToken);
}

export async function fetchAdminRequestDetail(
  accessToken: string,
  requestId: string
): Promise<Stage3ApiResult<{ request: ReliefRequestView; auditLogs: AuditLogView[] }>> {
  const params = new URLSearchParams({ id: requestId });
  return authenticatedFetch<{ request: ReliefRequestView; auditLogs: AuditLogView[] }>(
    `/api/admin/requests?${params.toString()}`,
    accessToken
  );
}

export async function submitAdminReviewDecision(
  accessToken: string,
  payload: ValidatedReviewDecisionInput
): Promise<
  Stage3ApiResult<{
    request: {
      request_id: string;
      request_status: ReliefRequestStatus;
      reviewed_by: string;
      reviewed_at: string;
      review_reason: string;
    };
  }>
> {
  return authenticatedFetch('/api/admin/request-review', accessToken, {
    method: 'POST',
    body: payload,
  });
}

export async function submitAdminItemAdjustment(
  accessToken: string,
  payload: ValidatedAdjustItemInput
): Promise<
  Stage3ApiResult<{
    item: {
      request_item_id: string;
      approved_quantity: number;
    };
  }>
> {
  return authenticatedFetch('/api/admin/request-review', accessToken, {
    method: 'POST',
    body: payload,
  });
}
