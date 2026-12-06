import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { ApiResponse } from '../../src/server/handlers/_lib/http';
import { handleProviderDeliveries } from '../../src/server/handlers/provider/deliveries';
import { handleBeneficiaryDeliveries } from '../../src/server/handlers/beneficiary/deliveries';
import { handleAdminDeliveries } from '../../src/server/handlers/admin/deliveries';
import { handleNotifications } from '../../src/server/handlers/notifications/index';
import { handleAdminAnalytics } from '../../src/server/handlers/admin/analytics';

const USER_ADMIN = '10000000-0000-4000-8000-000000000020';
const USER_LEAD = '10000000-0000-4000-8000-000000000021';
const USER_OTHER_PRV = '10000000-0000-4000-8000-000000000022';
const USER_BEN = '10000000-0000-4000-8000-000000000023';

const PRV_LEAD_ID = '20000000-0000-4000-8000-000000000021';
const PRV_OTHER_ID = '20000000-0000-4000-8000-000000000022';
const BEN_ID = '20000000-0000-4000-8000-000000000023';
const RES_FOOD_ID = '30000000-0000-4000-8000-000000000021';
const REQ_ID = '40000000-0000-4000-8000-000000000021';
const ALLOC_ID = '40000000-0000-4000-8000-000000000022';
const ORDER_READY_ID = '50000000-0000-4000-8000-000000000021';
const ORDER_NOT_READY_ID = '50000000-0000-4000-8000-000000000022';
const DELIVERY_ID = '60000000-0000-4000-8000-000000000021';

interface MockResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
}

function createMockResponse(): { res: ApiResponse; state: MockResponseState } {
  const state: MockResponseState = { statusCode: 200, headers: {}, body: null };
  const res: ApiResponse = {
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
  };
  return { res, state };
}

