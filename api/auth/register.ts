import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { getSupabaseAdminClient } from '../_lib/supabaseAdmin.ts';
import {
  extractFieldErrors,
  registrationSchema,
} from '../../src/utils/registrationValidation.ts';

function resolveEmailRedirectUrl(): string | undefined {
  const appUrl = (process.env.APP_URL || '').trim();
  if (!appUrl) {
    return undefined;
  }
  try {
    const parsed = new URL(appUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return `${parsed.origin}/auth/callback`;
  } catch {
    return undefined;
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed.' });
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

  const parsed = registrationSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors = extractFieldErrors(parsed.error);
    const firstMessage =
      parsed.error.issues[0]?.message ?? 'Please review the highlighted registration fields.';
    res.status(400).json({
      error: firstMessage,
      fieldErrors,
    });
    return;
  }

  const { client, error: configError } = getSupabaseAdminClient();
  if (!client) {
    res.status(503).json({
      error: configError ?? 'Server registration endpoint is not configured.',
      code: 'SERVER_NOT_CONFIGURED',
    });
    return;
  }

  const data = parsed.data;
  const emailRedirectTo = resolveEmailRedirectUrl();

  const { data: signupData, error: signupError } = await client.auth.signUp({
    email: data.email,
    password: data.password,
    options: {
      ...(emailRedirectTo ? { emailRedirectTo } : {}),
      data: {
        full_name: data.fullName,
        phone: data.phone,
        role: data.role,
        organisation_name: data.role === 'provider' ? (data.organisationName ?? null) : null,
        address: data.address ?? null,
        city: data.city ?? null,
        state: data.state ?? null,
        postal_code: data.postalCode ?? null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
      },
    },
  });

  if (signupError) {
    const normalizedMsg = signupError.message.toLowerCase();
    if (normalizedMsg.includes('already registered') || normalizedMsg.includes('already exists')) {
      res.status(409).json({
        error: 'An account with this email address already exists. Please sign in instead.',
        fieldErrors: { email: 'An account with this email address already exists.' },
      });
      return;
    }
    if (normalizedMsg.includes('password')) {
      res.status(400).json({
        error: 'Password does not meet security requirements.',
        fieldErrors: { password: 'Password does not meet security requirements.' },
      });
      return;
    }
    res.status(400).json({
      error: 'Unable to complete registration. Please verify your details and try again.',
    });
    return;
  }

  // Supabase returns an empty identities array if the email already exists when email confirmation is enabled
  const identities = signupData.user?.identities;
  if (Array.isArray(identities) && identities.length === 0) {
    res.status(409).json({
      error: 'An account with this email address already exists. Please sign in instead.',
      fieldErrors: { email: 'An account with this email address already exists.' },
    });
    return;
  }

  res.status(201).json({
    registered: true,
    role: data.role,
    requiresEmailConfirmation: !signupData.session,
  });
}
