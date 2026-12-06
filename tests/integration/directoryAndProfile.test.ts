import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { ApiResponse } from '../../src/server/handlers/_lib/http';
import { handleAdminBeneficiaries } from '../../src/server/handlers/admin/beneficiaries/index';
import { handleAdminBeneficiaryUpdate } from '../../src/server/handlers/admin/beneficiaries/update';
import { handleAdminProviders } from '../../src/server/handlers/admin/providers/index';
import { handleAdminProviderUpdate } from '../../src/server/handlers/admin/providers/update';
import { handleAdminInventory } from '../../src/server/handlers/admin/inventory';
import { handleAdminOperations } from '../../src/server/handlers/admin/operations';
import { handleAdminAnalytics } from '../../src/server/handlers/admin/analytics';
import { handleBeneficiaryProfile } from '../../src/server/handlers/beneficiary/profile';

const USER_ADMIN = '10000000-0000-4000-8000-000000000040';
const USER_PROVIDER = '10000000-0000-4000-8000-000000000041';
const USER_BEN_A = '10000000-0000-4000-8000-000000000042';
const USER_BEN_B = '10000000-0000-4000-8000-000000000043';

const PRV_ID = '20000000-0000-4000-8000-000000000041';
const BEN_A_ID = '20000000-0000-4000-8000-000000000042';
const BEN_B_ID = '20000000-0000-4000-8000-000000000043';

const RES_FOOD_ID = '30000000-0000-4000-8000-000000000041';
const RES_WATER_ID = '30000000-0000-4000-8000-000000000042';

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

