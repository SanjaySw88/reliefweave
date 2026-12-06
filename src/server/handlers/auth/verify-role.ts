import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { extractBearerToken, getSupabaseAdminClient } from '../_lib/supabaseAdmin.js';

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
      profile: null,
      oauthUser: {
        id: authUser.id,
        email: authUser.email ?? '',
        fullName: oauthName,
        avatarUrl: oauthAvatar,
      },
    });
    return;
  }

  res.status(200).json({
    verified: true,
    needsProfile: false,
    profile,
  });
}
