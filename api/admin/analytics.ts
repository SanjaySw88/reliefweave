import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import type {
  AdminAnalyticsPayload,
  AnalyticsAuditEntry,
  AnalyticsProviderPerformance,
  AnalyticsResourceBreakdown,
} from '../../src/types/stage5.ts';
import {
  computeAverageDeliveryHours,
  computePercentage,
} from '../../src/utils/stage5Validation.ts';

interface RequestRow {
  id: string;
  request_status: string;
  priority: string;
}

interface RequestItemRow {
  resource_id: string;
  requested_quantity: number;
  approved_quantity: number;
  allocated_quantity: number;
}

interface ResourceRow {
  id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  is_active: boolean;
}

interface InventoryRow {
  provider_id: string;
  resource_id: string;
  total_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
}

interface OrderRow {
  id: string;
  allocation_id: string;
  lead_provider_id: string | null;
  order_status: string;
}

interface AllocationItemRow {
  allocation_id: string;
  resource_id: string;
  allocated_quantity: number;
  item_status: string;
}

interface DeliveryRow {
  id: string;
  order_id: string;
  lead_provider_id: string | null;
  delivery_status: string;
  dispatched_at: string | null;
  delivered_at: string | null;
}

interface ProviderRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
  city: string | null;
  availability_status: string;
}

interface AuditRow {
  id: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  created_at: string;
}

interface ProfileRow {
  id: string;
  full_name: string;
}

