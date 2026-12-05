import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import { addStockSchema } from '../../src/utils/stage3Validation.ts';

interface ProviderIdRow {
  id: string;
  provider_code: string;
}

interface RawInventoryRow {
  id: string;
  provider_id: string;
  resource_id: string;
  total_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
  updated_at: string;
}

interface RawTransactionRow {
  id: string;
  provider_id: string;
  resource_id: string;
  transaction_type: string;
  quantity: number;
  reference_type: string | null;
  notes: string | null;
  created_at: string;
}

interface RawResourceRow {
  id: string;
  resource_code: string;
  resource_name: string;
  category: string;
  unit: string;
  description: string | null;
  is_active: boolean;
}

export async function handleProviderInventory(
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

  const { data: provider, error: providerError } = await auth.client
    .from('providers')
    .select('id, provider_code')
    .eq('user_id', auth.profile.id)
    .maybeSingle<ProviderIdRow>();

  if (providerError || !provider) {
    res.status(403).json({ error: 'Linked provider record not found for your account.' });
    return;
  }

  if (req.method === 'GET') {
    const [{ data: inventoryRows, error: invError }, { data: txRows, error: txError }, { data: resourceRows, error: resError }] =
      await Promise.all([
        auth.client
          .from('inventory')
          .select('id, provider_id, resource_id, total_quantity, reserved_quantity, available_quantity, updated_at')
          .eq('provider_id', provider.id)
          .order('updated_at', { ascending: false }),
        auth.client
          .from('inventory_transactions')
          .select('id, provider_id, resource_id, transaction_type, quantity, reference_type, notes, created_at')
          .eq('provider_id', provider.id)
          .order('created_at', { ascending: false })
          .limit(100),
        auth.client
          .from('resources')
          .select('id, resource_code, resource_name, category, unit, description, is_active')
          .eq('is_active', true)
          .order('category', { ascending: true })
          .order('resource_name', { ascending: true }),
      ]);

    if (invError || txError || resError) {
      res.status(500).json({ error: 'Unable to load your inventory records right now.' });
      return;
    }

    const resources = (resourceRows ?? []) as RawResourceRow[];
    const resourceMap = new Map<string, RawResourceRow>();
    for (const r of resources) {
      resourceMap.set(r.id, r);
    }

    const inventory = ((inventoryRows ?? []) as RawInventoryRow[]).map((row) => {
      const resource = resourceMap.get(row.resource_id);
      return {
        ...row,
        resource_code: resource?.resource_code ?? '',
        resource_name: resource?.resource_name ?? 'Relief Resource',
        category: resource?.category ?? '',
        unit: resource?.unit ?? 'units',
      };
    });

    const transactions = ((txRows ?? []) as RawTransactionRow[]).map((tx) => {
      const resource = resourceMap.get(tx.resource_id);
      return {
        ...tx,
        resource_code: resource?.resource_code ?? '',
        resource_name: resource?.resource_name ?? 'Relief Resource',
        unit: resource?.unit ?? 'units',
      };
    });

    res.status(200).json({
      providerId: provider.id,
      providerCode: provider.provider_code,
      inventory,
      transactions,
      resources,
    });
    return;
  }

  // POST: Add stock via atomic server RPC (never trusting client providerId)
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

  if (typeof rawBody.providerId === 'string' && rawBody.providerId.trim().length > 0) {
    if (rawBody.providerId.trim() !== provider.id) {
      res.status(403).json({
        error: 'Providers are only permitted to add stock to their own inventory.',
      });
      return;
    }
  }

  const parsed = addStockSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors = extractFieldErrors(parsed.error);
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Please check the highlighted stock fields.',
      fieldErrors,
    });
    return;
  }

  const input = parsed.data;

  const { data: rpcData, error: rpcError } = await auth.client.rpc('add_provider_stock', {
    p_provider_id: provider.id,
    p_resource_id: input.resourceId,
    p_quantity: input.quantity,
    p_notes: input.notes ?? null,
    p_actor_profile_id: auth.profile.id,
  });

  if (rpcError) {
    res.status(400).json({
      error: rpcError.message || 'Unable to add stock. Please verify the selected resource and quantity.',
    });
    return;
  }

  const resultRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
  res.status(201).json({
    result: resultRow,
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleProviderInventory(req, res);
}
