import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { ApiRequest, ApiResponse } from '../../src/server/handlers/_lib/http';
import { handleBeneficiaryRequests } from '../../src/server/handlers/beneficiary/requests';
import { handleProviderInventory } from '../../src/server/handlers/provider/inventory';
import { handleAdminRequests } from '../../src/server/handlers/admin/requests';
import { handleAdminRequestReview } from '../../src/server/handlers/admin/request-review';

const USER_BEN_1 = '10000000-0000-4000-8000-000000000001';
const USER_BEN_2 = '10000000-0000-4000-8000-000000000002';
const USER_PRV_1 = '10000000-0000-4000-8000-000000000003';
const USER_ADMIN = '10000000-0000-4000-8000-000000000004';

const BEN_1_ROW_ID = '20000000-0000-4000-8000-000000000001';
const BEN_2_ROW_ID = '20000000-0000-4000-8000-000000000002';
const PRV_1_ROW_ID = '30000000-0000-4000-8000-000000000001';
const PRV_2_ROW_ID = '30000000-0000-4000-8000-000000000002';

const RES_FOOD_ID = '40000000-0000-4000-8000-000000000001';
const REQ_BEN_1_ID = '50000000-0000-4000-8000-000000000001';
const REQ_BEN_2_ID = '50000000-0000-4000-8000-000000000002';
const REQ_ITEM_ID = '60000000-0000-4000-8000-000000000001';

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

interface MockRpcCall {
  fn: string;
  params: Record<string, unknown>;
}

