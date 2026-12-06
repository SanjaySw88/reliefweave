import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { authenticateApiRequest, readQueryString } from '../_lib/authGuard.js';

interface RawRequestRow {
  id: string;
  request_code: string;
  beneficiary_id: string;
  request_status: string;
  priority: string;
  family_size: number;
  address: string;
  additional_notes: string | null;
  household_summary: Record<string, unknown> | null;
  submitted_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
}

interface RawBeneficiaryRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
}

interface RawProfileRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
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

interface RawResourceRow {
  id: string;
  resource_code: string;
  resource_name: string;
  category: string;
}

interface RawAuditLogRow {
  id: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleAdminRequests(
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

  const requestId = readQueryString(req.query, 'id');
  const statusFilter = readQueryString(req.query, 'status');
  const priorityFilter = readQueryString(req.query, 'priority');
  const searchFilter = readQueryString(req.query, 'search')?.toLowerCase() ?? null;

  if (requestId) {
    if (!UUID_REGEX.test(requestId)) {
      res.status(400).json({ error: 'Invalid relief request ID.' });
      return;
    }

    const { data: row, error: fetchError } = await auth.client
      .from('relief_requests')
      .select(
        'id, request_code, beneficiary_id, request_status, priority, family_size, address, additional_notes, household_summary, submitted_at, reviewed_by, reviewed_at, review_reason'
      )
      .eq('id', requestId)
      .maybeSingle<RawRequestRow>();

    if (fetchError) {
      res.status(500).json({ error: 'Unable to load relief request details.' });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Relief request not found.' });
      return;
    }

    const [hydrated] = await hydrateAdminRequests(auth.client, [row]);
    const itemIds = (hydrated.items as Array<{ id: string }>).map((item) => item.id);
    const entityIds = [row.id, ...itemIds];

    const { data: auditRows } = await auth.client
      .from('audit_logs')
      .select('id, actor_id, actor_role, action, entity_type, entity_id, metadata, created_at')
      .in('entity_id', entityIds)
      .order('created_at', { ascending: false });

    const auditList = (auditRows ?? []) as RawAuditLogRow[];
    const actorIds = Array.from(
      new Set(auditList.map((a) => a.actor_id).filter((id): id is string => Boolean(id)))
    );
    const actorMap = new Map<string, string>();
    if (actorIds.length > 0) {
      const { data: actors } = await auth.client
        .from('profiles')
        .select('id, full_name')
        .in('id', actorIds);
      for (const a of (actors ?? []) as Array<{ id: string; full_name: string }>) {
        actorMap.set(a.id, a.full_name);
      }
    }

    res.status(200).json({
      request: hydrated,
      auditLogs: auditList.map((entry) => ({
        ...entry,
        actor_name: entry.actor_id ? (actorMap.get(entry.actor_id) ?? 'Administrator') : 'System',
      })),
    });
    return;
  }

  let query = auth.client
    .from('relief_requests')
    .select(
      'id, request_code, beneficiary_id, request_status, priority, family_size, address, additional_notes, household_summary, submitted_at, reviewed_by, reviewed_at, review_reason'
    )
    .order('submitted_at', { ascending: false });

  if (statusFilter && statusFilter !== 'all') {
    query = query.eq('request_status', statusFilter);
  }
  if (priorityFilter && priorityFilter !== 'all') {
    query = query.eq('priority', priorityFilter);
  }

  const { data: rawRows, error: listError } = await query;
  if (listError) {
    res.status(500).json({ error: 'Unable to load relief requests.' });
    return;
  }

  let hydratedList = await hydrateAdminRequests(auth.client, (rawRows ?? []) as RawRequestRow[]);

  if (searchFilter) {
    hydratedList = hydratedList.filter((item) => {
      const haystack = [
        item.request_code,
        item.beneficiary_code ?? '',
        item.beneficiary_name ?? '',
        item.address,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(searchFilter);
    });
  }

  res.status(200).json({ requests: hydratedList });
}

async function hydrateAdminRequests(client: SupabaseClient, rows: RawRequestRow[]) {
  if (rows.length === 0) {
    return [];
  }

  const requestIds = rows.map((r) => r.id);
  const beneficiaryIds = Array.from(new Set(rows.map((r) => r.beneficiary_id)));
  const reviewerIds = Array.from(
    new Set(rows.map((r) => r.reviewed_by).filter((id): id is string => Boolean(id)))
  );

  const [{ data: rawBeneficiaries }, { data: rawItems }] = await Promise.all([
    client
      .from('beneficiaries')
      .select('id, user_id, beneficiary_code')
      .in('id', beneficiaryIds),
    client
      .from('request_items')
      .select('id, request_id, resource_id, requested_quantity, approved_quantity, allocated_quantity, unit')
      .in('request_id', requestIds),
  ]);

  const beneficiaries = (rawBeneficiaries ?? []) as RawBeneficiaryRow[];
  const items = (rawItems ?? []) as RawRequestItemRow[];

  const profileIds = Array.from(
    new Set([...beneficiaries.map((b) => b.user_id), ...reviewerIds])
  );
  const resourceIds = Array.from(new Set(items.map((i) => i.resource_id)));

  const [{ data: rawProfiles }, { data: rawResources }] = await Promise.all([
    profileIds.length > 0
      ? client.from('profiles').select('id, full_name, email, phone').in('id', profileIds)
      : Promise.resolve({ data: [] }),
    resourceIds.length > 0
      ? client
          .from('resources')
          .select('id, resource_code, resource_name, category')
          .in('id', resourceIds)
      : Promise.resolve({ data: [] }),
  ]);

  const benMap = new Map<string, RawBeneficiaryRow>();
  for (const b of beneficiaries) {
    benMap.set(b.id, b);
  }

  const profileMap = new Map<string, RawProfileRow>();
  for (const p of (rawProfiles ?? []) as RawProfileRow[]) {
    profileMap.set(p.id, p);
  }

  const resourceMap = new Map<string, RawResourceRow>();
  for (const r of (rawResources ?? []) as RawResourceRow[]) {
    resourceMap.set(r.id, r);
  }

  const itemsByRequest = new Map<string, Array<Record<string, unknown>>>();
  for (const item of items) {
    const resource = resourceMap.get(item.resource_id);
    const list = itemsByRequest.get(item.request_id) ?? [];
    list.push({
      ...item,
      resource_code: resource?.resource_code ?? '',
      resource_name: resource?.resource_name ?? 'Relief Resource',
      category: resource?.category ?? '',
    });
    itemsByRequest.set(item.request_id, list);
  }

  return rows.map((row) => {
    const ben = benMap.get(row.beneficiary_id);
    const benProfile = ben ? profileMap.get(ben.user_id) : undefined;
    const reviewerProfile = row.reviewed_by ? profileMap.get(row.reviewed_by) : undefined;

    return {
      ...row,
      beneficiary_code: ben?.beneficiary_code ?? '',
      beneficiary_name: benProfile?.full_name ?? '',
      beneficiary_email: benProfile?.email ?? '',
      beneficiary_phone: benProfile?.phone ?? null,
      reviewed_by_name: reviewerProfile?.full_name ?? null,
      household_summary: row.household_summary ?? {},
      items: itemsByRequest.get(row.id) ?? [],
    };
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminRequests(req, res);
}
