import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../../_lib/http.ts';
import { authenticateApiRequest } from '../../_lib/authGuard.ts';
import {
  extractDirectoryFieldErrors,
  providerStatusUpdateSchema,
} from '../../../src/utils/profileValidation.ts';
import type {
  ProviderAvailabilityStatus,
  VerificationStatus,
} from '../../../src/types/directory.ts';

interface ExistingProviderRow {
  id: string;
  provider_code: string;
  organisation_name: string | null;
  verification_status: VerificationStatus;
  availability_status: ProviderAvailabilityStatus;
}

const DISALLOWED_STOCK_KEYS = new Set([
  'total_quantity',
  'reserved_quantity',
  'available_quantity',
  'total_stock',
  'reserved_stock',
  'available_stock',
  'totalStock',
  'reservedStock',
  'availableStock',
]);

function parseJsonBody(body: unknown): Record<string, unknown> | null {
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  }
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return null;
}

export async function handleAdminProviderUpdate(
  req: ApiRequest,
  res: ApiResponse,
  clientOverride?: SupabaseClient
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST' && req.method !== 'PATCH') {
    res.setHeader('Allow', 'POST, PATCH');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const auth = await authenticateApiRequest(req, ['admin'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const rawBody = parseJsonBody(req.body);
  if (!rawBody) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  for (const key of Object.keys(rawBody)) {
    if (DISALLOWED_STOCK_KEYS.has(key)) {
      res.status(403).json({
        error: 'Administrators cannot edit provider stock quantities from this endpoint.',
      });
      return;
    }
  }

  const parsed = providerStatusUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors = extractDirectoryFieldErrors(parsed.error);
    res.status(400).json({
      error: Object.values(fieldErrors)[0] ?? 'Invalid provider status update payload.',
      fieldErrors,
    });
    return;
  }

  const { providerId, verificationStatus, availabilityStatus } = parsed.data;

  const { data: existing, error: fetchError } = await auth.client
    .from('providers')
    .select('id, provider_code, organisation_name, verification_status, availability_status')
    .eq('id', providerId)
    .maybeSingle<ExistingProviderRow>();

  if (fetchError) {
    res.status(500).json({ error: 'Unable to look up provider record.' });
    return;
  }

  if (!existing) {
    res.status(404).json({ error: 'Provider record not found.' });
    return;
  }

  const updateFields: Partial<{
    verification_status: VerificationStatus;
    availability_status: ProviderAvailabilityStatus;
  }> = {};
  const oldValues: Record<string, string> = {};
  const newValues: Record<string, string> = {};

  if (verificationStatus !== undefined && verificationStatus !== existing.verification_status) {
    updateFields.verification_status = verificationStatus;
    oldValues.verification_status = existing.verification_status;
    newValues.verification_status = verificationStatus;
  }

  if (availabilityStatus !== undefined && availabilityStatus !== existing.availability_status) {
    updateFields.availability_status = availabilityStatus;
    oldValues.availability_status = existing.availability_status;
    newValues.availability_status = availabilityStatus;
  }

  if (Object.keys(updateFields).length === 0) {
    res.status(200).json({
      provider: existing,
      changed: false,
      message: 'No status changes were needed.',
    });
    return;
  }

  const { data: updated, error: updateError } = await auth.client
    .from('providers')
    .update(updateFields)
    .eq('id', providerId)
    .select('id, provider_code, organisation_name, verification_status, availability_status')
    .maybeSingle<ExistingProviderRow>();

  if (updateError || !updated) {
    res.status(500).json({ error: 'Unable to update provider status.' });
    return;
  }

  const action =
    'verification_status' in updateFields && 'availability_status' in updateFields
      ? 'provider_status_updated'
      : 'verification_status' in updateFields
        ? 'provider_verification_updated'
        : 'provider_availability_updated';

  const { error: auditError } = await auth.client.from('audit_logs').insert({
    actor_id: auth.profile.id,
    actor_role: 'admin',
    action,
    entity_type: 'provider',
    entity_id: existing.id,
    metadata: {
      provider_code: existing.provider_code,
      organisation_name: existing.organisation_name,
      old_values: oldValues,
      new_values: newValues,
    },
  });

  if (auditError) {
    res.status(500).json({ error: 'Provider updated, but writing the audit log failed.' });
    return;
  }

  res.status(200).json({
    provider: updated,
    changed: true,
    message: `Updated ${existing.provider_code} successfully.`,
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminProviderUpdate(req, res);
}