function createStatefulDirectorySupabase() {
  const tokens: Record<string, { id: string; email: string }> = {
    'token-admin': { id: USER_ADMIN, email: 'admin@reliefweave.test' },
    'token-provider': { id: USER_PROVIDER, email: 'provider@reliefweave.test' },
    'token-ben-a': { id: USER_BEN_A, email: 'asha@reliefweave.test' },
    'token-ben-b': { id: USER_BEN_B, email: 'ravi@reliefweave.test' },
  };

  const profiles: Array<Record<string, unknown>> = [
    {
      id: USER_ADMIN,
      full_name: 'Admin Coordinator',
      email: 'admin@reliefweave.test',
      phone: '+91 90000 00001',
      role: 'admin',
      account_status: 'active',
    },
    {
      id: USER_PROVIDER,
      full_name: 'Maya Relief Lead',
      email: 'provider@reliefweave.test',
      phone: '+91 90000 00002',
      role: 'provider',
      account_status: 'active',
    },
    {
      id: USER_BEN_A,
      full_name: 'Asha Devi',
      email: 'asha@reliefweave.test',
      phone: '+91 98765 11111',
      role: 'beneficiary',
      account_status: 'active',
    },
    {
      id: USER_BEN_B,
      full_name: 'Ravi Kumar',
      email: 'ravi@reliefweave.test',
      phone: '+91 98765 22222',
      role: 'beneficiary',
      account_status: 'active',
    },
  ];

  const providers: Array<Record<string, unknown>> = [
    {
      id: PRV_ID,
      user_id: USER_PROVIDER,
      provider_code: 'PRV-000001',
      organisation_name: 'RESQ Depot',
      city: 'Chennai',
      state: 'Tamil Nadu',
      verification_status: 'pending',
      availability_status: 'available',
      created_at: '2026-06-01T08:00:00.000Z',
    },
  ];

  const beneficiaries: Array<Record<string, unknown>> = [
    {
      id: BEN_A_ID,
      user_id: USER_BEN_A,
      beneficiary_code: 'BEN-000001',
      address: '12 Old Harbour Rd',
      city: 'Chennai',
      state: 'Tamil Nadu',
      postal_code: '600001',
      verification_status: 'verified',
      created_at: '2026-06-01T08:00:00.000Z',
    },
    {
      id: BEN_B_ID,
      user_id: USER_BEN_B,
      beneficiary_code: 'BEN-000002',
      address: '45 Temple St',
      city: 'Madurai',
      state: 'Tamil Nadu',
      postal_code: '625001',
      verification_status: 'pending',
      created_at: '2026-06-01T09:00:00.000Z',
    },
  ];

  const resources: Array<Record<string, unknown>> = [
    { id: RES_FOOD_ID, resource_code: 'RES-FOOD', resource_name: 'Food Packets', unit: 'packets', is_active: true },
    { id: RES_WATER_ID, resource_code: 'RES-WATER', resource_name: 'Drinking Water', unit: 'liters', is_active: true },
  ];

  const inventory: Array<Record<string, unknown>> = [
    {
      id: 'inv-1',
      provider_id: PRV_ID,
      resource_id: RES_FOOD_ID,
      total_quantity: 20,
      reserved_quantity: 5,
      available_quantity: 15,
      updated_at: '2026-06-01T10:00:00.000Z',
    },
    {
      id: 'inv-2',
      provider_id: PRV_ID,
      resource_id: RES_WATER_ID,
      total_quantity: 50,
      reserved_quantity: 10,
      available_quantity: 40,
      updated_at: '2026-06-01T10:05:00.000Z',
    },
  ];

  const reliefRequests: Array<Record<string, unknown>> = [
    { id: 'req-1', beneficiary_id: BEN_A_ID, request_status: 'submitted' },
    { id: 'req-2', beneficiary_id: BEN_A_ID, request_status: 'approved' },
    { id: 'req-3', beneficiary_id: BEN_B_ID, request_status: 'delivered' },
  ];

  const allocations: Array<Record<string, unknown>> = [
    { id: 'alc-1', allocation_status: 'pending' },
    { id: 'alc-2', allocation_status: 'confirmed' },
  ];

  const orders: Array<Record<string, unknown>> = [
    { id: 'ord-1', order_status: 'awaiting_collection' },
    { id: 'ord-2', order_status: 'ready_for_dispatch' },
  ];

  const stockTransfers: Array<Record<string, unknown>> = [
    { id: 'trf-1', transfer_status: 'pending' },
    { id: 'trf-2', transfer_status: 'in_transit' },
    { id: 'trf-3', transfer_status: 'completed' },
  ];

  const auditLogs: Array<Record<string, unknown>> = [];

  const tables: Record<string, Array<Record<string, unknown>>> = {
    profiles,
    providers,
    beneficiaries,
    resources,
    inventory,
    relief_requests: reliefRequests,
    request_items: [],
    allocations,
    allocation_items: [],
    orders,
    deliveries: [],
    stock_transfers: stockTransfers,
    audit_logs: auditLogs,
  };

  function buildQuery(tableName: string) {
    const table = tables[tableName] ?? [];
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let pendingUpdate: Record<string, unknown> | null = null;
    let pendingInsert: Record<string, unknown> | null = null;
    let rowLimit: number | null = null;

    const getMatchingRows = () => {
      const matched = table.filter((row) => filters.every((fn) => fn(row)));
      return rowLimit !== null ? matched.slice(0, rowLimit) : matched;
    };

    const execute = () => {
      if (pendingInsert) {
        const inserted = {
          id: `row-${table.length + 1}`,
          created_at: '2026-06-01T12:00:00.000Z',
          ...pendingInsert,
        };
        table.push(inserted);
        return [inserted];
      }
      if (pendingUpdate) {
        const matched = getMatchingRows();
        for (const row of matched) {
          Object.assign(row, pendingUpdate);
        }
        return matched;
      }
      return getMatchingRows();
    };

    const builder = {
      select(_cols?: string) {
        return builder;
      },
      update(payload: Record<string, unknown>) {
        pendingUpdate = payload;
        return builder;
      },
      insert(payload: Record<string, unknown>) {
        pendingInsert = payload;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((row) => row[col] === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((row) => vals.includes(row[col]));
        return builder;
      },
      order() {
        return builder;
      },
      limit(count: number) {
        rowLimit = count;
        return builder;
      },
      async maybeSingle<T>() {
        const result = execute();
        return { data: (result[0] ?? null) as T | null, error: null };
      },
      then<TResult1 = { data: unknown[]; error: null }>(
        onfulfilled?: (value: { data: unknown[]; error: null }) => TResult1 | PromiseLike<TResult1>
      ) {
        const result = execute();
        return Promise.resolve({ data: result, error: null }).then(onfulfilled);
      },
    };
    return builder;
  }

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
  };

  return {
    client: client as unknown as SupabaseClient,
    state: { profiles, providers, beneficiaries, auditLogs },
  };
}

