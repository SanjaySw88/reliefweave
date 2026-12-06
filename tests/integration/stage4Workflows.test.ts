import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { ApiResponse } from '../../src/server/handlers/_lib/http';
import { handleAdminAllocations } from '../../src/server/handlers/admin/allocations';
import { handleAdminOrders } from '../../src/server/handlers/admin/orders';
import { handleProviderContributions } from '../../src/server/handlers/provider/contributions';

const USER_ADMIN = '10000000-0000-4000-8000-000000000010';
const USER_PRV_A = '10000000-0000-4000-8000-000000000011';
const USER_PRV_B = '10000000-0000-4000-8000-000000000012';
const USER_PRV_LEAD = '10000000-0000-4000-8000-000000000013';
const USER_BEN = '10000000-0000-4000-8000-000000000014';

const PRV_A_ID = '20000000-0000-4000-8000-000000000011';
const PRV_B_ID = '20000000-0000-4000-8000-000000000012';
const PRV_LEAD_ID = '20000000-0000-4000-8000-000000000013';

const RES_FOOD_ID = '30000000-0000-4000-8000-000000000001';
const ALLOC_ID = '40000000-0000-4000-8000-000000000001';
const ORDER_ID = '50000000-0000-4000-8000-000000000001';
const TRF_A_ID = '60000000-0000-4000-8000-000000000001';
const TRF_B_ID = '60000000-0000-4000-8000-000000000002';

interface MockResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
}

