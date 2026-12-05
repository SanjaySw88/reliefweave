import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest, readQueryString } from '../_lib/authGuard.ts';
import type {
  AdminInventoryPayload,
  AdminInventoryResourceTotal,
  AdminInventoryRow,
} from '../../src/types/directory.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ResourceDbRow {
  id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  is_active: boolean;
}

interface ProviderDbRow {
  id: string;
  provider_code: string;
  organisation_name: string | null;
  city: string | null;
}

interface InventoryDbRow {
  id: string;
  provider_id: string;
  resource_id: string;
  total_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
  updated_at: string;
}

export async function handleAdminInventory(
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

  const resourceId = readQueryString(req.query, 'resourceId');
  if (resourceId && !UUID_REGEX.test(resourceId)) {
    res.status(400).json({ error: 'Invalid resourceId filter.' });
    return;
  }

  const [
    { data: rawResources, error: resError },
    { data: rawProviders, error: prvError },
    { data: rawInventory, error: invError },
  ] = await Promise.all([
    auth.client
      .from('resources')
      .select('id, resource_code, resource_name, unit, is_active')
      .eq('is_active', true)
      .order('resource_name', { ascending: true }),
    auth.client.from('providers').select('id, provider_code, organisation_name, city'),
    auth.client
      .from('inventory')
      .select(
        'id, provider_id, resource_id, total_quantity, reserved_quantity, available_quantity, updated_at'
      )
      .order('updated_at', { ascending: false }),
  ]);

  if (resError || prvError || invError) {
    res.status(500).json({ error: 'Unable to load network inventory.' });
    return;
  }

  const resources = (rawResources ?? []) as ResourceDbRow[];
  const providers = (rawProviders ?? []) as ProviderDbRow[];
  const inventory = (rawInventory ?? []) as InventoryDbRow[];

  const resourceMap = new Map(resources.map((r) => [r.id, r]));
  const providerMap = new Map(providers.map((p) => [p.id, p]));

  const resourceTotals: AdminInventoryResourceTotal[] = resources.map((resource) => {
    const matching = inventory.filter((inv) => inv.resource_id === resource.id);
    const totalQuantity = matching.reduce((sum, inv) => sum + inv.total_quantity, 0);
    const reservedQuantity = matching.reduce((sum, inv) => sum + inv.reserved_quantity, 0);
    const availableQuantity = matching.reduce(
      (sum, inv) => sum + Math.max(0, inv.total_quantity - inv.reserved_quantity),
      0
    );
    return {
      resource_id: resource.id,
      resource_code: resource.resource_code,
      resource_name: resource.resource_name,
      unit: resource.unit,
      provider_count: matching.length,
      total_quantity: totalQuantity,
      reserved_quantity: reservedQuantity,
      available_quantity: availableQuantity,
    };
  });

  const allRows: AdminInventoryRow[] = inventory
    .map((inv) => {
      const provider = providerMap.get(inv.provider_id);
      const resource = resourceMap.get(inv.resource_id);
      return {
        id: inv.id,
        provider_id: inv.provider_id,
        provider_code: provider?.provider_code ?? 'PRV-UNKNOWN',
        organisation_name: provider?.organisation_name ?? null,
        provider_city: provider?.city ?? null,
        resource_id: inv.resource_id,
        resource_code: resource?.resource_code ?? 'RES-UNKNOWN',
        resource_name: resource?.resource_name ?? 'Unknown Resource',
        unit: resource?.unit ?? 'units',
        total_quantity: inv.total_quantity,
        reserved_quantity: inv.reserved_quantity,
        available_quantity: Math.max(0, inv.total_quantity - inv.reserved_quantity),
        updated_at: inv.updated_at,
      };
    })
    .sort(
      (a, b) =>
        a.resource_name.localeCompare(b.resource_name) ||
        a.provider_code.localeCompare(b.provider_code)
    );

  const filteredRows = resourceId
    ? allRows.filter((row) => row.resource_id === resourceId)
    : allRows;

  const payload: AdminInventoryPayload = {
    resourceTotals,
    rows: filteredRows,
    selectedResourceId: resourceId,
  };

  res.status(200).json(payload);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminInventory(req, res);
}
