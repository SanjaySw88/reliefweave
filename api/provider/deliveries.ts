import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import {
  hydrateDeliveries,
  hydrateReadyOrders,
  type RawDeliveryRow,
  type RawOrderRow,
} from '../_lib/deliveryHydration.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import {
  createDeliverySchema,
  updateDeliveryStatusSchema,
} from '../../src/utils/stage5Validation.ts';

interface ProviderIdRow {
  id: string;
  provider_code: string;
}

export async function handleProviderDeliveries(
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
    const { data: rawLeadOrders, error: ordErr } = await auth.client
      .from('orders')
      .select(
        'id, order_code, allocation_id, request_id, beneficiary_id, lead_provider_id, order_status, delivery_address, created_at'
      )
      .eq('lead_provider_id', provider.id)
      .order('created_at', { ascending: false });

    if (ordErr) {
      res.status(500).json({ error: 'Unable to load lead provider orders for delivery.' });
      return;
    }

    const leadOrders = (rawLeadOrders ?? []) as RawOrderRow[];
    const leadOrderIds = leadOrders.map((o) => o.id);

    const { data: rawDeliveries, error: delErr } =
      leadOrderIds.length > 0
        ? await auth.client
            .from('deliveries')
            .select(
              'id, delivery_code, order_id, beneficiary_id, lead_provider_id, delivery_status, destination_address, dispatched_at, delivered_at, delivery_notes, recipient_confirmation_notes, created_at'
            )
            .in('order_id', leadOrderIds)
            .order('created_at', { ascending: false })
        : { data: [], error: null };

    if (delErr) {
      res.status(500).json({ error: 'Unable to load your deliveries.' });
      return;
    }

    const deliveryRows = (rawDeliveries ?? []) as RawDeliveryRow[];
    const dispatchedOrderIds = new Set(deliveryRows.map((d) => d.order_id));

    const readyOrdersRaw = leadOrders.filter(
      (o) => o.order_status === 'ready_for_dispatch' && !dispatchedOrderIds.has(o.id)
    );

    const [readyOrders, deliveries] = await Promise.all([
      hydrateReadyOrders(auth.client, readyOrdersRaw),
      hydrateDeliveries(auth.client, deliveryRows),
    ]);

    res.status(200).json({
      providerId: provider.id,
      providerCode: provider.provider_code,
      readyOrders,
      deliveries,
    });
    return;
  }

  // POST actions: create_delivery, update_status
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const action = rawBody.action;

  if (action === 'create_delivery') {
    const parsed = createDeliverySchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A valid order ID is required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('create_order_delivery', {
      p_order_id: parsed.data.orderId,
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
      if (code === 'P0002') {
        res.status(404).json({ error: error.message });
        return;
      }
      if (code === '23505' || error.message.toLowerCase().includes('duplicate')) {
        res.status(409).json({
          error: error.message || 'A delivery already exists for this order.',
          code: 'DUPLICATE_DELIVERY',
        });
        return;
      }
      res.status(400).json({ error: error.message || 'Unable to create delivery.' });
      return;
    }

    const row = Array.isArray(data) ? data[0] : data;
    res.status(201).json({ delivery: row });
    return;
  }

  if (action === 'update_status') {
    const parsed = updateDeliveryStatusSchema.safeParse(rawBody);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Valid delivery ID and next status are required.',
        fieldErrors: extractFieldErrors(parsed.error),
      });
      return;
    }

    const { data, error } = await auth.client.rpc('advance_delivery_status', {
      p_delivery_id: parsed.data.deliveryId,
      p_lead_provider_id: provider.id,
      p_actor_profile_id: auth.profile.id,
      p_next_status: parsed.data.nextStatus,
      p_delivery_notes: parsed.data.deliveryNotes ?? null,
    });

    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.status(403).json({ error: error.message });
        return;
      }
      if (code === 'P0002') {
        res.status(404).json({ error: error.message });
        return;
      }
      if (code === '23505' || error.message.toLowerCase().includes('duplicate')) {
        res.status(409).json({
          error: error.message || 'Duplicate delivery status update blocked.',
          code: 'DUPLICATE_TRANSITION',
        });
        return;
      }
      res.status(400).json({
        error: error.message || 'Unable to update delivery status.',
        code: 'INVALID_TRANSITION',
      });
      return;
    }

    const row = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ delivery: row });
    return;
  }

  res.status(400).json({ error: 'Action must be create_delivery or update_status.' });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleProviderDeliveries(req, res);
}
