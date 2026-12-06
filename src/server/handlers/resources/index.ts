import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { authenticateApiRequest } from '../_lib/authGuard.js';

export async function handleResourcesRequest(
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

  const auth = await authenticateApiRequest(
    req,
    ['admin', 'provider', 'beneficiary'],
    clientOverride
  );
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const { data, error } = await auth.client
    .from('resources')
    .select('id, resource_code, resource_name, category, unit, description, is_active')
    .eq('is_active', true)
    .order('category', { ascending: true })
    .order('resource_name', { ascending: true });

  if (error) {
    res.status(500).json({ error: 'Unable to load active relief resources.' });
    return;
  }

  res.status(200).json({ resources: data ?? [] });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleResourcesRequest(req, res);
}