function createInMemorySupabaseClient() {
  const tokens: Record<string, { id: string; email: string }> = {
    'token-ben-1': { id: USER_BEN_1, email: 'ben1@reliefweave.test' },
    'token-ben-2': { id: USER_BEN_2, email: 'ben2@reliefweave.test' },
    'token-prv-1': { id: USER_PRV_1, email: 'prv1@reliefweave.test' },
    'token-admin': { id: USER_ADMIN, email: 'admin@reliefweave.test' },
  };

  const tables: Record<string, Array<Record<string, unknown>>> = {
    profiles: [
      {
        id: USER_BEN_1,
        full_name: 'Beneficiary One',
        email: 'ben1@reliefweave.test',
        phone: '+15550001001',
        role: 'beneficiary',
        account_status: 'active',
      },
      {
        id: USER_BEN_2,
        full_name: 'Beneficiary Two',
        email: 'ben2@reliefweave.test',
        phone: '+15550001002',
        role: 'beneficiary',
        account_status: 'active',
      },
      {
        id: USER_PRV_1,
        full_name: 'Provider One',
        email: 'prv1@reliefweave.test',
        phone: '+15550001003',
        role: 'provider',
        account_status: 'active',
      },
      {
        id: USER_ADMIN,
        full_name: 'Admin Coordinator',
        email: 'admin@reliefweave.test',
        phone: '+15550001004',
        role: 'admin',
        account_status: 'active',
      },
    ],
    beneficiaries: [
      { id: BEN_1_ROW_ID, user_id: USER_BEN_1, beneficiary_code: 'BEN-000001' },
      { id: BEN_2_ROW_ID, user_id: USER_BEN_2, beneficiary_code: 'BEN-000002' },
    ],
    providers: [
      { id: PRV_1_ROW_ID, user_id: USER_PRV_1, provider_code: 'PRV-000001' },
    ],
    resources: [
      {
        id: RES_FOOD_ID,
        resource_code: 'RES-FOOD',
        resource_name: 'Food Packets',
        category: 'food',
        unit: 'packets',
        description: 'Ready-to-eat meals',
        is_active: true,
      },
    ],
    relief_requests: [
      {
        id: REQ_BEN_1_ID,
        request_code: 'REQ-000001',
        beneficiary_id: BEN_1_ROW_ID,
        request_status: 'submitted',
        priority: 'urgent',
        family_size: 4,
        address: '101 North Shelter Rd',
        additional_notes: null,
        household_summary: { contact_name: 'Beneficiary One', infants_count: 1, elderly_count: 0 },
        submitted_at: '2026-01-01T10:00:00.000Z',
        reviewed_by: null,
        reviewed_at: null,
        review_reason: null,
      },
      {
        id: REQ_BEN_2_ID,
        request_code: 'REQ-000002',
        beneficiary_id: BEN_2_ROW_ID,
        request_status: 'submitted',
        priority: 'standard',
        family_size: 2,
        address: '202 South Shelter Rd',
        additional_notes: null,
        household_summary: { contact_name: 'Beneficiary Two', infants_count: 0, elderly_count: 1 },
        submitted_at: '2026-01-01T11:00:00.000Z',
        reviewed_by: null,
        reviewed_at: null,
        review_reason: null,
      },
    ],
    request_items: [
      {
        id: REQ_ITEM_ID,
        request_id: REQ_BEN_1_ID,
        resource_id: RES_FOOD_ID,
        requested_quantity: 8,
        approved_quantity: 0,
        allocated_quantity: 0,
        unit: 'packets',
      },
    ],
    inventory: [],
    inventory_transactions: [],
    audit_logs: [],
  };

  const submittedIdempotencyKeys = new Set<string>();
  const rpcCalls: MockRpcCall[] = [];
  let reqSeq = 3;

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
      order(_col: string, _opts?: { ascending?: boolean }) {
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
      rpcCalls.push({ fn, params });

      if (fn === 'submit_relief_request') {
        const key = `${String(params.p_beneficiary_id)}::${String(params.p_idempotency_key)}`;
        if (submittedIdempotencyKeys.has(key)) {
          return {
            data: null,
            error: {
              code: '23505',
              message: 'Duplicate submission: this relief request has already been submitted.',
            },
          };
        }
        submittedIdempotencyKeys.add(key);
        const code = `REQ-${String(reqSeq++).padStart(6, '0')}`;
        return {
          data: [
            {
              request_id: '70000000-0000-4000-8000-000000000001',
              request_code: code,
              request_status: 'submitted',
              submitted_at: '2026-01-02T09:00:00.000Z',
            },
          ],
          error: null,
        };
      }

      if (fn === 'add_provider_stock') {
        return {
          data: [
            {
              inventory_id: '80000000-0000-4000-8000-000000000001',
              transaction_id: '90000000-0000-4000-8000-000000000001',
              total_quantity: Number(params.p_quantity),
              reserved_quantity: 0,
              available_quantity: Number(params.p_quantity),
            },
          ],
          error: null,
        };
      }

      if (fn === 'review_relief_request') {
        return {
          data: [
            {
              request_id: params.p_request_id,
              request_status: params.p_decision,
              reviewed_by: params.p_admin_profile_id,
              reviewed_at: '2026-01-02T12:00:00.000Z',
              review_reason: params.p_reason,
            },
          ],
          error: null,
        };
      }

      if (fn === 'adjust_request_item_quantity') {
        return {
          data: [
            {
              request_item_id: params.p_request_item_id,
              approved_quantity: params.p_approved_quantity,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: { message: `Unknown RPC ${fn}` } };
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    rpcCalls,
  };
}

describe('Stage 3 API integration workflows and authorization boundaries', () => {
  it('1. Rejects duplicate relief request submissions with the same idempotency key (HTTP 409)', async () => {
    const { client } = createInMemorySupabaseClient();
    const payload = {
      idempotencyKey: 'idem-key-unique-0001',
      contactName: 'Beneficiary One',
      contactPhone: '+1 555 000 1001',
      address: '101 North Shelter Rd, Bay City',
      priority: 'urgent',
      familySize: 4,
      infantsCount: 1,
      elderlyCount: 0,
      items: [{ resourceId: RES_FOOD_ID, requestedQuantity: 6 }],
    };

    const req1: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-ben-1' },
      body: payload,
    };
    const res1 = createMockResponse();
    await handleBeneficiaryRequests(req1, res1.res, client);
    expect(res1.state.statusCode).toBe(201);
    expect((res1.state.body as { request: { request_code: string } }).request.request_code).toMatch(
      /^REQ-\d{6}$/
    );

    // Repeat submission with identical idempotencyKey
    const req2: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-ben-1' },
      body: payload,
    };
    const res2 = createMockResponse();
    await handleBeneficiaryRequests(req2, res2.res, client);
    expect(res2.state.statusCode).toBe(409);
    expect((res2.state.body as { code?: string }).code).toBe('DUPLICATE_SUBMISSION');
  });

  it('2. Blocks a provider from adding stock for another provider (HTTP 403)', async () => {
    const { client, rpcCalls } = createInMemorySupabaseClient();

    const spoofedReq: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-prv-1' },
      body: {
        providerId: PRV_2_ROW_ID,
        resourceId: RES_FOOD_ID,
        quantity: 25,
      },
    };
    const spoofedRes = createMockResponse();
    await handleProviderInventory(spoofedReq, spoofedRes.res, client);

    expect(spoofedRes.state.statusCode).toBe(403);
    expect(rpcCalls.length).toBe(0);

    // Adding stock for own provider succeeds and binds server-side provider ID
    const validReq: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-prv-1' },
      body: {
        resourceId: RES_FOOD_ID,
        quantity: 25,
        notes: 'Morning delivery',
      },
    };
    const validRes = createMockResponse();
    await handleProviderInventory(validReq, validRes.res, client);

    expect(validRes.state.statusCode).toBe(201);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe('add_provider_stock');
    expect(rpcCalls[0].params.p_provider_id).toBe(PRV_1_ROW_ID);
  });

  it('3. Blocks a beneficiary from viewing another beneficiary’s relief request (HTTP 403)', async () => {
    const { client } = createInMemorySupabaseClient();

    // Beneficiary 1 attempting to view Beneficiary 2's request
    const crossReq: ApiRequest = {
      method: 'GET',
      headers: { authorization: 'Bearer token-ben-1' },
      query: { id: REQ_BEN_2_ID },
    };
    const crossRes = createMockResponse();
    await handleBeneficiaryRequests(crossReq, crossRes.res, client);

    expect(crossRes.state.statusCode).toBe(403);

    // Beneficiary 1 viewing their own request succeeds
    const ownReq: ApiRequest = {
      method: 'GET',
      headers: { authorization: 'Bearer token-ben-1' },
      query: { id: REQ_BEN_1_ID },
    };
    const ownRes = createMockResponse();
    await handleBeneficiaryRequests(ownReq, ownRes.res, client);

    expect(ownRes.state.statusCode).toBe(200);
    expect((ownRes.state.body as { request: { id: string } }).request.id).toBe(REQ_BEN_1_ID);
  });

  it('4. Requires a written reason when an administrator rejects a relief request', async () => {
    const { client, rpcCalls } = createInMemorySupabaseClient();

    const missingReasonReq: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-admin' },
      body: {
        action: 'review',
        requestId: REQ_BEN_1_ID,
        decision: 'rejected',
        reason: '',
      },
    };
    const missingReasonRes = createMockResponse();
    await handleAdminRequestReview(missingReasonReq, missingReasonRes.res, client);

    expect(missingReasonRes.state.statusCode).toBe(400);
    const errBody = missingReasonRes.state.body as { fieldErrors?: Record<string, string> };
    expect(errBody.fieldErrors?.reason).toBeTruthy();
    expect(rpcCalls).toHaveLength(0);

    // Valid rejection with reason succeeds and invokes audited RPC
    const validRejectReq: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-admin' },
      body: {
        action: 'review',
        requestId: REQ_BEN_1_ID,
        decision: 'rejected',
        reason: 'Duplicate request already covered by active regional relief dispatch.',
      },
    };
    const validRejectRes = createMockResponse();
    await handleAdminRequestReview(validRejectReq, validRejectRes.res, client);

    expect(validRejectRes.state.statusCode).toBe(200);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe('review_relief_request');
    expect(rpcCalls[0].params.p_decision).toBe('rejected');
  });

  it('5. Requires an explanation for admin approved_quantity adjustments and records via RPC', async () => {
    const { client, rpcCalls } = createInMemorySupabaseClient();

    const missingExplReq: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-admin' },
      body: {
        action: 'adjust_item',
        requestId: REQ_BEN_1_ID,
        requestItemId: REQ_ITEM_ID,
        approvedQuantity: 5,
        explanation: '   ',
      },
    };
    const missingExplRes = createMockResponse();
    await handleAdminRequestReview(missingExplReq, missingExplRes.res, client);
    expect(missingExplRes.state.statusCode).toBe(400);
    expect(rpcCalls).toHaveLength(0);

    const validAdjReq: ApiRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer token-admin' },
      body: {
        action: 'adjust_item',
        requestId: REQ_BEN_1_ID,
        requestItemId: REQ_ITEM_ID,
        approvedQuantity: 5,
        explanation: 'Adjusted quantity to match verified household size of 4.',
      },
    };
    const validAdjRes = createMockResponse();
    await handleAdminRequestReview(validAdjReq, validAdjRes.res, client);
    expect(validAdjRes.state.statusCode).toBe(200);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe('adjust_request_item_quantity');
  });

  it('6. Enforces authentication (401) and strict role boundaries (403) across Stage 3 routes', async () => {
    const { client } = createInMemorySupabaseClient();

    // Missing token -> 401
    const unauthRes = createMockResponse();
    await handleAdminRequests({ method: 'GET', headers: {} }, unauthRes.res, client);
    expect(unauthRes.state.statusCode).toBe(401);

    // Beneficiary trying to call provider inventory -> 403
    const benToPrvRes = createMockResponse();
    await handleProviderInventory(
      { method: 'GET', headers: { authorization: 'Bearer token-ben-1' } },
      benToPrvRes.res,
      client
    );
    expect(benToPrvRes.state.statusCode).toBe(403);

    // Provider trying to call admin review -> 403
    const prvToAdminRes = createMockResponse();
    await handleAdminRequestReview(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-prv-1' },
        body: {
          action: 'review',
          requestId: REQ_BEN_1_ID,
          decision: 'approved',
          reason: 'Should never be accepted from provider role.',
        },
      },
      prvToAdminRes.res,
      client
    );
    expect(prvToAdminRes.state.statusCode).toBe(403);
  });
});
