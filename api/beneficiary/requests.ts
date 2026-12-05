import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest, readQueryString } from '../_lib/authGuard.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import { reliefRequestSubmissionSchema } from '../../src/utils/stage3Validation.ts';

interface BeneficiaryIdRow {
  id: string;
  beneficiary_code: string;
}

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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleBeneficiaryRequests(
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

  const auth = await authenticateApiRequest(req, ['beneficiary'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const { data: beneficiary, error: benError } = await auth.client
    .from('beneficiaries')
    .select('id, beneficiary_code')
    .eq('user_id', auth.profile.id)
    .maybeSingle<BeneficiaryIdRow>();

  if (benError || !beneficiary) {
    res.status(403).json({ error: 'Linked beneficiary record not found for your account.' });
    return;
  }

  if (req.method === 'GET') {
    const requestedId = readQueryString(req.query, 'id');

    if (requestedId) {
      if (!UUID_REGEX.test(requestedId)) {
        res.status(400).json({ error: 'Invalid relief request ID.' });
        return;
      }

      const { data: singleRequest, error: singleError } = await auth.client
        .from('relief_requests')
        .select(
          'id, request_code, beneficiary_id, request_status, priority, family_size, address, additional_notes, household_summary, submitted_at, reviewed_by, reviewed_at, review_reason'
        )
        .eq('id', requestedId)
        .maybeSingle<RawRequestRow>();

      if (singleError) {
        res.status(500).json({ error: 'Unable to load relief request.' });
        return;
      }

      if (!singleRequest) {
        res.status(404).json({ error: 'Relief request not found.' });
        return;
      }

      if (singleRequest.beneficiary_id !== beneficiary.id) {
        res.status(403).json({
          error: 'You are not authorized to view another beneficiary’s relief request.',
        });
        return;
      }

      const hydrated = await hydrateRequestsWithItems(auth.client, [singleRequest], beneficiary.beneficiary_code);
      res.status(200).json({ request: hydrated[0] });
      return;
    }

    const { data: requests, error: listError } = await auth.client
      .from('relief_requests')
      .select(
        'id, request_code, beneficiary_id, request_status, priority, family_size, address, additional_notes, household_summary, submitted_at, reviewed_by, reviewed_at, review_reason'
      )
      .eq('beneficiary_id', beneficiary.id)
      .order('submitted_at', { ascending: false });

    if (listError) {
      res.status(500).json({ error: 'Unable to load your relief requests.' });
      return;
    }

    const hydrated = await hydrateRequestsWithItems(
      auth.client,
      (requests ?? []) as RawRequestRow[],
      beneficiary.beneficiary_code
    );

    res.status(200).json({
      beneficiaryCode: beneficiary.beneficiary_code,
      requests: hydrated,
    });
    return;
  }

  // POST: Validate and atomically submit a new relief request
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

  const parsed = reliefRequestSubmissionSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors = extractFieldErrors(parsed.error);
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Please check the highlighted request fields.',
      fieldErrors,
    });
    return;
  }

  const input = parsed.data;
  const householdSummary = {
    contact_name: input.contactName,
    contact_phone: input.contactPhone,
    infants_count: input.infantsCount,
    elderly_count: input.elderlyCount,
    special_needs: input.specialNeeds ?? null,
  };

  const rpcItems = input.items.map((item) => ({
    resource_id: item.resourceId,
    requested_quantity: item.requestedQuantity,
  }));

  const { data: rpcData, error: rpcError } = await auth.client.rpc('submit_relief_request', {
    p_beneficiary_id: beneficiary.id,
    p_idempotency_key: input.idempotencyKey,
    p_priority: input.priority,
    p_family_size: input.familySize,
    p_address: input.address,
    p_additional_notes: input.additionalNotes ?? null,
    p_household_summary: householdSummary,
    p_items: rpcItems,
  });

  if (rpcError) {
    const code = (rpcError as { code?: string }).code;
    const message = rpcError.message ?? '';
    if (code === '23505' || message.toLowerCase().includes('duplicate')) {
      res.status(409).json({
        error: 'Duplicate submission detected. This relief request has already been submitted.',
        code: 'DUPLICATE_SUBMISSION',
      });
      return;
    }
    res.status(400).json({
      error: message || 'Unable to submit your relief request. Please verify your entries.',
    });
    return;
  }

  const createdRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
  res.status(201).json({
    request: createdRow,
  });
}

async function hydrateRequestsWithItems(
  client: SupabaseClient,
  requests: RawRequestRow[],
  beneficiaryCode: string
) {
  if (requests.length === 0) {
    return [];
  }

  const requestIds = requests.map((r) => r.id);
  const { data: rawItems } = await client
    .from('request_items')
    .select('id, request_id, resource_id, requested_quantity, approved_quantity, allocated_quantity, unit')
    .in('request_id', requestIds);

  const items = (rawItems ?? []) as RawRequestItemRow[];
  const resourceIds = Array.from(new Set(items.map((i) => i.resource_id)));

  const resourceMap = new Map<string, RawResourceRow>();
  if (resourceIds.length > 0) {
    const { data: rawResources } = await client
      .from('resources')
      .select('id, resource_code, resource_name, category')
      .in('id', resourceIds);

    for (const resRow of (rawResources ?? []) as RawResourceRow[]) {
      resourceMap.set(resRow.id, resRow);
    }
  }

  const itemsByRequest = new Map<string, Array<Record<string, unknown>>>();
  for (const item of items) {
    const resMeta = resourceMap.get(item.resource_id);
    const list = itemsByRequest.get(item.request_id) ?? [];
    list.push({
      id: item.id,
      request_id: item.request_id,
      resource_id: item.resource_id,
      resource_code: resMeta?.resource_code ?? '',
      resource_name: resMeta?.resource_name ?? 'Relief Resource',
      category: resMeta?.category ?? '',
      requested_quantity: item.requested_quantity,
      approved_quantity: item.approved_quantity,
      allocated_quantity: item.allocated_quantity,
      unit: item.unit,
    });
    itemsByRequest.set(item.request_id, list);
  }

  return requests.map((r) => ({
    ...r,
    beneficiary_code: beneficiaryCode,
    household_summary: r.household_summary ?? {},
    items: itemsByRequest.get(r.id) ?? [],
  }));
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleBeneficiaryRequests(req, res);
}