function createStatefulStage5Supabase() {
  const tokens: Record<string, { id: string; email: string }> = {
    'token-admin': { id: USER_ADMIN, email: 'admin@reliefweave.test' },
    'token-lead': { id: USER_LEAD, email: 'lead@reliefweave.test' },
    'token-other-prv': { id: USER_OTHER_PRV, email: 'other@reliefweave.test' },
    'token-ben': { id: USER_BEN, email: 'ben@reliefweave.test' },
  };

  const profiles = [
    { id: USER_ADMIN, full_name: 'Admin One', email: 'admin@reliefweave.test', role: 'admin', account_status: 'active' },
    { id: USER_LEAD, full_name: 'Lead Provider', email: 'lead@reliefweave.test', role: 'provider', account_status: 'active' },
    { id: USER_OTHER_PRV, full_name: 'Other Provider', email: 'other@reliefweave.test', role: 'provider', account_status: 'active' },
    { id: USER_BEN, full_name: 'Household Ben', email: 'ben@reliefweave.test', role: 'beneficiary', account_status: 'active' },
  ];

  const providers = [
    { id: PRV_LEAD_ID, user_id: USER_LEAD, provider_code: 'PRV-000001', organisation_name: 'RESQ Lead', city: 'Chennai', availability_status: 'available' },
    { id: PRV_OTHER_ID, user_id: USER_OTHER_PRV, provider_code: 'PRV-000002', organisation_name: 'Aid Partner', city: 'Madurai', availability_status: 'available' },
  ];

  const beneficiaries = [
    { id: BEN_ID, user_id: USER_BEN, beneficiary_code: 'BEN-000001' },
  ];

  const resources = [
    { id: RES_FOOD_ID, resource_code: 'RES-FOOD', resource_name: 'Food Packets', unit: 'packets', is_active: true },
  ];

  const inventory = [
    { provider_id: PRV_LEAD_ID, resource_id: RES_FOOD_ID, total_quantity: 15, reserved_quantity: 5, available_quantity: 10 },
  ];

  const reliefRequests = [
    { id: REQ_ID, request_code: 'REQ-000001', request_status: 'allocated', priority: 'urgent' },
  ];

  const requestItems = [
    { resource_id: RES_FOOD_ID, requested_quantity: 5, approved_quantity: 5, allocated_quantity: 5 },
  ];

  const allocationItems = [
    { allocation_id: ALLOC_ID, resource_id: RES_FOOD_ID, allocated_quantity: 5, unit: 'packets', item_status: 'reserved' },
  ];

  const orders = [
    {
      id: ORDER_READY_ID,
      order_code: 'ORD-000001',
      allocation_id: ALLOC_ID,
      request_id: REQ_ID,
      beneficiary_id: BEN_ID,
      lead_provider_id: PRV_LEAD_ID,
      order_status: 'ready_for_dispatch',
      delivery_address: '14 Relief Shelter Lane, Chennai',
      created_at: '2026-06-01T08:00:00.000Z',
    },
    {
      id: ORDER_NOT_READY_ID,
      order_code: 'ORD-000002',
      allocation_id: ALLOC_ID,
      request_id: REQ_ID,
      beneficiary_id: BEN_ID,
      lead_provider_id: PRV_LEAD_ID,
      order_status: 'collecting',
      delivery_address: '14 Relief Shelter Lane, Chennai',
      created_at: '2026-06-01T08:10:00.000Z',
    },
  ];

  const deliveries: Array<Record<string, unknown>> = [];
  const deliveryEvents: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  const tables: Record<string, Array<Record<string, unknown>>> = {
    profiles,
    providers,
    beneficiaries,
    resources,
    inventory,
    relief_requests: reliefRequests,
    request_items: requestItems,
    allocation_items: allocationItems,
    orders,
    deliveries,
    delivery_events: deliveryEvents,
    notifications,
    audit_logs: auditLogs,
  };

  function buildQuery(tableName: string) {
    let rows = [...(tables[tableName] ?? [])];
    const builder = {
      select(_cols: string) {
        return builder;
      },
      eq(col: string, val: unknown) {
        rows = rows.filter((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        rows = rows.filter((r) => vals.includes(r[col]));
        return builder;
      },
      order() {
        return builder;
      },
      limit(count: number) {
        rows = rows.slice(0, count);
        return builder;
      },
      async maybeSingle<T>() {
        return { data: (rows[0] ?? null) as T | null, error: null };
      },
      then<TResult1 = { data: unknown[]; error: null }>(
        onfulfilled?: (value: { data: unknown[]; error: null }) => TResult1 | PromiseLike<TResult1>
      ) {
        return Promise.resolve({ data: rows, error: null }).then(onfulfilled);
      },
    };
    return builder;
  }

  let notifSeq = 1;

  const client = {
    auth: {
      async getUser(token: string) {
        const user = tokens[token];
        if (!user) return { data: { user: null }, error: { message: 'Invalid token' } };
        return { data: { user }, error: null };
      },
    },
    from(tableName: string) {
      return buildQuery(tableName);
    },
    async rpc(fn: string, params: Record<string, unknown>) {
      if (fn === 'create_order_delivery') {
        const order = orders.find((o) => o.id === params.p_order_id);
        if (!order) return { data: null, error: { code: 'P0002', message: 'Order not found.' } };
        if (order.lead_provider_id !== params.p_lead_provider_id) {
          return { data: null, error: { code: '42501', message: 'Only the designated lead provider may dispatch.' } };
        }
        if (order.order_status !== 'ready_for_dispatch') {
          return { data: null, error: { code: '22023', message: 'Order must be Ready for Dispatch.' } };
        }
        if (deliveries.some((d) => d.order_id === order.id)) {
          return { data: null, error: { code: '23505', message: 'Duplicate delivery blocked.' } };
        }

        const dispatchedAt = '2026-06-01T09:00:00.000Z';
        deliveries.push({
          id: DELIVERY_ID,
          delivery_code: 'DEL-000001',
          order_id: order.id,
          beneficiary_id: order.beneficiary_id,
          lead_provider_id: order.lead_provider_id,
          delivery_status: 'dispatched',
          destination_address: order.delivery_address,
          dispatched_at: dispatchedAt,
          delivered_at: null,
          delivery_notes: params.p_notes ?? null,
          recipient_confirmation_notes: null,
          created_at: dispatchedAt,
        });
        deliveryEvents.push({
          id: `ev-${deliveryEvents.length + 1}`,
          delivery_id: DELIVERY_ID,
          event_status: 'dispatched',
          event_notes: params.p_notes ?? 'Delivery DEL-000001 dispatched.',
          recorded_by: params.p_actor_profile_id,
          recorded_at: dispatchedAt,
        });
        auditLogs.push({
          id: `aud-${auditLogs.length + 1}`,
          actor_id: params.p_actor_profile_id,
          actor_role: 'provider',
          action: 'delivery_dispatched',
          entity_type: 'delivery',
          entity_id: DELIVERY_ID,
          created_at: dispatchedAt,
        });
        notifications.push(
          {
            id: `70000000-0000-4000-8000-00000000000${notifSeq++}`,
            recipient_id: USER_BEN,
            notification_type: 'delivery_update',
            title: 'Relief delivery dispatched',
            message: 'Delivery DEL-000001 has been dispatched.',
            reference_type: 'delivery',
            reference_id: DELIVERY_ID,
            is_read: false,
            read_at: null,
            created_at: dispatchedAt,
          },
          {
            id: `70000000-0000-4000-8000-00000000000${notifSeq++}`,
            recipient_id: USER_ADMIN,
            notification_type: 'delivery_update',
            title: 'Delivery dispatched (DEL-000001)',
            message: 'Lead provider dispatched delivery DEL-000001.',
            reference_type: 'delivery',
            reference_id: DELIVERY_ID,
            is_read: false,
            read_at: null,
            created_at: dispatchedAt,
          }
        );

        return {
          data: [
            {
              delivery_id: DELIVERY_ID,
              delivery_code: 'DEL-000001',
              order_id: order.id,
              order_code: order.order_code,
              delivery_status: 'dispatched',
              dispatched_at: dispatchedAt,
            },
          ],
          error: null,
        };
      }

      if (fn === 'advance_delivery_status') {
        const del = deliveries.find((d) => d.id === params.p_delivery_id);
        if (!del) return { data: null, error: { code: 'P0002', message: 'Delivery not found.' } };
        const order = orders.find((o) => o.id === del.order_id)!;
        if (order.lead_provider_id !== params.p_lead_provider_id) {
          return { data: null, error: { code: '42501', message: 'Only the lead provider may update.' } };
        }
        const nextStatus = String(params.p_next_status);
        if (del.delivery_status === nextStatus || del.delivery_status === 'delivered') {
          return { data: null, error: { code: '23505', message: 'Duplicate delivery update blocked.' } };
        }
        if (
          (nextStatus === 'out_for_delivery' && del.delivery_status !== 'dispatched') ||
          (nextStatus === 'delivered' && del.delivery_status !== 'out_for_delivery')
        ) {
          return { data: null, error: { code: '22023', message: 'Out-of-order transition rejected.' } };
        }

        const now = nextStatus === 'out_for_delivery' ? '2026-06-01T10:00:00.000Z' : '2026-06-01T11:30:00.000Z';
        del.delivery_status = nextStatus;
        if (params.p_delivery_notes) {
          del.delivery_notes = params.p_delivery_notes;
        }
        if (nextStatus === 'out_for_delivery') {
          order.order_status = 'out_for_delivery';
          reliefRequests[0].request_status = 'out_for_delivery';
        } else {
          del.delivered_at = now;
          order.order_status = 'completed';
          reliefRequests[0].request_status = 'delivered';
          allocationItems[0].item_status = 'delivered';
          inventory[0].total_quantity -= 5;
          inventory[0].reserved_quantity -= 5;
        }

        deliveryEvents.push({
          id: `ev-${deliveryEvents.length + 1}`,
          delivery_id: del.id,
          event_status: nextStatus,
          event_notes: params.p_delivery_notes ?? `Status updated to ${nextStatus}`,
          recorded_by: params.p_actor_profile_id,
          recorded_at: now,
        });
        auditLogs.push({
          id: `aud-${auditLogs.length + 1}`,
          actor_id: params.p_actor_profile_id,
          actor_role: 'provider',
          action: nextStatus === 'delivered' ? 'delivery_completed' : 'delivery_out_for_delivery',
          entity_type: 'delivery',
          entity_id: del.id,
          created_at: now,
        });
        notifications.push({
          id: `70000000-0000-4000-8000-00000000000${notifSeq++}`,
          recipient_id: USER_BEN,
          notification_type: 'delivery_update',
          title: nextStatus === 'delivered' ? 'Relief delivery completed' : 'Out for delivery',
          message: `Delivery DEL-000001 is now ${nextStatus}.`,
          reference_type: 'delivery',
          reference_id: del.id,
          is_read: false,
          read_at: null,
          created_at: now,
        });

        return {
          data: [
            {
              delivery_id: del.id,
              delivery_code: del.delivery_code,
              order_id: order.id,
              order_status: order.order_status,
              request_id: REQ_ID,
              request_status: reliefRequests[0].request_status,
              delivery_status: nextStatus,
              delivered_at: del.delivered_at,
            },
          ],
          error: null,
        };
      }

      if (fn === 'mark_notifications_read') {
        let updated = 0;
        for (const n of notifications) {
          if (n.recipient_id !== params.p_recipient_profile_id || n.is_read) continue;
          if (params.p_notification_id && n.id !== params.p_notification_id) continue;
          n.is_read = true;
          n.read_at = '2026-06-01T12:00:00.000Z';
          updated += 1;
        }
        return { data: [{ updated_count: updated }], error: null };
      }

      return { data: null, error: { message: `Unknown RPC ${fn}` } };
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    state: { orders, reliefRequests, deliveries, deliveryEvents, notifications, auditLogs, inventory },
  };
}

describe('Stage 5 integration workflows: deliveries, notifications, and admin analytics', () => {
  it('enforces lead-provider dispatch, strict dispatched -> out_for_delivery -> delivered order, events, audit logs, and inventory deduction', async () => {
    const { client, state } = createStatefulStage5Supabase();

    // Non-lead provider cannot dispatch (403)
    const nonLead = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-other-prv' },
        body: { action: 'create_delivery', orderId: ORDER_READY_ID },
      },
      nonLead.res,
      client
    );
    expect(nonLead.state.statusCode).toBe(403);

    // Order not in ready_for_dispatch cannot be dispatched (400)
    const notReady = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-lead' },
        body: { action: 'create_delivery', orderId: ORDER_NOT_READY_ID },
      },
      notReady.res,
      client
    );
    expect(notReady.state.statusCode).toBe(400);

    // Lead provider creates delivery for Ready for Dispatch order (201)
    const created = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-lead' },
        body: { action: 'create_delivery', orderId: ORDER_READY_ID, notes: 'Loaded on van #2' },
      },
      created.res,
      client
    );
    expect(created.state.statusCode).toBe(201);
    expect(state.deliveries).toHaveLength(1);
    expect(state.deliveries[0].delivery_status).toBe('dispatched');
    expect(state.deliveryEvents).toHaveLength(1);
    expect(state.auditLogs).toHaveLength(1);

    // Duplicate delivery creation for the same order is rejected (409)
    const dupCreate = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-lead' },
        body: { action: 'create_delivery', orderId: ORDER_READY_ID },
      },
      dupCreate.res,
      client
    );
    expect(dupCreate.state.statusCode).toBe(409);

    // Out-of-order jump dispatched -> delivered is rejected (400)
    const jump = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-lead' },
        body: { action: 'update_status', deliveryId: DELIVERY_ID, nextStatus: 'delivered' },
      },
      jump.res,
      client
    );
    expect(jump.state.statusCode).toBe(400);

    // Valid step 1: dispatched -> out_for_delivery (200)
    const outRes = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-lead' },
        body: { action: 'update_status', deliveryId: DELIVERY_ID, nextStatus: 'out_for_delivery' },
      },
      outRes.res,
      client
    );
    expect(outRes.state.statusCode).toBe(200);
    expect(state.orders[0].order_status).toBe('out_for_delivery');
    expect(state.reliefRequests[0].request_status).toBe('out_for_delivery');

    // Duplicate out_for_delivery rejected (409)
    const dupOut = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-lead' },
        body: { action: 'update_status', deliveryId: DELIVERY_ID, nextStatus: 'out_for_delivery' },
      },
      dupOut.res,
      client
    );
    expect(dupOut.state.statusCode).toBe(409);

    // Valid step 2: out_for_delivery -> delivered (200)
    const doneRes = createMockResponse();
    await handleProviderDeliveries(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-lead' },
        body: {
          action: 'update_status',
          deliveryId: DELIVERY_ID,
          nextStatus: 'delivered',
          deliveryNotes: 'Received and verified by household.',
        },
      },
      doneRes.res,
      client
    );
    expect(doneRes.state.statusCode).toBe(200);
    expect(state.orders[0].order_status).toBe('completed');
    expect(state.reliefRequests[0].request_status).toBe('delivered');
    expect(state.deliveryEvents).toHaveLength(3);
    expect(state.auditLogs).toHaveLength(3);
    expect(state.inventory[0].total_quantity).toBe(10);
    expect(state.inventory[0].reserved_quantity).toBe(0);

    // Beneficiary views their hydrated delivery + events
    const benView = createMockResponse();
    await handleBeneficiaryDeliveries(
      { method: 'GET', headers: { authorization: 'Bearer token-ben' } },
      benView.res,
      client
    );
    expect(benView.state.statusCode).toBe(200);
    const benBody = benView.state.body as { deliveries: Array<{ delivery_code: string; events: unknown[] }> };
    expect(benBody.deliveries).toHaveLength(1);
    expect(benBody.deliveries[0].delivery_code).toBe('DEL-000001');
    expect(benBody.deliveries[0].events).toHaveLength(3);

    // Beneficiary notifications & mark all read
    const notifGet = createMockResponse();
    await handleNotifications(
      { method: 'GET', headers: { authorization: 'Bearer token-ben' } },
      notifGet.res,
      client
    );
    expect(notifGet.state.statusCode).toBe(200);
    expect((notifGet.state.body as { unreadCount: number }).unreadCount).toBe(3);

    const markAll = createMockResponse();
    await handleNotifications(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-ben' },
        body: { action: 'mark_all_read' },
      },
      markAll.res,
      client
    );
    expect(markAll.state.statusCode).toBe(200);
    expect((markAll.state.body as { updatedCount: number }).updatedCount).toBe(3);

    // Admin analytics reflects completed delivery (2.5h duration, 100% fulfillment rate)
    const analyticsRes = createMockResponse();
    await handleAdminAnalytics(
      { method: 'GET', headers: { authorization: 'Bearer token-admin' } },
      analyticsRes.res,
      client
    );
    expect(analyticsRes.state.statusCode).toBe(200);
    const analyticsBody = analyticsRes.state.body as {
      kpis: {
        completedDeliveries: number;
        fulfillmentRatePercent: number;
        avgDeliveryHours: number;
      };
      deliveryPipeline: { delivered: number };
      resourceBreakdown: Array<{ delivered_quantity: number }>;
    };
    expect(analyticsBody.kpis.completedDeliveries).toBe(1);
    expect(analyticsBody.kpis.fulfillmentRatePercent).toBe(100);
    expect(analyticsBody.kpis.avgDeliveryHours).toBe(2.5);
    expect(analyticsBody.deliveryPipeline.delivered).toBe(1);
    expect(analyticsBody.resourceBreakdown[0].delivered_quantity).toBe(5);
  });

  it('enforces authentication and role guards on Stage 5 delivery, notification, and analytics endpoints', async () => {
    const { client } = createStatefulStage5Supabase();

    const unauth = createMockResponse();
    await handleAdminAnalytics({ method: 'GET', headers: {} }, unauth.res, client);
    expect(unauth.state.statusCode).toBe(401);

    const benOnAnalytics = createMockResponse();
    await handleAdminAnalytics(
      { method: 'GET', headers: { authorization: 'Bearer token-ben' } },
      benOnAnalytics.res,
      client
    );
    expect(benOnAnalytics.state.statusCode).toBe(403);

    const prvOnAdminDeliveries = createMockResponse();
    await handleAdminDeliveries(
      { method: 'GET', headers: { authorization: 'Bearer token-lead' } },
      prvOnAdminDeliveries.res,
      client
    );
    expect(prvOnAdminDeliveries.state.statusCode).toBe(403);

    const benOnProviderDeliveries = createMockResponse();
    await handleProviderDeliveries(
      { method: 'GET', headers: { authorization: 'Bearer token-ben' } },
      benOnProviderDeliveries.res,
      client
    );
    expect(benOnProviderDeliveries.state.statusCode).toBe(403);
  });
});