describe('Directory pages & beneficiary profile integration tests', () => {
  it('blocks a beneficiary from updating another beneficiary profile or modifying immutable fields', async () => {
    const { client, state } = createStatefulDirectorySupabase();

    // Beneficiary A attempts to target Beneficiary B by beneficiaryId -> 403
    const crossIdAttempt = createMockResponse();
    await handleBeneficiaryProfile(
      {
        method: 'PUT',
        headers: { authorization: 'Bearer token-ben-a' },
        body: {
          beneficiaryId: BEN_B_ID,
          fullName: 'Tampered Name',
          phone: '+91 98765 99999',
          address: '999 Hacked Lane',
          city: 'Madurai',
          state: 'Tamil Nadu',
          postalCode: '625001',
        },
      },
      crossIdAttempt.res,
      client
    );
    expect(crossIdAttempt.state.statusCode).toBe(403);
    expect(state.beneficiaries[1].address).toBe('45 Temple St');
    expect(state.profiles[3].full_name).toBe('Ravi Kumar');

    // Beneficiary A attempts to target Beneficiary B by userId -> 403
    const crossUserAttempt = createMockResponse();
    await handleBeneficiaryProfile(
      {
        method: 'PUT',
        headers: { authorization: 'Bearer token-ben-a' },
        body: {
          userId: USER_BEN_B,
          fullName: 'Tampered Name',
          phone: '+91 98765 99999',
          address: '999 Hacked Lane',
          city: 'Madurai',
          state: 'Tamil Nadu',
          postalCode: '625001',
        },
      },
      crossUserAttempt.res,
      client
    );
    expect(crossUserAttempt.state.statusCode).toBe(403);

    // Beneficiary A attempts to alter role, verification_status, or beneficiary_code -> 403
    for (const forbidden of [
      { role: 'admin' },
      { verification_status: 'verified' },
      { beneficiary_code: 'BEN-999999' },
    ]) {
      const immutableAttempt = createMockResponse();
      await handleBeneficiaryProfile(
        {
          method: 'PUT',
          headers: { authorization: 'Bearer token-ben-a' },
          body: {
            fullName: 'Asha Devi',
            phone: '+91 98765 11111',
            address: '12 Old Harbour Rd',
            city: 'Chennai',
            state: 'Tamil Nadu',
            postalCode: '600001',
            ...forbidden,
          },
        },
        immutableAttempt.res,
        client
      );
      expect(immutableAttempt.state.statusCode).toBe(403);
    }

    // Beneficiary A can update their own profile with valid phone and postal code
    const ownUpdate = createMockResponse();
    await handleBeneficiaryProfile(
      {
        method: 'PUT',
        headers: { authorization: 'Bearer token-ben-a' },
        body: {
          fullName: 'Asha Devi Updated',
          phone: '+91 98765 44444',
          address: '22 Coastal Relief Camp',
          city: 'Chennai',
          state: 'Tamil Nadu',
          postalCode: '600002',
        },
      },
      ownUpdate.res,
      client
    );
    expect(ownUpdate.state.statusCode).toBe(200);
    expect(state.profiles[2].full_name).toBe('Asha Devi Updated');
    expect(state.profiles[2].phone).toBe('+91 98765 44444');
    expect(state.beneficiaries[0].postal_code).toBe('600002');
    // Beneficiary B remains untouched
    expect(state.beneficiaries[1].postal_code).toBe('625001');

    // Invalid phone & postal code returns 400 with fieldErrors
    const badFormat = createMockResponse();
    await handleBeneficiaryProfile(
      {
        method: 'PUT',
        headers: { authorization: 'Bearer token-ben-a' },
        body: {
          fullName: 'Asha Devi',
          phone: '123',
          address: '22 Coastal Relief Camp',
          city: 'Chennai',
          state: 'Tamil Nadu',
          postalCode: '@@',
        },
      },
      badFormat.res,
      client
    );
    expect(badFormat.state.statusCode).toBe(400);
    const badBody = badFormat.state.body as { fieldErrors?: Record<string, string> };
    expect(badBody.fieldErrors?.phone).toBeTruthy();
    expect(badBody.fieldErrors?.postalCode).toBeTruthy();
  });

  it('blocks unauthenticated and non-admin callers on all admin directory, inventory, and operations endpoints', async () => {
    const { client } = createStatefulDirectorySupabase();

    const endpoints: Array<{
      invoke: (headers: Record<string, string>) => Promise<MockResponseState>;
    }> = [
      {
        invoke: async (headers) => {
          const mock = createMockResponse();
          await handleAdminBeneficiaries({ method: 'GET', headers }, mock.res, client);
          return mock.state;
        },
      },
      {
        invoke: async (headers) => {
          const mock = createMockResponse();
          await handleAdminBeneficiaryUpdate(
            {
              method: 'POST',
              headers,
              body: { beneficiaryId: BEN_B_ID, verificationStatus: 'verified' },
            },
            mock.res,
            client
          );
          return mock.state;
        },
      },
      {
        invoke: async (headers) => {
          const mock = createMockResponse();
          await handleAdminProviders({ method: 'GET', headers }, mock.res, client);
          return mock.state;
        },
      },
      {
        invoke: async (headers) => {
          const mock = createMockResponse();
          await handleAdminProviderUpdate(
            {
              method: 'POST',
              headers,
              body: { providerId: PRV_ID, verificationStatus: 'verified' },
            },
            mock.res,
            client
          );
          return mock.state;
        },
      },
      {
        invoke: async (headers) => {
          const mock = createMockResponse();
          await handleAdminInventory({ method: 'GET', headers }, mock.res, client);
          return mock.state;
        },
      },
      {
        invoke: async (headers) => {
          const mock = createMockResponse();
          await handleAdminOperations({ method: 'GET', headers }, mock.res, client);
          return mock.state;
        },
      },
    ];

    for (const endpoint of endpoints) {
      expect((await endpoint.invoke({})).statusCode).toBe(401);
      expect((await endpoint.invoke({ authorization: 'Bearer token-ben-a' })).statusCode).toBe(403);
      expect((await endpoint.invoke({ authorization: 'Bearer token-provider' })).statusCode).toBe(403);
    }
  });

  it('updates provider verification/availability and writes an audit_logs row with actor and old/new values', async () => {
    const { client, state } = createStatefulDirectorySupabase();

    // Admin cannot pass stock quantities to /api/admin/providers/update
    const stockEditAttempt = createMockResponse();
    await handleAdminProviderUpdate(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: {
          providerId: PRV_ID,
          verificationStatus: 'verified',
          total_quantity: 999,
        },
      },
      stockEditAttempt.res,
      client
    );
    expect(stockEditAttempt.state.statusCode).toBe(403);

    // Valid status change writes audit_logs row
    const updateRes = createMockResponse();
    await handleAdminProviderUpdate(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: {
          providerId: PRV_ID,
          verificationStatus: 'verified',
          availabilityStatus: 'limited',
        },
      },
      updateRes.res,
      client
    );
    expect(updateRes.state.statusCode).toBe(200);
    expect(state.providers[0].verification_status).toBe('verified');
    expect(state.providers[0].availability_status).toBe('limited');

    expect(state.auditLogs).toHaveLength(1);
    const audit = state.auditLogs[0];
    expect(audit.actor_id).toBe(USER_ADMIN);
    expect(audit.actor_role).toBe('admin');
    expect(audit.entity_type).toBe('provider');
    expect(audit.entity_id).toBe(PRV_ID);
    expect(audit.metadata).toEqual({
      provider_code: 'PRV-000001',
      organisation_name: 'RESQ Depot',
      old_values: {
        verification_status: 'pending',
        availability_status: 'available',
      },
      new_values: {
        verification_status: 'verified',
        availability_status: 'limited',
      },
    });
  });

  it('returns live admin beneficiaries (only role = beneficiary), inventory totals/filter, and operations counts', async () => {
    const { client, state } = createStatefulDirectorySupabase();

    // Add a stray beneficiaries row linked to an admin profile (e.g. promoted account)
    state.beneficiaries.push({
      id: '20000000-0000-4000-8000-000000000099',
      user_id: USER_ADMIN,
      beneficiary_code: 'BEN-999999',
      address: 'HQ',
      city: 'Chennai',
      state: 'Tamil Nadu',
      postal_code: '600001',
      verification_status: 'verified',
      created_at: '2026-06-01T10:00:00.000Z',
    });

    // Unfiltered beneficiaries list must exclude the admin profile row
    const allBenRes = createMockResponse();
    await handleAdminBeneficiaries(
      { method: 'GET', headers: { authorization: 'Bearer token-admin' } },
      allBenRes.res,
      client
    );
    expect(allBenRes.state.statusCode).toBe(200);
    const allBenBody = allBenRes.state.body as {
      beneficiaries: Array<{ beneficiary_code: string; user_id: string }>;
      totalCount: number;
    };
    expect(allBenBody.totalCount).toBe(2);
    expect(allBenBody.beneficiaries).toHaveLength(2);
    expect(allBenBody.beneficiaries.some((b) => b.user_id === USER_ADMIN)).toBe(false);

    // Beneficiaries search by name or code
    const benRes = createMockResponse();
    await handleAdminBeneficiaries(
      { method: 'GET', headers: { authorization: 'Bearer token-admin' }, query: { search: 'BEN-000001' } },
      benRes.res,
      client
    );
    expect(benRes.state.statusCode).toBe(200);
    const benBody = benRes.state.body as {
      beneficiaries: Array<{ beneficiary_code: string; full_name: string; request_count: number }>;
      totalCount: number;
    };
    expect(benBody.totalCount).toBe(2);
    expect(benBody.beneficiaries).toHaveLength(1);
    expect(benBody.beneficiaries[0].full_name).toBe('Asha Devi');
    expect(benBody.beneficiaries[0].request_count).toBe(2);

    // Inventory totals & resource filter
    const invRes = createMockResponse();
    await handleAdminInventory(
      {
        method: 'GET',
        headers: { authorization: 'Bearer token-admin' },
        query: { resourceId: RES_FOOD_ID },
      },
      invRes.res,
      client
    );
    expect(invRes.state.statusCode).toBe(200);
    const invBody = invRes.state.body as {
      resourceTotals: Array<{ resource_code: string; available_quantity: number }>;
      rows: Array<{ provider_code: string; resource_id: string }>;
    };
    expect(invBody.resourceTotals).toHaveLength(2);
    expect(invBody.rows).toHaveLength(1);
    expect(invBody.rows[0].resource_id).toBe(RES_FOOD_ID);

    // Live operations summary counts
    const opsRes = createMockResponse();
    await handleAdminOperations(
      { method: 'GET', headers: { authorization: 'Bearer token-admin' } },
      opsRes.res,
      client
    );
    expect(opsRes.state.statusCode).toBe(200);
    const opsBody = opsRes.state.body as {
      totalRequests: number;
      totalOrders: number;
      allocationsPendingConfirmation: number;
      transfersAwaitingHandover: number;
      transfersAwaitingReceipt: number;
      transfersAwaitingTotal: number;
    };
    expect(opsBody.totalRequests).toBe(3);
    expect(opsBody.totalOrders).toBe(2);
    expect(opsBody.allocationsPendingConfirmation).toBe(1);
    expect(opsBody.transfersAwaitingHandover).toBe(1);
    expect(opsBody.transfersAwaitingReceipt).toBe(1);
    expect(opsBody.transfersAwaitingTotal).toBe(2);
  });

  it('rejects invalid statuses and extra fields on beneficiary verification update, writes audit_logs, and surfaces in Analytics Recent Audit Activity', async () => {
    const { client, state } = createStatefulDirectorySupabase();

    // Non-admin cannot call /api/admin/beneficiaries/update (401 & 403)
    const unauth = createMockResponse();
    await handleAdminBeneficiaryUpdate(
      {
        method: 'POST',
        headers: {},
        body: { beneficiaryId: BEN_B_ID, verificationStatus: 'verified' },
      },
      unauth.res,
      client
    );
    expect(unauth.state.statusCode).toBe(401);

    const benAttempt = createMockResponse();
    await handleAdminBeneficiaryUpdate(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-ben-a' },
        body: { beneficiaryId: BEN_B_ID, verificationStatus: 'verified' },
      },
      benAttempt.res,
      client
    );
    expect(benAttempt.state.statusCode).toBe(403);

    // Invalid status is rejected (400)
    const invalidStatus = createMockResponse();
    await handleAdminBeneficiaryUpdate(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { beneficiaryId: BEN_B_ID, verificationStatus: 'approved' },
      },
      invalidStatus.res,
      client
    );
    expect(invalidStatus.state.statusCode).toBe(400);
    expect(state.beneficiaries[1].verification_status).toBe('pending');
    expect(state.auditLogs).toHaveLength(0);

    // Extra disallowed fields (name, phone, address, role, beneficiary_code) are rejected (403)
    const extraField = createMockResponse();
    await handleAdminBeneficiaryUpdate(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: {
          beneficiaryId: BEN_B_ID,
          verificationStatus: 'verified',
          fullName: 'Modified Name',
        },
      },
      extraField.res,
      client
    );
    expect(extraField.state.statusCode).toBe(403);
    expect(state.profiles[3].full_name).toBe('Ravi Kumar');

    // Valid admin update changes ONLY verification_status and writes audit_logs
    const validUpdate = createMockResponse();
    await handleAdminBeneficiaryUpdate(
      {
        method: 'POST',
        headers: { authorization: 'Bearer token-admin' },
        body: { beneficiaryId: BEN_B_ID, verificationStatus: 'verified' },
      },
      validUpdate.res,
      client
    );
    expect(validUpdate.state.statusCode).toBe(200);
    expect(state.beneficiaries[1].verification_status).toBe('verified');
    expect(state.beneficiaries[1].beneficiary_code).toBe('BEN-000002');
    expect(state.beneficiaries[1].address).toBe('45 Temple St');
    expect(state.profiles[3].full_name).toBe('Ravi Kumar');
    expect(state.profiles[3].phone).toBe('+91 98765 22222');
    expect(state.profiles[3].role).toBe('beneficiary');

    expect(state.auditLogs).toHaveLength(1);
    const audit = state.auditLogs[0];
    expect(audit.actor_id).toBe(USER_ADMIN);
    expect(audit.actor_role).toBe('admin');
    expect(audit.action).toBe('beneficiary_verification_updated');
    expect(audit.entity_type).toBe('beneficiary');
    expect(audit.entity_id).toBe(BEN_B_ID);
    expect(audit.metadata).toEqual({
      beneficiary_code: 'BEN-000002',
      old_values: { verification_status: 'pending' },
      new_values: { verification_status: 'verified' },
    });

    // Appears in Recent Audit Activity on Analytics
    const analyticsRes = createMockResponse();
    await handleAdminAnalytics(
      { method: 'GET', headers: { authorization: 'Bearer token-admin' } },
      analyticsRes.res,
      client
    );
    expect(analyticsRes.state.statusCode).toBe(200);
    const analyticsBody = analyticsRes.state.body as {
      recentActivity: Array<{
        actor_name: string;
        action: string;
        entity_type: string;
        entity_id: string;
      }>;
    };
    expect(analyticsBody.recentActivity).toHaveLength(1);
    expect(analyticsBody.recentActivity[0]).toMatchObject({
      actor_name: 'Admin Coordinator',
      action: 'beneficiary_verification_updated',
      entity_type: 'beneficiary',
      entity_id: BEN_B_ID,
    });
  });
});
