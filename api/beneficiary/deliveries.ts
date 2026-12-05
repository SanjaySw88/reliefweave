import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import {
  hydrateDeliveries,
  hydrateReadyOrders,
  type RawDeliveryRow,
  type RawOrderRow,
} from '../_lib/deliveryHydration.ts';

interface BeneficiaryIdRow {
  id: string;
  beneficiary_code: string;
}

export async function handleBeneficiaryDeliveries(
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

  const auth = await authenticateApiRequest(req, ['beneficiary'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const { data: beneficiary, error: benErr } = await auth.client
    .from('beneficiaries')
    .select('id, beneficiary_code')
    .eq('user_id', auth.profile.id)
    .maybeSingle<BeneficiaryIdRow>();

  if (benErr || !beneficiary) {
    res.status(403).json({ error: 'Linked beneficiary record not found for your account.' });
    return;
  }

  const [{ data: rawDeliveries, error: delErr }, { data: rawOrders, error: ordErr }] =
    await Promise.all([
      auth.client
        .from('deliveries')
        .select(
          'id, delivery_code, order_id, beneficiary_id, lead_provider_id, delivery_status, destination_address, dispatched_at, delivered_at, delivery_notes, recipient_confirmation_notes, created_at'
        )
        .eq('beneficiary_id', beneficiary.id)
        .order('created_at', { ascending: false }),
      auth.client
        .from('orders')
        .select(
          'id, order_code, allocation_id, request_id, beneficiary_id, lead_provider_id, order_status, delivery_address, created_at'
        )
        .eq('beneficiary_id', beneficiary.id)
        .order('created_at', { ascending: false }),
    ]);

  if (delErr || ordErr) {
    res.status(500).json({ error: 'Unable to load your assigned supplies and deliveries.' });
    return;
  }

  const deliveryRows = (rawDeliveries ?? []) as RawDeliveryRow[];
  const orderRows = (rawOrders ?? []) as RawOrderRow[];
  const deliveryOrderIds = new Set(deliveryRows.map((d) => d.order_id));

  const awaitingDispatchOrders = orderRows.filter(
    (o) => !deliveryOrderIds.has(o.id) && o.order_status !== 'cancelled'
  );

  const [deliveries, pendingOrders] = await Promise.all([
    hydrateDeliveries(auth.client, deliveryRows),
    hydrateReadyOrders(auth.client, awaitingDispatchOrders),
  ]);

  res.status(200).json({
    beneficiaryId: beneficiary.id,
    beneficiaryCode: beneficiary.beneficiary_code,
    deliveries,
    pendingOrders,
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleBeneficiaryDeliveries(req, res);
}
