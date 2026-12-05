import type { Stage3ApiResult } from '../stage3/stage3Service';
import type {
  AdminAnalyticsPayload,
  DeliveryStatus,
  DeliveryView,
  NotificationItemView,
  ReadyForDispatchOrderView,
} from '../../types/stage5';

interface ErrorResponseShape {
  error?: string;
  fieldErrors?: Record<string, string>;
  code?: string;
}

async function authenticatedStage5Fetch<T>(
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

export interface ProviderDeliveriesPayload {
  providerId: string;
  providerCode: string;
  readyOrders: ReadyForDispatchOrderView[];
  deliveries: DeliveryView[];
}

export async function fetchProviderDeliveries(
  accessToken: string
): Promise<Stage3ApiResult<ProviderDeliveriesPayload>> {
  return authenticatedStage5Fetch<ProviderDeliveriesPayload>('/api/provider/deliveries', accessToken);
}

export async function createOrderDelivery(
  accessToken: string,
  payload: { orderId: string; notes?: string }
): Promise<
  Stage3ApiResult<{
    delivery: {
      delivery_id: string;
      delivery_code: string;
      order_id: string;
      order_code: string;
      delivery_status: DeliveryStatus;
      dispatched_at: string;
    };
  }>
> {
  return authenticatedStage5Fetch('/api/provider/deliveries', accessToken, {
    method: 'POST',
    body: { action: 'create_delivery', ...payload },
  });
}

export async function advanceDeliveryStatus(
  accessToken: string,
  payload: {
    deliveryId: string;
    nextStatus: 'out_for_delivery' | 'delivered';
    deliveryNotes?: string;
  }
): Promise<
  Stage3ApiResult<{
    delivery: {
      delivery_id: string;
      delivery_code: string;
      order_id: string;
      order_status: string;
      request_id: string;
      request_status: string;
      delivery_status: DeliveryStatus;
      delivered_at: string | null;
    };
  }>
> {
  return authenticatedStage5Fetch('/api/provider/deliveries', accessToken, {
    method: 'POST',
    body: { action: 'update_status', ...payload },
  });
}

export interface BeneficiaryDeliveriesPayload {
  beneficiaryId: string;
  beneficiaryCode: string;
  deliveries: DeliveryView[];
  pendingOrders: ReadyForDispatchOrderView[];
}

export async function fetchBeneficiaryDeliveries(
  accessToken: string
): Promise<Stage3ApiResult<BeneficiaryDeliveriesPayload>> {
  return authenticatedStage5Fetch<BeneficiaryDeliveriesPayload>(
    '/api/beneficiary/deliveries',
    accessToken
  );
}

export interface AdminDeliveriesPayload {
  summary: {
    totalDeliveries: number;
    dispatched: number;
    outForDelivery: number;
    delivered: number;
    readyForDispatchOrders: number;
  };
  deliveries: DeliveryView[];
  readyOrders: ReadyForDispatchOrderView[];
}

export async function fetchAdminDeliveries(
  accessToken: string,
  statusFilter: DeliveryStatus | 'all' = 'all'
): Promise<Stage3ApiResult<AdminDeliveriesPayload>> {
  const query = statusFilter !== 'all' ? `?status=${encodeURIComponent(statusFilter)}` : '';
  return authenticatedStage5Fetch<AdminDeliveriesPayload>(
    `/api/admin/deliveries${query}`,
    accessToken
  );
}

export interface NotificationsPayload {
  notifications: NotificationItemView[];
  unreadCount: number;
}

export async function fetchNotifications(
  accessToken: string
): Promise<Stage3ApiResult<NotificationsPayload>> {
  return authenticatedStage5Fetch<NotificationsPayload>('/api/notifications', accessToken);
}

export async function markNotificationRead(
  accessToken: string,
  notificationId: string
): Promise<Stage3ApiResult<{ updatedCount: number }>> {
  return authenticatedStage5Fetch('/api/notifications', accessToken, {
    method: 'POST',
    body: { action: 'mark_read', notificationId },
  });
}

export async function markAllNotificationsRead(
  accessToken: string
): Promise<Stage3ApiResult<{ updatedCount: number }>> {
  return authenticatedStage5Fetch('/api/notifications', accessToken, {
    method: 'POST',
    body: { action: 'mark_all_read' },
  });
}

export async function fetchAdminAnalytics(
  accessToken: string
): Promise<Stage3ApiResult<AdminAnalyticsPayload>> {
  return authenticatedStage5Fetch<AdminAnalyticsPayload>('/api/admin/analytics', accessToken);
}
