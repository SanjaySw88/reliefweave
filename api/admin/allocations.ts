import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import {
  calculateAllocationSchema,
  cancelAllocationSchema,
  confirmAllocationSchema,
} from '../../src/utils/stage4Validation.ts';

interface RawResourceRow {
  id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  is_active: boolean;
}

interface RawProviderRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
  city: string | null;
  state: string | null;
  availability_status: string;
}

interface RawProfileRow {
  id: string;
  full_name: string;
}

interface RawInventoryRow {
  provider_id: string;
  resource_id: string;
  available_quantity: number;
}

interface RawRequestRow {
  id: string;
  request_code: string;
  beneficiary_id: string;
  request_status: string;
  priority: 'standard' | 'urgent';
  address: string;
}

interface RawBeneficiaryRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
}

interface RawRequestItemRow {
  id: string;
  request_id: string;
  resource_id: string;
  requested_quantity: number;
  approved_quantity: number;
  allocated_quantity: number;
  unit: string;
}

interface RawAllocationRow {
  id: string;
  allocation_code: string;
  request_id: string;
  allocation_status: string;
  calculation_batch_id: string | null;
  notes: string | null;
  cancellation_reason: string | null;
  allocated_at: string;
  confirmed_at: string | null;
}

interface RawAllocationItemRow {
  id: string;
  allocation_id: string;
  request_item_id: string;
  provider_id: string;
  resource_id: string;
  calculated_quantity: number | null;
  allocated_quantity: number;
  unit: string;
  item_status: string;
}

