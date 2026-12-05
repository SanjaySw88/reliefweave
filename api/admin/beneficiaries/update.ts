import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../../_lib/http.ts';
import { authenticateApiRequest } from '../../_lib/authGuard.ts';
import {
  beneficiaryVerificationUpdateSchema,
  extractDirectoryFieldErrors,
} from '../../../src/utils/profileValidation.ts';
import type { VerificationStatus } from '../../../src/types/directory.ts';

interface ExistingBeneficiaryRow {
  id: string;
  beneficiary_code: string;
  verification_status: VerificationStatus;
}

const DISALLOWED_BENEFICIARY_FIELDS = new Set([
  'full_name',
  'fullName',
  'name',
  'role',
  'phone',
  'address',
  'city',
  'state',
  'postal_code',
  'postalCode',
  'beneficiary_code',
  'beneficiaryCode',
  'email',
  'user_id',
  'userId',
  'account_status',
  'accountStatus',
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

export async function handleAdminBeneficiaryUpdate(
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
    if (DISALLOWED_BENEFICIARY_FIELDS.has(key)) {
      res.status(403).json({
        error:
          'Only verification status may be updated here. Name, role, phone, address, and beneficiary code cannot be modified.',
      });
      return;
    }
  }

  const parsed = beneficiaryVerificationUpdateSchema.safeParse({
    beneficiaryId: rawBody.beneficiaryId,
    verificationStatus: rawBody.verificationStatus,
  });

  if (!parsed.success) {
    const fieldErrors = extractDirectoryFieldErrors(parsed.error);
    res.status(400).json({
      error:
        Object.values(fieldErrors)[0] ??
        'Verification status must be pending, verified, or rejected.',
      fieldErrors,
    });
    return;
  }

  const { beneficiaryId, verificationStatus } = parsed.data;

  const { data: existing, error: fetchError } = await auth.client
    .from('beneficiaries')
    .select('id, beneficiary_code, verification_status')
    .eq('id', beneficiaryId)
    .maybeSingle<ExistingBeneficiaryRow>();

  if (fetchError) {
    res.status(500).json({ error: 'Unable to look up beneficiary record.' });
    return;
  }

  if (!existing) {
    res.status(404).json({ error: 'Beneficiary record not found.' });
    return;
  }

  const previousStatus = existing.verification_status;
  const beneficiaryCode = existing.beneficiary_code;

  if (previousStatus === verificationStatus) {
    res.status(200).json({
      beneficiary: existing,
      changed: false,
      message: 'No verification status change was needed.',
    });
    return;
  }

  // Strictly update ONLY verification_status on public.beneficiaries
  const { data: updated, error: updateError } = await auth.client
    .from('beneficiaries')
    .update({ verification_status: verificationStatus })
    .eq('id', beneficiaryId)
    .select('id, beneficiary_code, verification_status')
    .maybeSingle<ExistingBeneficiaryRow>();

  if (updateError || !updated) {
    res.status(500).json({ error: 'Unable to update beneficiary verification status.' });
    return;
  }

  const { error: auditError } = await auth.client.from('audit_logs').insert({
    actor_id: auth.profile.id,
    actor_role: 'admin',
    action: 'beneficiary_verification_updated',
    entity_type: 'beneficiary',
    entity_id: existing.id,
    metadata: {
      beneficiary_code: beneficiaryCode,
      old_values: {
        verification_status: previousStatus,
      },
      new_values: {
        verification_status: verificationStatus,
      },
    },
  });

  if (auditError) {
    res.status(500).json({
      error: 'Beneficiary verification status updated, but writing the audit log failed.',
    });
    return;
  }

  res.status(200).json({
    beneficiary: updated,
    changed: true,
    message: `Updated ${beneficiaryCode} verification status to ${verificationStatus}.`,
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminBeneficiaryUpdate(req, res);
}
