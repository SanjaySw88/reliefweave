import type { OrderStatus } from './stage4.js';

export type DeliveryStatus =
  | 'scheduled'
  | 'collection_pending'
  | 'dispatched'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export type Stage5OrderStatus = OrderStatus | 'completed';

export interface DeliveryEventView {
  id: string;
  delivery_id: string;
  event_status: string;
  event_notes: string | null;
  recorded_by: string | null;
  recorded_by_name: string;
  recorded_at: string;
}

export interface DeliveryItemSummary {
  resource_id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  quantity: number;
}

export interface DeliveryView {
  id: string;
  delivery_code: string;
  order_id: string;
  order_code: string;
  order_status: Stage5OrderStatus;
  request_id: string;
  request_code: string;
  request_status: string;
  beneficiary_id: string;
  beneficiary_code: string;
  beneficiary_name: string;
  lead_provider_id: string | null;
  lead_provider_code: string;
  lead_provider_name: string;
  delivery_status: DeliveryStatus;
  destination_address: string;
  dispatched_at: string | null;
  delivered_at: string | null;
  delivery_notes: string | null;
  created_at: string;
  items: DeliveryItemSummary[];
  events: DeliveryEventView[];
}

export interface ReadyForDispatchOrderView {
  order_id: string;
  order_code: string;
  order_status: Stage5OrderStatus;
  request_id: string;
  request_code: string;
  beneficiary_id: string;
  beneficiary_code: string;
  beneficiary_name: string;
  delivery_address: string;
  created_at: string;
  items: DeliveryItemSummary[];
}

export type NotificationType =
  | 'system'
  | 'request_update'
  | 'allocation_update'
  | 'delivery_update'
  | 'verification_update';

export interface NotificationItemView {
  id: string;
  recipient_id: string;
  notification_type: NotificationType;
  title: string;
  message: string;
  reference_type: string | null;
  reference_id: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface AnalyticsResourceBreakdown {
  resource_id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  total_stock: number;
  reserved_stock: number;
  available_stock: number;
  requested_quantity: number;
  approved_quantity: number;
  allocated_quantity: number;
  delivered_quantity: number;
  coverage_percent: number;
}

export interface AnalyticsProviderPerformance {
  provider_id: string;
  provider_code: string;
  provider_name: string;
  city: string | null;
  availability_status: string;
  total_stock: number;
  available_stock: number;
  orders_led: number;
  deliveries_completed: number;
}

export interface AnalyticsAuditEntry {
  id: string;
  actor_role: string | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  created_at: string;
}

export interface AdminAnalyticsPayload {
  generatedAt: string;
  kpis: {
    totalRequests: number;
    pendingReviewRequests: number;
    approvedOrActiveRequests: number;
    deliveredRequests: number;
    rejectedRequests: number;
    urgentRequests: number;
    fulfillmentRatePercent: number;
    totalOrders: number;
    readyForDispatchOrders: number;
    completedOrders: number;
    totalDeliveries: number;
    dispatchedDeliveries: number;
    outForDeliveryCount: number;
    completedDeliveries: number;
    avgDeliveryHours: number | null;
    totalProviders: number;
    totalBeneficiaries: number;
  };
  requestStatusCounts: Array<{ status: string; count: number }>;
  deliveryPipeline: {
    ready_for_dispatch: number;
    dispatched: number;
    out_for_delivery: number;
    delivered: number;
  };
  resourceBreakdown: AnalyticsResourceBreakdown[];
  providerPerformance: AnalyticsProviderPerformance[];
  recentActivity: AnalyticsAuditEntry[];
}
