import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import type { AdminOperationsPayload, StatusCountItem } from '../../src/types/directory.ts';

interface RequestStatusRow {
  id: string;
  request_status: string;
}

interface OrderStatusRow {
  id: string;
  order_status: string;
}

interface AllocationStatusRow {
  id: string;
  allocation_status: string;
}

interface TransferStatusRow {
  id: string;
  transfer_status: string;
}

const REQUEST_STATUS_ORDER = [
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
] as const;

const ORDER_STATUS_ORDER = [
  'created',
  'awaiting_collection',
  'collecting',
  'ready_for_dispatch',
  'out_for_delivery',
  'delivered',
  'completed',
  'cancelled',
] as const;

function buildOrderedCounts(
  rows: ReadonlyArray<{ status: string }>,
  preferredOrder: readonly string[]
): StatusCountItem[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  }

  const seen = new Set<string>();
  const ordered: StatusCountItem[] = [];

  for (const status of preferredOrder) {
    seen.add(status);
    ordered.push({ status, count: counts.get(status) ?? 0 });
  }

  for (const [status, count] of counts.entries()) {
    if (!seen.has(status)) {
      ordered.push({ status, count });
    }
  }

  return ordered;
}

export async function handleAdminOperations(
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
    { data: rawRequests, error: reqError },
    { data: rawOrders, error: ordError },
    { data: rawAllocations, error: allocError },
    { data: rawTransfers, error: trfError },
  ] = await Promise.all([
    auth.client.from('relief_requests').select('id, request_status'),
    auth.client.from('orders').select('id, order_status'),
    auth.client.from('allocations').select('id, allocation_status'),
    auth.client.from('stock_transfers').select('id, transfer_status'),
  ]);

  if (reqError || ordError || allocError || trfError) {
    res.status(500).json({ error: 'Unable to load live operations summary.' });
    return;
  }

  const requests = (rawRequests ?? []) as RequestStatusRow[];
  const orders = (rawOrders ?? []) as OrderStatusRow[];
  const allocations = (rawAllocations ?? []) as AllocationStatusRow[];
  const transfers = (rawTransfers ?? []) as TransferStatusRow[];

  const requestsByStatus = buildOrderedCounts(
    requests.map((r) => ({ status: r.request_status })),
    REQUEST_STATUS_ORDER
  );

  const ordersByStatus = buildOrderedCounts(
    orders.map((o) => ({ status: o.order_status })),
    ORDER_STATUS_ORDER
  );

  const allocationsPendingConfirmation = allocations.filter(
    (a) => a.allocation_status === 'pending'
  ).length;

  const transfersAwaitingHandover = transfers.filter(
    (t) => t.transfer_status === 'pending'
  ).length;
  const transfersAwaitingReceipt = transfers.filter(
    (t) => t.transfer_status === 'in_transit'
  ).length;

  const payload: AdminOperationsPayload = {
    generatedAt: new Date().toISOString(),
    totalRequests: requests.length,
    requestsByStatus,
    totalOrders: orders.length,
    ordersByStatus,
    allocationsPendingConfirmation,
    transfersAwaitingHandover,
    transfersAwaitingReceipt,
    transfersAwaitingTotal: transfersAwaitingHandover + transfersAwaitingReceipt,
  };

  res.status(200).json(payload);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminOperations(req, res);
}