function createMockResponse(): { res: ApiResponse; state: MockResponseState } {
  const state: MockResponseState = {
    statusCode: 200,
    headers: {},
    body: null,
  };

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

interface InMemoryInventory {
  provider_id: string;
  resource_id: string;
  total_quantity: number;
  reserved_quantity: number;
}

interface InMemoryTransfer {
  id: string;
  transfer_code: string;
  order_id: string;
  from_provider_id: string;
  to_provider_id: string;
  resource_id: string;
  quantity: number;
  transfer_status: 'pending' | 'in_transit' | 'completed' | 'cancelled';
}

interface InMemoryTx {
  provider_id: string;
  resource_id: string;
  transaction_type: 'reservation' | 'release' | 'handover_out' | 'receipt_in';
  quantity: number;
}

function createStatefulStage4Supabase() {
  const tokens: Record<string, { id: string; email: string }> = {
    'token-admin': { id: USER_ADMIN, email: 'admin@reliefweave.test' },
    'token-prv-a': { id: USER_PRV_A, email: 'prva@reliefweave.test' },
    'token-prv-b': { id: USER_PRV_B, email: 'prvb@reliefweave.test' },
    'token-prv-lead': { id: USER_PRV_LEAD, email: 'lead@reliefweave.test' },
    'token-ben': { id: USER_BEN, email: 'ben@reliefweave.test' },
  };

  const profiles = [
    { id: USER_ADMIN, full_name: 'Admin', email: 'admin@reliefweave.test', role: 'admin', account_status: 'active' },
    { id: USER_PRV_A, full_name: 'Provider A', email: 'prva@reliefweave.test', role: 'provider', account_status: 'active' },
    { id: USER_PRV_B, full_name: 'Provider B', email: 'prvb@reliefweave.test', role: 'provider', account_status: 'active' },
    { id: USER_PRV_LEAD, full_name: 'Lead Provider', email: 'lead@reliefweave.test', role: 'provider', account_status: 'active' },
    { id: USER_BEN, full_name: 'Beneficiary', email: 'ben@reliefweave.test', role: 'beneficiary', account_status: 'active' },
  ];

  const providers = [
    { id: PRV_A_ID, user_id: USER_PRV_A, provider_code: 'PRV-000001' },
    { id: PRV_B_ID, user_id: USER_PRV_B, provider_code: 'PRV-000002' },
    { id: PRV_LEAD_ID, user_id: USER_PRV_LEAD, provider_code: 'PRV-000003' },
  ];

  const inventory: InMemoryInventory[] = [
    { provider_id: PRV_A_ID, resource_id: RES_FOOD_ID, total_quantity: 20, reserved_quantity: 0 },
    { provider_id: PRV_B_ID, resource_id: RES_FOOD_ID, total_quantity: 20, reserved_quantity: 0 },
    { provider_id: PRV_LEAD_ID, resource_id: RES_FOOD_ID, total_quantity: 10, reserved_quantity: 0 },
  ];

  const transactions: InMemoryTx[] = [];

  let allocationStatus: 'none' | 'pending' | 'confirmed' | 'cancelled' = 'none';
  let orderStatus: 'none' | 'created' | 'awaiting_collection' | 'collecting' | 'ready_for_dispatch' | 'cancelled' = 'none';
  let orderLeadId: string | null = null;
  let transfers: InMemoryTransfer[] = [];

  function findInv(providerId: string, resourceId: string): InMemoryInventory {
    let row = inventory.find((i) => i.provider_id === providerId && i.resource_id === resourceId);
    if (!row) {
      row = { provider_id: providerId, resource_id: resourceId, total_quantity: 0, reserved_quantity: 0 };
      inventory.push(row);
    }
    return row;
  }

  function buildQuery(tableName: string) {
    let rows: Array<Record<string, unknown>> =
      tableName === 'profiles'
        ? [...profiles]
        : tableName === 'providers'
          ? [...providers]
          : [];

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

  const client = {
    auth: {
      async getUser(token: string) {
        const user = tokens[token];
        if (!user) {
          return { data: { user: null }, error: { message: 'Invalid token' } };
        }
        return { data: { user }, error: null };
      },
    },
    from(tableName: string) {
      return buildQuery(tableName);
    },
    async rpc(fn: string, params: Record<string, unknown>) {
      if (fn === 'calculate_proportional_allocations') {
        if (allocationStatus === 'pending') {
          return {
            data: null,
            error: {
              code: '23505',
              message: 'Pending calculated allocations already exist. Confirm or cancel pending allocations before recalculating.',
            },
          };
        }
        allocationStatus = 'pending';
        return {
          data: [
            {
              batch_id: '90000000-0000-4000-8000-000000000001',
              allocation_id: ALLOC_ID,
              allocation_code: 'ALC-000001',
              request_id: '70000000-0000-4000-8000-000000000001',
              item_count: 2,
              total_calculated: 16,
            },
          ],
          error: null,
        };
      }

      if (fn === 'confirm_allocation_and_create_order') {
        if (allocationStatus !== 'pending') {
          return {
            data: null,
            error: {
              code: '23505',
              message: `Allocation ALC-000001 cannot be confirmed (current status: ${allocationStatus}).`,
            },
          };
        }

        const leadId = String(params.p_lead_provider_id);
        // Reserve 10 from Provider A and 6 from Provider B
        const invA = findInv(PRV_A_ID, RES_FOOD_ID);
        const invB = findInv(PRV_B_ID, RES_FOOD_ID);
        if (invA.total_quantity - invA.reserved_quantity < 10 || invB.total_quantity - invB.reserved_quantity < 6) {
          return { data: null, error: { code: '22023', message: 'Insufficient available stock.' } };
        }

        invA.reserved_quantity += 10;
        invB.reserved_quantity += 6;
        transactions.push(
          { provider_id: PRV_A_ID, resource_id: RES_FOOD_ID, transaction_type: 'reservation', quantity: 10 },
          { provider_id: PRV_B_ID, resource_id: RES_FOOD_ID, transaction_type: 'reservation', quantity: 6 }
        );

        allocationStatus = 'confirmed';
        orderStatus = 'created';
        orderLeadId = leadId;
        transfers = [
          {
            id: TRF_A_ID,
            transfer_code: 'TRF-000001',
            order_id: ORDER_ID,
            from_provider_id: PRV_A_ID,
            to_provider_id: leadId,
            resource_id: RES_FOOD_ID,
            quantity: 10,
            transfer_status: 'pending',
          },
          {
            id: TRF_B_ID,
            transfer_code: 'TRF-000002',
            order_id: ORDER_ID,
            from_provider_id: PRV_B_ID,
            to_provider_id: leadId,
            resource_id: RES_FOOD_ID,
            quantity: 6,
            transfer_status: 'pending',
          },
        ];

        return {
          data: [
            {
              allocation_id: ALLOC_ID,
              order_id: ORDER_ID,
              order_code: 'ORD-000001',
              order_status: 'created',
              contributor_count: 3,
              transfer_count: 2,
            },
          ],
          error: null,
        };
      }

      if (fn === 'approve_order') {
        if (orderStatus !== 'created') {
          return {
            data: null,
            error: { code: '22023', message: `Only newly created orders can be approved (current status: ${orderStatus}).` },
          };
        }
        orderStatus = 'awaiting_collection';
        return {
          data: [{ order_id: ORDER_ID, order_code: 'ORD-000001', order_status: orderStatus, approved_at: '2026-01-03T10:00:00Z' }],
          error: null,
        };
      }

      if (fn === 'confirm_transfer_handover') {
        const trf = transfers.find((t) => t.id === params.p_transfer_id);
        if (!trf) {
          return { data: null, error: { code: 'P0002', message: 'Transfer not found.' } };
        }
        if (trf.from_provider_id !== params.p_provider_id) {
          return { data: null, error: { code: '42501', message: 'Only the contributing provider may confirm handover.' } };
        }
        if (trf.transfer_status !== 'pending') {
          return {
            data: null,
            error: { code: '23505', message: `Duplicate handover blocked: transfer ${trf.transfer_code} is already ${trf.transfer_status}.` },
          };
        }
        if (orderStatus !== 'awaiting_collection' && orderStatus !== 'collecting') {
          return {
            data: null,
            error: { code: '22023', message: 'Order must be approved before handover.' },
          };
        }

        const inv = findInv(trf.from_provider_id, trf.resource_id);
        inv.total_quantity -= trf.quantity;
        inv.reserved_quantity -= trf.quantity;
        transactions.push({
          provider_id: trf.from_provider_id,
          resource_id: trf.resource_id,
          transaction_type: 'handover_out',
          quantity: -trf.quantity,
        });

        trf.transfer_status = 'in_transit';
        if (orderStatus === 'awaiting_collection') {
          orderStatus = 'collecting';
        }
        return {
          data: [
            {
              transfer_id: trf.id,
              transfer_status: trf.transfer_status,
              order_id: ORDER_ID,
              order_status: orderStatus,
              transaction_id: 'tx-out',
            },
          ],
          error: null,
        };
      }

      if (fn === 'confirm_transfer_receipt') {
        const trf = transfers.find((t) => t.id === params.p_transfer_id);
        if (!trf) {
          return { data: null, error: { code: 'P0002', message: 'Transfer not found.' } };
        }
        if (trf.to_provider_id !== params.p_lead_provider_id) {
          return { data: null, error: { code: '42501', message: 'Only the designated lead provider may confirm receipt.' } };
        }
        if (trf.transfer_status === 'completed') {
          return {
            data: null,
            error: { code: '23505', message: `Duplicate receipt blocked: transfer ${trf.transfer_code} has already been received.` },
          };
        }
        if (trf.transfer_status !== 'in_transit') {
          return {
            data: null,
            error: { code: '22023', message: 'Cannot confirm receipt before handover.' },
          };
        }

        const leadInv = findInv(trf.to_provider_id, trf.resource_id);
        leadInv.total_quantity += trf.quantity;
        leadInv.reserved_quantity += trf.quantity;
        transactions.push({
          provider_id: trf.to_provider_id,
          resource_id: trf.resource_id,
          transaction_type: 'receipt_in',
          quantity: trf.quantity,
        });

        trf.transfer_status = 'completed';
        const allComplete = transfers.every((t) => t.transfer_status === 'completed');
        orderStatus = allComplete ? 'ready_for_dispatch' : 'collecting';

        return {
          data: [
            {
              transfer_id: trf.id,
              transfer_status: trf.transfer_status,
              order_id: ORDER_ID,
              order_status: orderStatus,
              transaction_id: 'tx-in',
            },
          ],
          error: null,
        };
      }

      if (fn === 'cancel_order_and_release_reservations') {
        if (orderStatus === 'cancelled' || orderStatus === 'none') {
          return { data: null, error: { code: '22023', message: 'Order cannot be cancelled.' } };
        }
        if (transfers.some((t) => t.transfer_status === 'in_transit')) {
          return { data: null, error: { code: '22023', message: 'Cannot cancel while transfer is in transit.' } };
        }

        let releasedCount = 0;
        for (const trf of transfers) {
          if (trf.transfer_status === 'pending' || trf.transfer_status === 'completed') {
            const holder = trf.transfer_status === 'completed' ? trf.to_provider_id : trf.from_provider_id;
            const holderInv = findInv(holder, trf.resource_id);
            holderInv.reserved_quantity = Math.max(0, holderInv.reserved_quantity - trf.quantity);
            transactions.push({
              provider_id: holder,
              resource_id: trf.resource_id,
              transaction_type: 'release',
              quantity: trf.quantity,
            });
            if (trf.transfer_status === 'pending') {
              trf.transfer_status = 'cancelled';
            }
            releasedCount += 1;
          }
        }

        orderStatus = 'cancelled';
        allocationStatus = 'cancelled';
        return {
          data: [{ order_id: ORDER_ID, order_status: 'cancelled', released_transactions: releasedCount }],
          error: null,
        };
      }

      return { data: null, error: { message: `Unknown RPC ${fn}` } };
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    state: {
      inventory,
      transactions,
      getOrderStatus: () => orderStatus,
      getLeadId: () => orderLeadId,
    },
  };
}

describe('Stage 4 integration workflows: double allocation, partial handover, duplicate confirmation, and cancellation release', () => {
  it('1. Prevents double allocation on both calculation and confirmation', async () => {
    const { client, state } = createStatefulStage4Supabase();

    // First calculation succeeds
    const calc1 = createMockResponse();
    await handleAdminAllocations(
      { method: 'POST', headers: { authorization: 'Bearer token-admin' }, body: { action: 'calculate' } },
      calc1.res,
      client
    );
    expect(calc1.state.statusCode).toBe(201);

    // Second calculation while pending exists is blocked (409)
    const calc2 = createMockResponse();
    await handleAdminAllocations(
      { method: 'POST', headers: { authorization: 'Bearer token-admin' }, body: { action: 'calculate' } },
      calc2.res,
      client
    );
    expect(calc2.state.statusCode).toBe(409);

    // Confirming without lead provider fails (400)
    const missingLead = createMockResponse();
    await handleAdminAllocations(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { action: 'confirm', allocationId: ALLOC_ID },
      },
      missingLead.res,
      client
    );
    expect(missingLead.state.statusCode).toBe(400);

    // First confirmation succeeds and reserves stock
    const confirm1 = createMockResponse();
    await handleAdminAllocations(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { action: 'confirm', allocationId: ALLOC_ID, leadProviderId: PRV_LEAD_ID },
      },
      confirm1.res,
      client
    );
    expect(confirm1.state.statusCode).toBe(201);
    expect(state.inventory[0].reserved_quantity).toBe(10);
    expect(state.inventory[1].reserved_quantity).toBe(6);

    // Second confirmation of the same allocation is blocked (409) — no double reservation
    const confirm2 = createMockResponse();
    await handleAdminAllocations(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { action: 'confirm', allocationId: ALLOC_ID, leadProviderId: PRV_LEAD_ID },
      },
      confirm2.res,
      client
    );
    expect(confirm2.state.statusCode).toBe(409);
    expect(state.inventory[0].reserved_quantity).toBe(10);
    expect(state.inventory[1].reserved_quantity).toBe(6);
  });

  it('2. Handles partial handover accurately and only transitions to ready_for_dispatch after all receipts complete', async () => {
    const { client, state } = createStatefulStage4Supabase();

    // Calculate -> Confirm -> Approve order
    await handleAdminAllocations(
      { method: 'POST', headers: { authorization: 'Bearer token-admin' }, body: { action: 'calculate' } },
      createMockResponse().res,
      client
    );
    await handleAdminAllocations(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { action: 'confirm', allocationId: ALLOC_ID, leadProviderId: PRV_LEAD_ID },
      },
      createMockResponse().res,
      client
    );

    // Handover before admin order approval is rejected (400)
    const prematureHandover = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-a' },
        body: { action: 'confirm_handover', transferId: TRF_A_ID },
      },
      prematureHandover.res,
      client
    );
    expect(prematureHandover.state.statusCode).toBe(400);

    // Admin approves order -> awaiting_collection
    const approveRes = createMockResponse();
    await handleAdminOrders(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { action: 'approve', orderId: ORDER_ID },
      },
      approveRes.res,
      client
    );
    expect(approveRes.state.statusCode).toBe(200);
    expect(state.getOrderStatus()).toBe('awaiting_collection');

    // Provider A hands over transfer 1 -> order moves to collecting, handover_out logged
    const handA = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-a' },
        body: { action: 'confirm_handover', transferId: TRF_A_ID },
      },
      handA.res,
      client
    );
    expect(handA.state.statusCode).toBe(200);
    expect(state.getOrderStatus()).toBe('collecting');
    expect(state.transactions.some((tx) => tx.transaction_type === 'handover_out' && tx.provider_id === PRV_A_ID)).toBe(true);

    // Lead Provider confirms receipt of transfer 1 while transfer 2 is still pending -> order STAYS in 'collecting' (partial handover)
    const rcptA = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-lead' },
        body: { action: 'confirm_receipt', transferId: TRF_A_ID },
      },
      rcptA.res,
      client
    );
    expect(rcptA.state.statusCode).toBe(200);
    expect(state.getOrderStatus()).toBe('collecting');
    expect(state.transactions.some((tx) => tx.transaction_type === 'receipt_in' && tx.provider_id === PRV_LEAD_ID)).toBe(true);

    // Now Provider B hands over transfer 2 & Lead Provider confirms receipt -> order moves to 'ready_for_dispatch'
    const handB = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-b' },
        body: { action: 'confirm_handover', transferId: TRF_B_ID },
      },
      handB.res,
      client
    );
    expect(handB.state.statusCode).toBe(200);

    const rcptB = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-lead' },
        body: { action: 'confirm_receipt', transferId: TRF_B_ID },
      },
      rcptB.res,
      client
    );
    expect(rcptB.state.statusCode).toBe(200);
    expect(state.getOrderStatus()).toBe('ready_for_dispatch');
  });

  it('3. Prevents duplicate handover and duplicate receipt confirmations (HTTP 409) and unauthorized providers (HTTP 403)', async () => {
    const { client, state } = createStatefulStage4Supabase();

    await handleAdminAllocations(
      { method: 'POST', headers: { authorization: 'Bearer token-admin' }, body: { action: 'calculate' } },
      createMockResponse().res,
      client
    );
    await handleAdminAllocations(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { action: 'confirm', allocationId: ALLOC_ID, leadProviderId: PRV_LEAD_ID },
      },
      createMockResponse().res,
      client
    );
    await handleAdminOrders(
      { method: 'POST', headers: { authorization: 'Bearer token-admin' }, body: { action: 'approve', orderId: ORDER_ID } },
      createMockResponse().res,
      client
    );

    // Wrong provider attempting handover -> 403
    const wrongProvHand = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-b' },
        body: { action: 'confirm_handover', transferId: TRF_A_ID },
      },
      wrongProvHand.res,
      client
    );
    expect(wrongProvHand.state.statusCode).toBe(403);

    // First handover succeeds
    const hand1 = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-a' },
        body: { action: 'confirm_handover', transferId: TRF_A_ID },
      },
      hand1.res,
      client
    );
    expect(hand1.state.statusCode).toBe(200);

    // Duplicate handover blocked with 409
    const hand2 = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-a' },
        body: { action: 'confirm_handover', transferId: TRF_A_ID },
      },
      hand2.res,
      client
    );
    expect(hand2.state.statusCode).toBe(409);

    // First receipt succeeds
    const rcpt1 = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-lead' },
        body: { action: 'confirm_receipt', transferId: TRF_A_ID },
      },
      rcpt1.res,
      client
    );
    expect(rcpt1.state.statusCode).toBe(200);

    // Duplicate receipt blocked with 409
    const rcpt2 = createMockResponse();
    await handleProviderContributions(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-lead' },
        body: { action: 'confirm_receipt', transferId: TRF_A_ID },
      },
      rcpt2.res,
      client
    );
    expect(rcpt2.state.statusCode).toBe(409);

    // Verify exactly one handover_out and one receipt_in were written
    expect(state.transactions.filter((tx) => tx.transaction_type === 'handover_out')).toHaveLength(1);
    expect(state.transactions.filter((tx) => tx.transaction_type === 'receipt_in')).toHaveLength(1);
  });

  it('4. Releases reserved stock and writes release transactions when an order is cancelled', async () => {
    const { client, state } = createStatefulStage4Supabase();

    await handleAdminAllocations(
      { method: 'POST', headers: { authorization: 'Bearer token-admin' }, body: { action: 'calculate' } },
      createMockResponse().res,
      client
    );
    await handleAdminAllocations(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { action: 'confirm', allocationId: ALLOC_ID, leadProviderId: PRV_LEAD_ID },
      },
      createMockResponse().res,
      client
    );

    expect(state.inventory[0].reserved_quantity).toBe(10);
    expect(state.inventory[1].reserved_quantity).toBe(6);

    const cancelRes = createMockResponse();
    await handleAdminOrders(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: {
          action: 'cancel',
          orderId: ORDER_ID,
          reason: 'Beneficiary relocated to another shelter zone.',
        },
      },
      cancelRes.res,
      client
    );

    expect(cancelRes.state.statusCode).toBe(200);
    expect(state.getOrderStatus()).toBe('cancelled');
    expect(state.inventory[0].reserved_quantity).toBe(0);
    expect(state.inventory[1].reserved_quantity).toBe(0);
    expect(state.transactions.filter((tx) => tx.transaction_type === 'release')).toHaveLength(2);
  });

  it('5. Enforces 401 unauthenticated and 403 wrong-role checks across Stage 4 endpoints', async () => {
    const { client } = createStatefulStage4Supabase();

    const unauth = createMockResponse();
    await handleAdminAllocations({ method: 'GET', headers: {} }, unauth.res, client);
    expect(unauth.state.statusCode).toBe(401);

    const benOnAdmin = createMockResponse();
    await handleAdminOrders(
      { method: 'GET', headers: { authorization: 'Bearer token-ben' } },
      benOnAdmin.res,
      client
    );
    expect(benOnAdmin.state.statusCode).toBe(403);

    const benOnProvider = createMockResponse();
    await handleProviderContributions(
      { method: 'GET', headers: { authorization: 'Bearer token-ben' } },
      benOnProvider.res,
      client
    );
    expect(benOnProvider.state.statusCode).toBe(403);
  });
});
