import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest, readQueryString } from '../_lib/authGuard.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import { approveOrderSchema, cancelOrderSchema } from '../../src/utils/stage4Validation.ts';

interface RawOrderRow {
  id: string;
  order_code: string;
  allocation_id: string;
  request_id: string;
  beneficiary_id: string;
  lead_provider_id: string | null;
  order_status: string;
  delivery_address: string;
  approved_by: string | null;
  approved_at: string | null;
  approval_notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
}

interface RawContributorRow {
  id: string;
  order_id: string;
  provider_id: string;
  is_lead: boolean;
  contribution_status: string;
  pickup_address: string | null;
  confirmed_at: string | null;
  collected_at: string | null;
}

interface RawTransferRow {
  id: string;
  transfer_code: string;
  order_id: string;
  from_provider_id: string;
  to_provider_id: string | null;
  resource_id: string;
  quantity: number;
  transfer_status: string;
  handover_confirmed_at: string | null;
  receipt_confirmed_at: string | null;
  completed_at: string | null;
  notes: string | null;
  created_at: string;
}

interface RawProviderRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
}

interface RawBeneficiaryRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
}

interface RawProfileRow {
  id: string;
  full_name: string;
}

interface RawResourceRow {
  id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
}

export async function handleAdminOrders(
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
    const statusFilter = readQueryString(req.query, 'status');

    let query = auth.client
      .from('orders')
      .select(
        'id, order_code, allocation_id, request_id, beneficiary_id, lead_provider_id, order_status, delivery_address, approved_by, approved_at, approval_notes, cancelled_at, cancellation_reason, created_at'
      )
      .order('created_at', { ascending: false });

    if (statusFilter && statusFilter !== 'all') {
      query = query.eq('order_status', statusFilter);
    }

    const { data: rawOrders, error: orderErr } = await query;
    if (orderErr) {
      res.status(500).json({ error: 'Unable to load multi-provider orders.' });
      return;
    }

    const orders = (rawOrders ?? []) as RawOrderRow[];
    if (orders.length === 0) {
      res.status(200).json({ orders: [] });
      return;
    }

    const orderIds = orders.map((o) => o.id);
    const allocationIds = Array.from(new Set(orders.map((o) => o.allocation_id)));
    const requestIds = Array.from(new Set(orders.map((o) => o.request_id)));
    const beneficiaryIds = Array.from(new Set(orders.map((o) => o.beneficiary_id)));

    const [
      { data: rawContributors },
      { data: rawTransfers },
      { data: rawAllocations },
      { data: rawRequests },
      { data: rawBeneficiaries },
    ] = await Promise.all([
      auth.client
        .from('order_contributors')
        .select('id, order_id, provider_id, is_lead, contribution_status, pickup_address, confirmed_at, collected_at')
        .in('order_id', orderIds),
      auth.client
        .from('stock_transfers')
        .select(
          'id, transfer_code, order_id, from_provider_id, to_provider_id, resource_id, quantity, transfer_status, handover_confirmed_at, receipt_confirmed_at, completed_at, notes, created_at'
        )
        .in('order_id', orderIds)
        .order('created_at', { ascending: true }),
      auth.client.from('allocations').select('id, allocation_code').in('id', allocationIds),
      auth.client.from('relief_requests').select('id, request_code').in('id', requestIds),
      auth.client.from('beneficiaries').select('id, user_id, beneficiary_code').in('id', beneficiaryIds),
    ]);

    const contributors = (rawContributors ?? []) as RawContributorRow[];
    const transfers = (rawTransfers ?? []) as RawTransferRow[];
    const beneficiaries = (rawBeneficiaries ?? []) as RawBeneficiaryRow[];

    const providerIds = Array.from(
      new Set([
        ...orders.map((o) => o.lead_provider_id).filter((id): id is string => Boolean(id)),
        ...contributors.map((c) => c.provider_id),
        ...transfers.map((t) => t.from_provider_id),
        ...transfers.map((t) => t.to_provider_id).filter((id): id is string => Boolean(id)),
      ])
    );

    const resourceIds = Array.from(new Set(transfers.map((t) => t.resource_id)));

    const [{ data: rawProviders }, { data: rawResources }] = await Promise.all([
      providerIds.length > 0
        ? auth.client
            .from('providers')
            .select('id, user_id, provider_code, organisation_name')
            .in('id', providerIds)
        : Promise.resolve({ data: [] }),
      resourceIds.length > 0
        ? auth.client
            .from('resources')
            .select('id, resource_code, resource_name, unit')
            .in('id', resourceIds)
        : Promise.resolve({ data: [] }),
    ]);

    const providers = (rawProviders ?? []) as RawProviderRow[];
    const resources = (rawResources ?? []) as RawResourceRow[];

    const profileIds = Array.from(
      new Set([...providers.map((p) => p.user_id), ...beneficiaries.map((b) => b.user_id)])
    );
    const { data: rawProfiles } =
      profileIds.length > 0
        ? await auth.client.from('profiles').select('id, full_name').in('id', profileIds)
        : { data: [] };

    const profileMap = new Map<string, string>();
    for (const p of (rawProfiles ?? []) as RawProfileRow[]) {
      profileMap.set(p.id, p.full_name);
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

    const allocCodeMap = new Map<string, string>();
    for (const a of (rawAllocations ?? []) as Array<{ id: string; allocation_code: string }>) {
      allocCodeMap.set(a.id, a.allocation_code);
    }

    const reqCodeMap = new Map<string, string>();
    for (const r of (rawRequests ?? []) as Array<{ id: string; request_code: string }>) {
      reqCodeMap.set(r.id, r.request_code);
    }

    const resourceMap = new Map<string, RawResourceRow>();
    for (const r of resources) {
      resourceMap.set(r.id, r);
    }

    const contribByOrder = new Map<string, Array<Record<string, unknown>>>();
    for (const c of contributors) {
      const prv = providerMap.get(c.provider_id);
      const list = contribByOrder.get(c.order_id) ?? [];
      list.push({
        id: c.id,
        order_id: c.order_id,
        provider_id: c.provider_id,
        provider_code: prv?.provider_code ?? '',
        provider_name: prv?.provider_name ?? 'Provider',
        organisation_name: prv?.organisation_name ?? null,
        is_lead: c.is_lead,
        contribution_status: c.contribution_status,
        pickup_address: c.pickup_address,
        confirmed_at: c.confirmed_at,
        collected_at: c.collected_at,
      });
      contribByOrder.set(c.order_id, list);
    }

    const transfersByOrder = new Map<string, Array<Record<string, unknown>>>();
    for (const t of transfers) {
      const fromPrv = providerMap.get(t.from_provider_id);
      const toPrv = t.to_provider_id ? providerMap.get(t.to_provider_id) : undefined;
      const resMeta = resourceMap.get(t.resource_id);
      const list = transfersByOrder.get(t.order_id) ?? [];
      list.push({
        id: t.id,
        transfer_code: t.transfer_code,
        order_id: t.order_id,
        from_provider_id: t.from_provider_id,
        from_provider_code: fromPrv?.provider_code ?? '',
        from_provider_name: fromPrv?.provider_name ?? 'Provider',
        to_provider_id: t.to_provider_id,
        to_provider_code: toPrv?.provider_code ?? '',
        to_provider_name: toPrv?.provider_name ?? 'Lead Provider',
        resource_id: t.resource_id,
        resource_code: resMeta?.resource_code ?? '',
        resource_name: resMeta?.resource_name ?? 'Resource',
        unit: resMeta?.unit ?? 'units',
        quantity: t.quantity,
        transfer_status: t.transfer_status,
        handover_confirmed_at: t.handover_confirmed_at,
        receipt_confirmed_at: t.receipt_confirmed_at,
        completed_at: t.completed_at,
        notes: t.notes,
        created_at: t.created_at,
      });
      transfersByOrder.set(t.order_id, list);
    }

    const hydratedOrders = orders.map((o) => {
      const ben = benMap.get(o.beneficiary_id);
      const leadPrv = o.lead_provider_id ? providerMap.get(o.lead_provider_id) : undefined;
      return {
        ...o,
        allocation_code: allocCodeMap.get(o.allocation_id) ?? '',
        request_code: reqCodeMap.get(o.request_id) ?? '',
        beneficiary_code: ben?.beneficiary_code ?? '',
        beneficiary_name: ben?.beneficiary_name ?? 'Beneficiary',
        lead_provider_code: leadPrv?.provider_code ?? '',
        lead_provider_name: leadPrv?.provider_name ?? 'Unassigned',
        contributors: contribByOrder.get(o.id) ?? [],
        transfers: transfersByOrder.get(o.id) ?? [],
      };
    });

    res.status(200).json({ orders: hydratedOrders });
    return;
  }

  // POST actions: approve, cancel
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const action = rawBody.action;

  if (action === 'approve') {
    const parsed = approveOrderSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A valid order ID is required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('approve_order', {
      p_order_id: parsed.data.orderId,
      p_admin_profile_id: auth.profile.id,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) {
      res.status(400).json({ error: error.message || 'Unable to approve order.' });
      return;
    }

    const updated = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ order: updated });
    return;
  }

  if (action === 'cancel') {
    const parsed = cancelOrderSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A cancellation reason is required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('cancel_order_and_release_reservations', {
      p_order_id: parsed.data.orderId,
      p_admin_profile_id: auth.profile.id,
      p_reason: parsed.data.reason,
    });

    if (error) {
      res.status(400).json({ error: error.message || 'Unable to cancel order.' });
      return;
    }

    const updated = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ order: updated });
    return;
  }

  res.status(400).json({ error: 'Action must be either approve or cancel.' });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminOrders(req, res);
}
