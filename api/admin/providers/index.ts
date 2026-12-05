import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../../_lib/http.ts';
import { authenticateApiRequest } from '../../_lib/authGuard.ts';
import type {
  AdminProviderRow,
  AdminProvidersPayload,
  ProviderAvailabilityStatus,
  VerificationStatus,
} from '../../../src/types/directory.ts';

interface ProviderDbRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
  city: string | null;
  state: string | null;
  verification_status: VerificationStatus;
  availability_status: ProviderAvailabilityStatus;
  created_at: string;
}

interface ProfileDbRow {
  id: string;
  full_name: string;
}

interface InventoryDbRow {
  provider_id: string;
  total_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
}

export async function handleAdminProviders(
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

  const auth = await authenticateApiRequest(req, ['admin'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const [
    { data: rawProviders, error: prvError },
    { data: rawInventory, error: invError },
  ] = await Promise.all([
    auth.client
      .from('providers')
      .select(
        'id, user_id, provider_code, organisation_name, city, state, verification_status, availability_status, created_at'
      )
      .order('created_at', { ascending: false }),
    auth.client
      .from('inventory')
      .select('provider_id, total_quantity, reserved_quantity, available_quantity'),
  ]);

  if (prvError || invError) {
    res.status(500).json({ error: 'Unable to load providers and inventory totals.' });
    return;
  }

  const providers = (rawProviders ?? []) as ProviderDbRow[];
  const inventory = (rawInventory ?? []) as InventoryDbRow[];

  const userIds = Array.from(new Set(providers.map((p) => p.user_id).filter(Boolean)));
  const { data: rawProfiles, error: profileError } =
    userIds.length > 0
      ? await auth.client.from('profiles').select('id, full_name').in('id', userIds)
      : { data: [], error: null };

  if (profileError) {
    res.status(500).json({ error: 'Unable to load provider contacts.' });
    return;
  }

  const profileMap = new Map(
    ((rawProfiles ?? []) as ProfileDbRow[]).map((p) => [p.id, p.full_name])
  );

  const stockTotals = new Map<
    string,
    { total: number; reserved: number; available: number }
  >();
  for (const item of inventory) {
    const current = stockTotals.get(item.provider_id) ?? {
      total: 0,
      reserved: 0,
      available: 0,
    };
    const available = Math.max(0, item.total_quantity - item.reserved_quantity);
    current.total += item.total_quantity;
    current.reserved += item.reserved_quantity;
    current.available += available;
    stockTotals.set(item.provider_id, current);
  }

  const hydrated: AdminProviderRow[] = providers.map((prv) => {
    const totals = stockTotals.get(prv.id) ?? { total: 0, reserved: 0, available: 0 };
    return {
      id: prv.id,
      user_id: prv.user_id,
      provider_code: prv.provider_code,
      organisation_name: prv.organisation_name,
      contact_name: profileMap.get(prv.user_id) ?? prv.provider_code,
      city: prv.city,
      state: prv.state,
      verification_status: prv.verification_status,
      availability_status: prv.availability_status,
      total_stock: totals.total,
      reserved_stock: totals.reserved,
      available_stock: totals.available,
      created_at: prv.created_at,
    };
  });

  const payload: AdminProvidersPayload = {
    providers: hydrated,
    totalCount: hydrated.length,
  };

  res.status(200).json(payload);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminProviders(req, res);
}