export async function handleAdminAllocations(
  req: ApiRequest,
  res: ApiResponse,
  clientOverride?: SupabaseClient
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const auth = await authenticateApiRequest(req, ['admin'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  if (req.method === 'GET') {
    const [
      { data: rawResources, error: resErr },
      { data: rawProviders, error: prvErr },
      { data: rawInventory, error: invErr },
      { data: rawRequests, error: reqErr },
      { data: rawAllocations, error: allocErr },
    ] = await Promise.all([
      auth.client
        .from('resources')
        .select('id, resource_code, resource_name, unit, is_active')
        .eq('is_active', true)
        .order('resource_code', { ascending: true }),
      auth.client
        .from('providers')
        .select('id, user_id, provider_code, organisation_name, city, state, availability_status')
        .order('provider_code', { ascending: true }),
      auth.client
        .from('inventory')
        .select('provider_id, resource_id, available_quantity'),
      auth.client
        .from('relief_requests')
        .select('id, request_code, beneficiary_id, request_status, priority, address'),
      auth.client
        .from('allocations')
        .select(
          'id, allocation_code, request_id, allocation_status, calculation_batch_id, notes, cancellation_reason, allocated_at, confirmed_at'
        )
        .order('allocated_at', { ascending: false }),
    ]);

    if (resErr || prvErr || invErr || reqErr || allocErr) {
      res.status(500).json({ error: 'Unable to load allocation workspace data.' });
      return;
    }

    const resources = (rawResources ?? []) as RawResourceRow[];
    const providers = (rawProviders ?? []) as RawProviderRow[];
    const inventory = (rawInventory ?? []) as RawInventoryRow[];
    const requests = (rawRequests ?? []) as RawRequestRow[];
    const allocations = (rawAllocations ?? []) as RawAllocationRow[];

    const requestIds = requests.map((r) => r.id);
    const allocationIds = allocations.map((a) => a.id);
    const beneficiaryIds = Array.from(new Set(requests.map((r) => r.beneficiary_id)));

    const [
      { data: rawRequestItems },
      { data: rawAllocationItems },
      { data: rawBeneficiaries },
    ] = await Promise.all([
      requestIds.length > 0
        ? auth.client
            .from('request_items')
            .select('id, request_id, resource_id, requested_quantity, approved_quantity, allocated_quantity, unit')
            .in('request_id', requestIds)
        : Promise.resolve({ data: [] }),
      allocationIds.length > 0
        ? auth.client
            .from('allocation_items')
            .select(
              'id, allocation_id, request_item_id, provider_id, resource_id, calculated_quantity, allocated_quantity, unit, item_status'
            )
            .in('allocation_id', allocationIds)
        : Promise.resolve({ data: [] }),
      beneficiaryIds.length > 0
        ? auth.client
            .from('beneficiaries')
            .select('id, user_id, beneficiary_code')
            .in('id', beneficiaryIds)
        : Promise.resolve({ data: [] }),
    ]);

    const requestItems = (rawRequestItems ?? []) as RawRequestItemRow[];
    const allocationItems = (rawAllocationItems ?? []) as RawAllocationItemRow[];
    const beneficiaries = (rawBeneficiaries ?? []) as RawBeneficiaryRow[];

    const profileIds = Array.from(
      new Set([
        ...providers.map((p) => p.user_id),
        ...beneficiaries.map((b) => b.user_id),
      ])
    );

    const { data: rawProfiles } =
      profileIds.length > 0
        ? await auth.client.from('profiles').select('id, full_name').in('id', profileIds)
        : { data: [] };

    const profileMap = new Map<string, string>();
    for (const p of (rawProfiles ?? []) as RawProfileRow[]) {
      profileMap.set(p.id, p.full_name);
    }

    const resourceMap = new Map<string, RawResourceRow>();
    for (const r of resources) {
      resourceMap.set(r.id, r);
    }

    const providerMap = new Map<string, RawProviderRow & { provider_name: string }>();
    for (const p of providers) {
      providerMap.set(p.id, {
        ...p,
        provider_name: p.organisation_name || profileMap.get(p.user_id) || p.provider_code,
      });
    }

    const benMap = new Map<string, RawBeneficiaryRow & { beneficiary_name: string }>();
    for (const b of beneficiaries) {
      benMap.set(b.id, {
        ...b,
        beneficiary_name: profileMap.get(b.user_id) || b.beneficiary_code,
      });
    }

    const requestMap = new Map<string, RawRequestRow>();
    for (const r of requests) {
      requestMap.set(r.id, r);
    }

    const reqItemMap = new Map<string, RawRequestItemRow>();
    for (const ri of requestItems) {
      reqItemMap.set(ri.id, ri);
    }

    // Build supply vs approved demand summary per active resource
    const eligibleRequestIds = new Set(
      requests
        .filter((r) => r.request_status === 'approved' || r.request_status === 'partially_allocated')
        .map((r) => r.id)
    );

    const supplyDemand = resources.map((resource) => {
      const resourceInv = inventory.filter((inv) => {
        if (inv.resource_id !== resource.id || inv.available_quantity <= 0) {
          return false;
        }
        const prv = providerMap.get(inv.provider_id);
        return prv ? prv.availability_status !== 'unavailable' : true;
      });
      const availableStock = resourceInv.reduce((sum, row) => sum + row.available_quantity, 0);

      const waitingItems = requestItems.filter(
        (ri) =>
          ri.resource_id === resource.id &&
          eligibleRequestIds.has(ri.request_id) &&
          ri.approved_quantity > ri.allocated_quantity
      );
      const totalApprovedDemand = waitingItems.reduce(
        (sum, ri) => sum + (ri.approved_quantity - ri.allocated_quantity),
        0
      );
      const waitingRequestCount = new Set(waitingItems.map((ri) => ri.request_id)).size;

      return {
        resource_id: resource.id,
        resource_code: resource.resource_code,
        resource_name: resource.resource_name,
        unit: resource.unit,
        available_stock: availableStock,
        total_approved_demand: totalApprovedDemand,
        waiting_request_count: waitingRequestCount,
        provider_count: resourceInv.length,
      };
    });

    const itemsByAllocation = new Map<string, Array<Record<string, unknown>>>();
    for (const ai of allocationItems) {
      const prv = providerMap.get(ai.provider_id);
      const resMeta = resourceMap.get(ai.resource_id);
      const reqItem = reqItemMap.get(ai.request_item_id);
      const list = itemsByAllocation.get(ai.allocation_id) ?? [];
      list.push({
        id: ai.id,
        allocation_id: ai.allocation_id,
        request_item_id: ai.request_item_id,
        provider_id: ai.provider_id,
        provider_code: prv?.provider_code ?? '',
        provider_name: prv?.provider_name ?? 'Provider',
        resource_id: ai.resource_id,
        resource_code: resMeta?.resource_code ?? '',
        resource_name: resMeta?.resource_name ?? 'Resource',
        requested_quantity: reqItem?.requested_quantity ?? 0,
        approved_quantity: reqItem?.approved_quantity ?? 0,
        already_allocated_quantity: reqItem?.allocated_quantity ?? 0,
        calculated_quantity: ai.calculated_quantity ?? ai.allocated_quantity,
        allocated_quantity: ai.allocated_quantity,
        unit: ai.unit,
        item_status: ai.item_status,
      });
      itemsByAllocation.set(ai.allocation_id, list);
    }

    const hydratedAllocations = allocations.map((alloc) => {
      const reqRow = requestMap.get(alloc.request_id);
      const ben = reqRow ? benMap.get(reqRow.beneficiary_id) : undefined;
      return {
        id: alloc.id,
        allocation_code: alloc.allocation_code,
        request_id: alloc.request_id,
        request_code: reqRow?.request_code ?? '',
        request_priority: reqRow?.priority ?? 'standard',
        beneficiary_code: ben?.beneficiary_code ?? '',
        beneficiary_name: ben?.beneficiary_name ?? 'Beneficiary',
        delivery_address: reqRow?.address ?? '',
        allocation_status: alloc.allocation_status,
        calculation_batch_id: alloc.calculation_batch_id,
        notes: alloc.notes,
        cancellation_reason: alloc.cancellation_reason,
        allocated_at: alloc.allocated_at,
        confirmed_at: alloc.confirmed_at,
        items: itemsByAllocation.get(alloc.id) ?? [],
      };
    });

    const providerOptions = providers.map((p) => {
      const entry = providerMap.get(p.id);
      return {
        id: p.id,
        provider_code: p.provider_code,
        organisation_name: p.organisation_name,
        provider_name: entry?.provider_name ?? p.provider_code,
        city: p.city,
        state: p.state,
        availability_status: p.availability_status,
      };
    });

    res.status(200).json({
      supplyDemand,
      allocations: hydratedAllocations,
      providers: providerOptions,
    });
    return;
  }

  // POST actions: calculate, confirm, cancel
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const action = rawBody.action;

  if (action === 'calculate') {
    const parsed = calculateAllocationSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid allocation calculation request.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('calculate_proportional_allocations', {
      p_admin_profile_id: auth.profile.id,
      p_resource_id: parsed.data.resourceId ?? null,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '23505' || error.message.toLowerCase().includes('pending')) {
        res.status(409).json({
          error: error.message || 'Pending allocations already exist for eligible requests.',
          code: 'DOUBLE_ALLOCATION_BLOCKED',
        });
        return;
      }
      res.status(400).json({ error: error.message || 'Unable to calculate allocations.' });
      return;
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    res.status(201).json({
      calculatedCount: rows.length,
      allocations: rows,
    });
    return;
  }

  if (action === 'confirm') {
    const parsed = confirmAllocationSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A valid allocation and lead provider are required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('confirm_allocation_and_create_order', {
      p_allocation_id: parsed.data.allocationId,
      p_lead_provider_id: parsed.data.leadProviderId,
      p_admin_profile_id: auth.profile.id,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '23505' || error.message.toLowerCase().includes('cannot be confirmed')) {
        res.status(409).json({
          error: error.message || 'This allocation has already been confirmed or processed.',
          code: 'DOUBLE_ALLOCATION_BLOCKED',
        });
        return;
      }
      res.status(400).json({ error: error.message || 'Unable to confirm allocation.' });
      return;
    }

    const resultRow = Array.isArray(data) ? data[0] : data;
    res.status(201).json({ order: resultRow });
    return;
  }

  if (action === 'cancel') {
    const parsed = cancelAllocationSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A cancellation reason is required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('cancel_pending_allocation', {
      p_allocation_id: parsed.data.allocationId,
      p_admin_profile_id: auth.profile.id,
      p_reason: parsed.data.reason,
    });

    if (error) {
      res.status(400).json({ error: error.message || 'Unable to cancel pending allocation.' });
      return;
    }

    const resultRow = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ allocation: resultRow });
    return;
  }

  res.status(400).json({ error: 'Action must be calculate, confirm, or cancel.' });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminAllocations(req, res);
}