export async function handleAdminAnalytics(
  req: ApiRequest,
  res: ApiResponse,
  clientOverride?: SupabaseClient
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const auth = await authenticateApiRequest(req, ['admin'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const [
    { data: rawRequests, error: reqErr },
    { data: rawRequestItems, error: reqItemErr },
    { data: rawResources, error: resErr },
    { data: rawInventory, error: invErr },
    { data: rawOrders, error: ordErr },
    { data: rawAllocItems, error: allocItemErr },
    { data: rawDeliveries, error: delErr },
    { data: rawProviders, error: prvErr },
    { data: rawBeneficiaries, error: benErr },
    { data: rawAuditLogs, error: auditErr },
  ] = await Promise.all([
    auth.client.from('relief_requests').select('id, request_status, priority'),
    auth.client
      .from('request_items')
      .select('resource_id, requested_quantity, approved_quantity, allocated_quantity'),
    auth.client
      .from('resources')
      .select('id, resource_code, resource_name, unit, is_active')
      .eq('is_active', true)
      .order('resource_name', { ascending: true }),
    auth.client
      .from('inventory')
      .select('provider_id, resource_id, total_quantity, reserved_quantity, available_quantity'),
    auth.client.from('orders').select('id, allocation_id, lead_provider_id, order_status'),
    auth.client
      .from('allocation_items')
      .select('allocation_id, resource_id, allocated_quantity, item_status'),
    auth.client
      .from('deliveries')
      .select('id, order_id, lead_provider_id, delivery_status, dispatched_at, delivered_at'),
    auth.client
      .from('providers')
      .select('id, user_id, provider_code, organisation_name, city, availability_status'),
    auth.client.from('beneficiaries').select('id'),
    auth.client
      .from('audit_logs')
      .select('id, actor_id, actor_role, action, entity_type, entity_id, created_at')
      .order('created_at', { ascending: false })
      .limit(12),
  ]);

  if (
    reqErr ||
    reqItemErr ||
    resErr ||
    invErr ||
    ordErr ||
    allocItemErr ||
    delErr ||
    prvErr ||
    benErr ||
    auditErr
  ) {
    res.status(500).json({ error: 'Unable to compute analytics from operational records.' });
    return;
  }

  const requests = (rawRequests ?? []) as RequestRow[];
  const requestItems = (rawRequestItems ?? []) as RequestItemRow[];
  const resources = (rawResources ?? []) as ResourceRow[];
  const inventory = (rawInventory ?? []) as InventoryRow[];
  const orders = (rawOrders ?? []) as OrderRow[];
  const allocItems = (rawAllocItems ?? []) as AllocationItemRow[];
  const deliveries = (rawDeliveries ?? []) as DeliveryRow[];
  const providers = (rawProviders ?? []) as ProviderRow[];
  const beneficiariesCount = (rawBeneficiaries ?? []).length;
  const auditLogs = (rawAuditLogs ?? []) as AuditRow[];

  const profileIds = Array.from(
    new Set(
      [
        ...providers.map((p) => p.user_id),
        ...auditLogs.map((a) => a.actor_id),
      ].filter((id): id is string => Boolean(id))
    )
  );

  const { data: rawProfiles } =
    profileIds.length > 0
      ? await auth.client.from('profiles').select('id, full_name').in('id', profileIds)
      : { data: [] };

  const profileMap = new Map(((rawProfiles ?? []) as ProfileRow[]).map((p) => [p.id, p.full_name]));

  // Request metrics
  const statusCounter = new Map<string, number>();
  let pendingReviewRequests = 0;
  let approvedOrActiveRequests = 0;
  let deliveredRequests = 0;
  let rejectedRequests = 0;
  let urgentRequests = 0;

  for (const r of requests) {
    statusCounter.set(r.request_status, (statusCounter.get(r.request_status) ?? 0) + 1);
    if (r.priority === 'urgent') urgentRequests += 1;
    if (r.request_status === 'submitted' || r.request_status === 'under_review') {
      pendingReviewRequests += 1;
    } else if (r.request_status === 'delivered') {
      deliveredRequests += 1;
      approvedOrActiveRequests += 1;
    } else if (r.request_status === 'rejected') {
      rejectedRequests += 1;
    } else if (r.request_status !== 'cancelled') {
      approvedOrActiveRequests += 1;
    }
  }

  const orderedStatuses = [
    'submitted',
    'under_review',
    'approved',
    'partially_allocated',
    'allocated',
    'collection_pending',
    'out_for_delivery',
    'delivered',
    'rejected',
    'cancelled',
  ];
  const requestStatusCounts = orderedStatuses
    .map((status) => ({ status, count: statusCounter.get(status) ?? 0 }))
    .filter((entry) => entry.count > 0);

  // Delivery & order metrics
  const dispatchedOrderIds = new Set(deliveries.map((d) => d.order_id));
  const readyForDispatchOrders = orders.filter(
    (o) => o.order_status === 'ready_for_dispatch' && !dispatchedOrderIds.has(o.id)
  ).length;
  const completedOrders = orders.filter(
    (o) => o.order_status === 'completed' || o.order_status === 'delivered'
  ).length;

  const dispatchedDeliveries = deliveries.filter((d) => d.delivery_status === 'dispatched').length;
  const outForDeliveryCount = deliveries.filter((d) => d.delivery_status === 'out_for_delivery').length;
  const completedDeliveries = deliveries.filter((d) => d.delivery_status === 'delivered').length;
  const avgDeliveryHours = computeAverageDeliveryHours(deliveries);

  // Resource supply vs demand vs delivered breakdown
  const deliveredByResource = new Map<string, number>();
  for (const ai of allocItems) {
    if (ai.item_status === 'delivered') {
      deliveredByResource.set(
        ai.resource_id,
        (deliveredByResource.get(ai.resource_id) ?? 0) + ai.allocated_quantity
      );
    }
  }

  const resourceBreakdown: AnalyticsResourceBreakdown[] = resources.map((resItem) => {
    const invRows = inventory.filter((i) => i.resource_id === resItem.id);
    const reqRows = requestItems.filter((ri) => ri.resource_id === resItem.id);

    const totalStock = invRows.reduce((sum, i) => sum + i.total_quantity, 0);
    const reservedStock = invRows.reduce((sum, i) => sum + i.reserved_quantity, 0);
    const availableStock = invRows.reduce(
      (sum, i) => sum + Math.max(0, i.total_quantity - i.reserved_quantity),
      0
    );
    const requestedQuantity = reqRows.reduce((sum, ri) => sum + ri.requested_quantity, 0);
    const approvedQuantity = reqRows.reduce((sum, ri) => sum + ri.approved_quantity, 0);
    const allocatedQuantity = reqRows.reduce((sum, ri) => sum + ri.allocated_quantity, 0);
    const deliveredQuantity = deliveredByResource.get(resItem.id) ?? 0;

    return {
      resource_id: resItem.id,
      resource_code: resItem.resource_code,
      resource_name: resItem.resource_name,
      unit: resItem.unit,
      total_stock: totalStock,
      reserved_stock: reservedStock,
      available_stock: availableStock,
      requested_quantity: requestedQuantity,
      approved_quantity: approvedQuantity,
      allocated_quantity: allocatedQuantity,
      delivered_quantity: deliveredQuantity,
      coverage_percent:
        approvedQuantity > 0
          ? computePercentage(allocatedQuantity + availableStock, approvedQuantity)
          : totalStock > 0
            ? 100
            : 0,
    };
  });

  // Provider performance table
  const orderLeadMap = new Map(orders.map((o) => [o.id, o.lead_provider_id]));
  const providerPerformance: AnalyticsProviderPerformance[] = providers
    .map((p) => {
      const pInv = inventory.filter((i) => i.provider_id === p.id);
      const totalStock = pInv.reduce((sum, i) => sum + i.total_quantity, 0);
      const availableStock = pInv.reduce(
        (sum, i) => sum + Math.max(0, i.total_quantity - i.reserved_quantity),
        0
      );
      const ordersLed = orders.filter((o) => o.lead_provider_id === p.id).length;
      const deliveriesCompleted = deliveries.filter((d) => {
        const leadId = d.lead_provider_id ?? orderLeadMap.get(d.order_id);
        return leadId === p.id && d.delivery_status === 'delivered';
      }).length;

      return {
        provider_id: p.id,
        provider_code: p.provider_code,
        provider_name: p.organisation_name || profileMap.get(p.user_id) || p.provider_code,
        city: p.city,
        availability_status: p.availability_status,
        total_stock: totalStock,
        available_stock: availableStock,
        orders_led: ordersLed,
        deliveries_completed: deliveriesCompleted,
      };
    })
    .sort((a, b) => b.deliveries_completed - a.deliveries_completed || b.total_stock - a.total_stock);

  const recentActivity: AnalyticsAuditEntry[] = auditLogs.map((a) => ({
    id: a.id,
    actor_role: a.actor_role,
    actor_name: a.actor_id ? profileMap.get(a.actor_id) ?? 'User' : 'System',
    action: a.action,
    entity_type: a.entity_type,
    entity_id: a.entity_id,
    created_at: a.created_at,
  }));

  const payload: AdminAnalyticsPayload = {
    generatedAt: new Date().toISOString(),
    kpis: {
      totalRequests: requests.length,
      pendingReviewRequests,
      approvedOrActiveRequests,
      deliveredRequests,
      rejectedRequests,
      urgentRequests,
      fulfillmentRatePercent: computePercentage(deliveredRequests, approvedOrActiveRequests),
      totalOrders: orders.length,
      readyForDispatchOrders,
      completedOrders,
      totalDeliveries: deliveries.length,
      dispatchedDeliveries,
      outForDeliveryCount,
      completedDeliveries,
      avgDeliveryHours,
      totalProviders: providers.length,
      totalBeneficiaries: beneficiariesCount,
    },
    requestStatusCounts,
    deliveryPipeline: {
      ready_for_dispatch: readyForDispatchOrders,
      dispatched: dispatchedDeliveries,
      out_for_delivery: outForDeliveryCount,
      delivered: completedDeliveries,
    },
    resourceBreakdown,
    providerPerformance,
    recentActivity,
  };

  res.status(200).json(payload);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminAnalytics(req, res);
}
