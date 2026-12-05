import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { extractBearerToken, getSupabaseAdminClient } from '../_lib/supabaseAdmin.ts';
import {
  completeOAuthProfileSchema,
  extractFieldErrors,
} from '../../src/utils/registrationValidation.ts';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

  if (typeof rawBody.role === 'string' && rawBody.role.trim().toLowerCase() === 'admin') {
    res.status(403).json({
      error: 'Administrator accounts cannot be created through public registration.',
      fieldErrors: {
        role: 'Administrator accounts cannot be created through public registration.',
      },
    });
    return;
  }

  const parsed = completeOAuthProfileSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors = extractFieldErrors(parsed.error);
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Please check the highlighted profile fields.',
      fieldErrors,
    });
    return;
  }

  const { client, error: configError } = getSupabaseAdminClient();
  if (!client) {
    res.status(503).json({
      error: configError ?? 'Server configuration is incomplete.',
      code: 'SERVER_NOT_CONFIGURED',
    });
    return;
  }

  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) {
    res.status(401).json({ error: 'Session is invalid or has expired.' });
    return;
  }

  const authUser = userData.user;
  const input = parsed.data;

  // Prevent overwriting an already-created profile / role
  const { data: existingProfile, error: existingError } = await client
    .from('profiles')
    .select('id')
    .eq('id', authUser.id)
    .maybeSingle();

  if (existingError) {
    res.status(500).json({ error: 'Unable to check existing profile.' });
    return;
  }

  if (existingProfile) {
    res.status(409).json({ error: 'A profile already exists for this account.' });
    return;
  }

  const metadata = authUser.user_metadata as Record<string, unknown> | undefined;
  const avatarUrl =
    typeof metadata?.avatar_url === 'string'
      ? metadata.avatar_url
      : typeof metadata?.picture === 'string'
        ? metadata.picture
        : null;

  const { data: createdProfile, error: insertError } = await client
    .from('profiles')
    .insert({
      id: authUser.id,
      full_name: input.fullName,
      email: authUser.email ?? '',
      phone: input.phone,
      organisation_name: input.role === 'provider' ? (input.organisationName ?? null) : null,
      role: input.role,
      avatar_url: avatarUrl,
      account_status: 'active',
    })
    .select(
      'id, full_name, email, phone, organisation_name, role, avatar_url, account_status, created_at, updated_at'
    )
    .single();

  if (insertError || !createdProfile) {
    res.status(500).json({ error: 'Unable to create your profile. Please try again.' });
    return;
  }

  let providerRecord: Record<string, unknown> | null = null;
  let beneficiaryRecord: Record<string, unknown> | null = null;

  if (input.role === 'provider') {
    const { data: updatedProvider } = await client
      .from('providers')
      .upsert(
        {
          user_id: authUser.id,
          organisation_name: input.organisationName ?? null,
          address: input.address ?? null,
          city: input.city ?? null,
          state: input.state ?? null,
          postal_code: input.postalCode ?? null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
        },
        { onConflict: 'user_id' }
      )
      .select(
        'id, user_id, provider_code, organisation_name, address, city, state, postal_code, latitude, longitude, availability_status, verification_status, created_at, updated_at'
      )
      .maybeSingle();
    providerRecord = updatedProvider ?? null;
  } else {
    const { data: updatedBeneficiary } = await client
      .from('beneficiaries')
      .upsert(
        {
          user_id: authUser.id,
          address: input.address ?? null,
          city: input.city ?? null,
          state: input.state ?? null,
          postal_code: input.postalCode ?? null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
        },
        { onConflict: 'user_id' }
      )
      .select(
        'id, user_id, beneficiary_code, address, city, state, postal_code, latitude, longitude, verification_status, created_at, updated_at'
      )
      .maybeSingle();
    beneficiaryRecord = updatedBeneficiary ?? null;
  }

  res.status(201).json({
    profile: createdProfile,
    providerRecord,
    beneficiaryRecord,
  });
}
