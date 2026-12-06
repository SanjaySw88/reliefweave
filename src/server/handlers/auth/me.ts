import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { extractBearerToken, getSupabaseAdminClient } from '../_lib/supabaseAdmin.ts';

interface ProfileRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  organisation_name: string | null;
  role: 'admin' | 'provider' | 'beneficiary';
  avatar_url: string | null;
  account_status: 'active' | 'suspended' | 'pending';
  created_at: string;
  updated_at: string;
}

interface ProviderRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  availability_status: 'available' | 'limited' | 'unavailable';
  verification_status: 'pending' | 'verified' | 'rejected';
  created_at: string;
  updated_at: string;
}

interface BeneficiaryRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
  address: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  verification_status: 'pending' | 'verified' | 'rejected';
  created_at: string;
  updated_at: string;
}

function getQueryParam(
  query: Record<string, string | string[] | undefined> | undefined,
  key: string
): string | null {
  const value = query?.[key];
  if (typeof value === 'string') {
    return value.trim().toLowerCase() || null;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0].trim().toLowerCase() || null;
  }
  return null;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const { client, error: configError } = getSupabaseAdminClient();
  if (!client) {
    res.status(503).json({
      error: configError ?? 'Server verification is not configured.',
      code: 'SERVER_NOT_CONFIGURED',
    });
    return;
  }

  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) {
    res.status(401).json({ error: 'Session is invalid or has expired.', code: 'INVALID_SESSION' });
    return;
  }

  const authUser = userData.user;
  const requiredRole = getQueryParam(req.query, 'requiredRole');

  const { data: profile, error: profileError } = await client
    .from('profiles')
    .select(
      'id, full_name, email, phone, organisation_name, role, avatar_url, account_status, created_at, updated_at'
    )
    .eq('id', authUser.id)
    .maybeSingle<ProfileRow>();

  if (profileError) {
    res.status(500).json({ error: 'Unable to verify account profile right now.' });
    return;
  }

  if (!profile) {
    if (requiredRole) {
      res.status(403).json({ error: 'Profile setup must be completed before accessing this route.' });
      return;
    }

    const metadata = authUser.user_metadata as Record<string, unknown> | undefined;
    const oauthName =
      typeof metadata?.full_name === 'string'
        ? metadata.full_name
        : typeof metadata?.name === 'string'
          ? metadata.name
          : '';
    const oauthAvatar =
      typeof metadata?.avatar_url === 'string'
        ? metadata.avatar_url
        : typeof metadata?.picture === 'string'
          ? metadata.picture
          : null;

    res.status(200).json({
      verified: true,
      needsProfile: true,
      role: null,
      profile: null,
      providerRecord: null,
      beneficiaryRecord: null,
      oauthUser: {
        id: authUser.id,
        email: authUser.email ?? '',
        fullName: oauthName,
        avatarUrl: oauthAvatar,
      },
    });
    return;
  }

  if (
    requiredRole &&
    (requiredRole === 'admin' || requiredRole === 'provider' || requiredRole === 'beneficiary') &&
    profile.role !== requiredRole
  ) {
    res.status(403).json({
      error: 'You do not have permission to access this role resource.',
      verifiedRole: profile.role,
    });
    return;
  }

  let providerRecord: ProviderRow | null = null;
  let beneficiaryRecord: BeneficiaryRow | null = null;

  if (profile.role === 'provider') {
    const { data: providerData } = await client
      .from('providers')
      .select(
        'id, user_id, provider_code, organisation_name, address, city, state, postal_code, latitude, longitude, availability_status, verification_status, created_at, updated_at'
      )
      .eq('user_id', authUser.id)
      .maybeSingle<ProviderRow>();
    providerRecord = providerData ?? null;
  } else if (profile.role === 'beneficiary') {
    const { data: beneficiaryData } = await client
      .from('beneficiaries')
      .select(
        'id, user_id, beneficiary_code, address, city, state, postal_code, latitude, longitude, verification_status, created_at, updated_at'
      )
      .eq('user_id', authUser.id)
      .maybeSingle<BeneficiaryRow>();
    beneficiaryRecord = beneficiaryData ?? null;
  }

  res.status(200).json({
    verified: true,
    needsProfile: false,
    role: profile.role,
    profile,
    providerRecord,
    beneficiaryRecord,
  });
}
