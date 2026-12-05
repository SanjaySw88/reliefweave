import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import {
  beneficiaryProfileUpdateSchema,
  extractDirectoryFieldErrors,
} from '../../src/utils/profileValidation.ts';
import type { BeneficiaryProfileData, VerificationStatus } from '../../src/types/directory.ts';

interface BeneficiaryDbRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
  address: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  verification_status: VerificationStatus;
}

const IMMUTABLE_PROFILE_KEYS = [
  'role',
  'account_status',
  'accountStatus',
  'verification_status',
  'verificationStatus',
  'beneficiary_code',
  'beneficiaryCode',
] as const;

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

function buildProfileResponse(
  profile: {
    id: string;
    full_name: string;
    email: string;
    phone: string | null;
  },
  beneficiary: BeneficiaryDbRow
): BeneficiaryProfileData {
  return {
    id: beneficiary.id,
    user_id: beneficiary.user_id,
    beneficiary_code: beneficiary.beneficiary_code,
    full_name: profile.full_name,
    email: profile.email,
    phone: profile.phone,
    address: beneficiary.address,
    city: beneficiary.city,
    state: beneficiary.state,
    postal_code: beneficiary.postal_code,
    verification_status: beneficiary.verification_status,
  };
}

export async function handleBeneficiaryProfile(
  req: ApiRequest,
  res: ApiResponse,
  clientOverride?: SupabaseClient
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET' && req.method !== 'PUT' && req.method !== 'PATCH' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, PUT, PATCH, POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const auth = await authenticateApiRequest(req, ['beneficiary'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const { data: ownBeneficiary, error: benError } = await auth.client
    .from('beneficiaries')
    .select('id, user_id, beneficiary_code, address, city, state, postal_code, verification_status')
    .eq('user_id', auth.profile.id)
    .maybeSingle<BeneficiaryDbRow>();

  if (benError) {
    res.status(500).json({ error: 'Unable to load beneficiary profile.' });
    return;
  }

  if (!ownBeneficiary) {
    res.status(403).json({ error: 'Beneficiary record not found for your account.' });
    return;
  }

  if (req.method === 'GET') {
    res.status(200).json({
      profile: buildProfileResponse(auth.profile, ownBeneficiary),
    });
    return;
  }

  const rawBody = parseJsonBody(req.body);
  if (!rawBody) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  // Ownership check: explicitly block any attempt to target another beneficiary's row
  const requestedBeneficiaryId =
    rawBody.beneficiaryId ?? rawBody.beneficiary_id ?? rawBody.id;
  if (
    requestedBeneficiaryId !== undefined &&
    requestedBeneficiaryId !== null &&
    String(requestedBeneficiaryId).trim() !== ownBeneficiary.id
  ) {
    res.status(403).json({
      error: 'You can only update your own beneficiary profile.',
    });
    return;
  }

  const requestedUserId = rawBody.userId ?? rawBody.user_id;
  if (
    requestedUserId !== undefined &&
    requestedUserId !== null &&
    String(requestedUserId).trim() !== auth.profile.id
  ) {
    res.status(403).json({
      error: 'You can only update your own beneficiary profile.',
    });
    return;
  }

  // Immutable-field guard: reject attempts to alter role, verification status, or beneficiary code
  for (const forbiddenKey of IMMUTABLE_PROFILE_KEYS) {
    if (rawBody[forbiddenKey] !== undefined) {
      res.status(403).json({
        error: 'Role, verification status, account status, and beneficiary code cannot be modified.',
      });
      return;
    }
  }

  const parsed = beneficiaryProfileUpdateSchema.safeParse({
    fullName: rawBody.fullName,
    phone: rawBody.phone,
    address: rawBody.address,
    city: rawBody.city,
    state: rawBody.state,
    postalCode: rawBody.postalCode,
  });

  if (!parsed.success) {
    const fieldErrors = extractDirectoryFieldErrors(parsed.error);
    res.status(400).json({
      error: Object.values(fieldErrors)[0] ?? 'Please correct the highlighted profile fields.',
      fieldErrors,
    });
    return;
  }

  const { fullName, phone, address, city, state, postalCode } = parsed.data;

  // Strictly scope updates to the signed-in user's own rows and only editable fields
  const { data: updatedProfile, error: profileUpdateError } = await auth.client
    .from('profiles')
    .update({
      full_name: fullName,
      phone,
    })
    .eq('id', auth.profile.id)
    .select('id, full_name, email, phone')
    .maybeSingle<{ id: string; full_name: string; email: string; phone: string | null }>();

  if (profileUpdateError || !updatedProfile) {
    res.status(500).json({ error: 'Unable to update your account contact details.' });
    return;
  }

  const { data: updatedBeneficiary, error: benUpdateError } = await auth.client
    .from('beneficiaries')
    .update({
      address,
      city,
      state,
      postal_code: postalCode,
    })
    .eq('id', ownBeneficiary.id)
    .eq('user_id', auth.profile.id)
    .select('id, user_id, beneficiary_code, address, city, state, postal_code, verification_status')
    .maybeSingle<BeneficiaryDbRow>();

  if (benUpdateError || !updatedBeneficiary) {
    res.status(500).json({ error: 'Unable to update your household address details.' });
    return;
  }

  res.status(200).json({
    profile: buildProfileResponse(updatedProfile, updatedBeneficiary),
    message: 'Profile updated successfully.',
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleBeneficiaryProfile(req, res);
}
