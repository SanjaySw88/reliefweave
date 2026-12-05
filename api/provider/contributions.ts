import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import {
  confirmHandoverSchema,
  confirmReceiptSchema,
} from '../../src/utils/stage4Validation.ts';

interface ProviderIdRow {
  id: string;
  provider_code: string;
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

interface RawOrderRow {
  id: string;
  order_code: string;
  order_status: string;
  lead_provider_id: string | null;
  delivery_address: string;
  created_at: string;
}

interface RawProviderRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
}

interface RawResourceRow {
  id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
}

export async function handleProviderContributions(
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

  const auth = await authenticateApiRequest(req, ['provider'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const { data: provider, error: prvErr } = await auth.client
    .from('providers')
    .select('id, provider_code')
    .eq('user_id', auth.profile.id)
    .maybeSingle<ProviderIdRow>();

  if (prvErr || !provider) {
    res.status(403).json({ error: 'Linked provider record not found for your account.' });
    return;
  }

  if (req.method === 'GET') {
    const [{ data: rawOutgoing, error: outErr }, { data: rawIncoming, error: inErr }] =
      await Promise.all([
        auth.client
          .from('stock_transfers')
          .select(
            'id, transfer_code, order_id, from_provider_id, to_provider_id, resource_id, quantity, transfer_status, handover_confirmed_at, receipt_confirmed_at, completed_at, notes, created_at'
          )
          .eq('from_provider_id', provider.id)
          .order('created_at', { ascending: false }),
        auth.client
          .from('stock_transfers')
          .select(
            'id, transfer_code, order_id, from_provider_id, to_provider_id, resource_id, quantity, transfer_status, handover_confirmed_at, receipt_confirmed_at, completed_at, notes, created_at'
          )
          .eq('to_provider_id', provider.id)
          .order('created_at', { ascending: false }),
      ]);

    if (outErr || inErr) {
      res.status(500).json({ error: 'Unable to load your contribution handovers and receipts.' });
      return;
    }

    const outgoing = (rawOutgoing ?? []) as RawTransferRow[];
    const incoming = (rawIncoming ?? []) as RawTransferRow[];
    const allTransfers = [...outgoing, ...incoming];

    const orderIds = Array.from(new Set(allTransfers.map((t) => t.order_id).filter(Boolean)));
    const providerIds = Array.from(
      new Set([
        ...allTransfers.map((t) => t.from_provider_id),
        ...allTransfers.map((t) => t.to_provider_id).filter((id): id is string => Boolean(id)),
      ])
    );
    const resourceIds = Array.from(new Set(allTransfers.map((t) => t.resource_id)));

    const [{ data: rawOrders }, { data: rawProviders }, { data: rawResources }] = await Promise.all([
      orderIds.length > 0
        ? auth.client
            .from('orders')
            .select('id, order_code, order_status, lead_provider_id, delivery_address, created_at')
            .in('id', orderIds)
        : Promise.resolve({ data: [] }),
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

    const orders = (rawOrders ?? []) as RawOrderRow[];
    const providers = (rawProviders ?? []) as RawProviderRow[];
    const resources = (rawResources ?? []) as RawResourceRow[];

    const profileIds = Array.from(new Set(providers.map((p) => p.user_id)));
    const { data: rawProfiles } =
      profileIds.length > 0
        ? await auth.client.from('profiles').select('id, full_name').in('id', profileIds)
        : { data: [] };

    const profileMap = new Map<string, string>();
    for (const p of (rawProfiles ?? []) as Array<{ id: string; full_name: string }>) {
      profileMap.set(p.id, p.full_name);
    }

    const providerMap = new Map<string, RawProviderRow & { provider_name: string }>();
    for (const p of providers) {
      providerMap.set(p.id, {
        ...p,
        provider_name: p.organisation_name || profileMap.get(p.user_id) || p.provider_code,
      });
    }

    const orderMap = new Map<string, RawOrderRow>();
    for (const o of orders) {
      orderMap.set(o.id, o);
    }

    const resourceMap = new Map<string, RawResourceRow>();
    for (const r of resources) {
      resourceMap.set(r.id, r);
    }

    const hydrateTransfer = (t: RawTransferRow) => {
      const ord = orderMap.get(t.order_id);
      const fromPrv = providerMap.get(t.from_provider_id);
      const toPrv = t.to_provider_id ? providerMap.get(t.to_provider_id) : undefined;
      const resMeta = resourceMap.get(t.resource_id);
      return {
        id: t.id,
        transfer_code: t.transfer_code,
        order_id: t.order_id,
        order_code: ord?.order_code ?? '',
        order_status: ord?.order_status ?? 'created',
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
      };
    };

    res.status(200).json({
      providerId: provider.id,
      providerCode: provider.provider_code,
      outgoingHandovers: outgoing.map(hydrateTransfer),
      incomingReceipts: incoming.map(hydrateTransfer),
    });
    return;
  }

  // POST actions: confirm_handover, confirm_receipt
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const action = rawBody.action;

  if (action === 'confirm_handover') {
    const parsed = confirmHandoverSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A valid transfer ID is required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('confirm_transfer_handover', {
      p_transfer_id: parsed.data.transferId,
      p_provider_id: provider.id,
      p_actor_profile_id: auth.profile.id,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.status(403).json({ error: error.message });
        return;
      }
      if (code === '23505' || error.message.toLowerCase().includes('duplicate')) {
        res.status(409).json({
          error: error.message || 'Handover has already been confirmed.',
          code: 'DUPLICATE_CONFIRMATION',
        });
        return;
      }
      res.status(400).json({ error: error.message || 'Unable to confirm handover.' });
      return;
    }

    const resultRow = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ handover: resultRow });
    return;
  }

  if (action === 'confirm_receipt') {
    const parsed = confirmReceiptSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A valid transfer ID is required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('confirm_transfer_receipt', {
      p_transfer_id: parsed.data.transferId,
      p_lead_provider_id: provider.id,
      p_actor_profile_id: auth.profile.id,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.status(403).json({ error: error.message });
        return;
      }
      if (code === '23505' || error.message.toLowerCase().includes('duplicate')) {
        res.status(409).json({
          error: error.message || 'Receipt has already been confirmed.',
          code: 'DUPLICATE_CONFIRMATION',
        });
        return;
      }
      res.status(400).json({ error: error.message || 'Unable to confirm receipt.' });
      return;
    }

    const resultRow = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ receipt: resultRow });
    return;
  }

  res.status(400).json({ error: 'Action must be either confirm_handover or confirm_receipt.' });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleProviderContributions(req, res);
}
