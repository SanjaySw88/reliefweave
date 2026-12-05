import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../../_lib/http.ts';
import { authenticateApiRequest, readQueryString } from '../../_lib/authGuard.ts';
import type {
  AdminBeneficiariesPayload,
  AdminBeneficiaryRow,
  VerificationStatus,
} from '../../../src/types/directory.ts';

interface BeneficiaryDbRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
  city: string | null;
  state: string | null;
  verification_status: VerificationStatus;
  created_at: string;
}

interface ProfileDbRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: string;
}

interface RequestDbRow {
  id: string;
  beneficiary_id: string;
}

export async function handleAdminBeneficiaries(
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

  const search = readQueryString(req.query, 'search');
  const normalizedSearch = search ? search.toLowerCase() : null;

  const [
    { data: rawBeneficiaries, error: benError },
    { data: rawRequests, error: reqError },
  ] = await Promise.all([
    auth.client
      .from('beneficiaries')
      .select('id, user_id, beneficiary_code, city, state, verification_status, created_at')
      .order('created_at', { ascending: false }),
    auth.client.from('relief_requests').select('id, beneficiary_id'),
  ]);

  if (benError || reqError) {
    res.status(500).json({ error: 'Unable to load beneficiaries.' });
    return;
  }

  const beneficiaries = (rawBeneficiaries ?? []) as BeneficiaryDbRow[];
  const requests = (rawRequests ?? []) as RequestDbRow[];

  const userIds = Array.from(new Set(beneficiaries.map((b) => b.user_id).filter(Boolean)));
  const { data: rawProfiles, error: profileError } =
    userIds.length > 0
      ? await auth.client
          .from('profiles')
          .select('id, full_name, email, phone, role')
          .in('id', userIds)
          .eq('role', 'beneficiary')
      : { data: [], error: null };

  if (profileError) {
    res.status(500).json({ error: 'Unable to load beneficiary profiles.' });
    return;
  }

  const profileMap = new Map(
    ((rawProfiles ?? []) as ProfileDbRow[])
      .filter((profile) => profile.role === 'beneficiary')
      .map((profile) => [profile.id, profile])
  );

  const requestCountMap = new Map<string, number>();
  for (const request of requests) {
    requestCountMap.set(
      request.beneficiary_id,
      (requestCountMap.get(request.beneficiary_id) ?? 0) + 1
    );
  }

  const hydrated: AdminBeneficiaryRow[] = beneficiaries
    .filter((ben) => profileMap.has(ben.user_id))
    .map((ben) => {
      const profile = profileMap.get(ben.user_id)!;
      return {
        id: ben.id,
        user_id: ben.user_id,
        beneficiary_code: ben.beneficiary_code,
        full_name: profile.full_name,
        email: profile.email,
        phone: profile.phone ?? null,
        city: ben.city,
        state: ben.state,
        verification_status: ben.verification_status,
        request_count: requestCountMap.get(ben.id) ?? 0,
        created_at: ben.created_at,
      };
    });

  const filtered = normalizedSearch
    ? hydrated.filter(
        (row) =>
          row.full_name.toLowerCase().includes(normalizedSearch) ||
          row.beneficiary_code.toLowerCase().includes(normalizedSearch)
      )
    : hydrated;

  const payload: AdminBeneficiariesPayload = {
    beneficiaries: filtered,
    totalCount: hydrated.length,
  };

  res.status(200).json(payload);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminBeneficiaries(req, res);
}
