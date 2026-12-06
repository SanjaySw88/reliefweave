import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { authenticateApiRequest, readQueryString } from '../_lib/authGuard.js';
import {
  hydrateDeliveries,
  hydrateReadyOrders,
  type RawDeliveryRow,
  type RawOrderRow,
} from '../_lib/deliveryHydration.js';

const VALID_DELIVERY_STATUSES = new Set([
  'scheduled',
  'collection_pending',
  'dispatched',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed',
  'cancelled',
]);

export async function handleAdminDeliveries(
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

  const statusParam = readQueryString(req.query, 'status');
  if (statusParam && statusParam !== 'all' && !VALID_DELIVERY_STATUSES.has(statusParam)) {
    res.status(400).json({ error: 'Invalid delivery status filter.' });
    return;
  }

  const [{ data: rawDeliveries, error: delErr }, { data: rawReadyOrders, error: ordErr }] =
    await Promise.all([
      auth.client
        .from('deliveries')
        .select(
          'id, delivery_code, order_id, beneficiary_id, lead_provider_id, delivery_status, destination_address, dispatched_at, delivered_at, delivery_notes, recipient_confirmation_notes, created_at'
        )
        .order('created_at', { ascending: false }),
      auth.client
        .from('orders')
        .select(
          'id, order_code, allocation_id, request_id, beneficiary_id, lead_provider_id, order_status, delivery_address, created_at'
        )
        .eq('order_status', 'ready_for_dispatch')
        .order('created_at', { ascending: false }),
    ]);

  if (delErr || ordErr) {
    res.status(500).json({ error: 'Unable to load deliveries.' });
    return;
  }

  const allDeliveryRows = (rawDeliveries ?? []) as RawDeliveryRow[];
  const dispatchedOrderIds = new Set(allDeliveryRows.map((d) => d.order_id));
  const awaitingDispatchRows = ((rawReadyOrders ?? []) as RawOrderRow[]).filter(
    (o) => !dispatchedOrderIds.has(o.id)
  );

  const filteredRows =
    statusParam && statusParam !== 'all'
      ? allDeliveryRows.filter((d) => d.delivery_status === statusParam)
      : allDeliveryRows;

  const [deliveries, readyOrders] = await Promise.all([
    hydrateDeliveries(auth.client, filteredRows),
    hydrateReadyOrders(auth.client, awaitingDispatchRows),
  ]);

  res.status(200).json({
    summary: {
      totalDeliveries: allDeliveryRows.length,
      dispatched: allDeliveryRows.filter((d) => d.delivery_status === 'dispatched').length,
      outForDelivery: allDeliveryRows.filter((d) => d.delivery_status === 'out_for_delivery').length,
      delivered: allDeliveryRows.filter((d) => d.delivery_status === 'delivered').length,
      readyForDispatchOrders: awaitingDispatchRows.length,
    },
    deliveries,
    readyOrders,
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminDeliveries(req, res);
}
