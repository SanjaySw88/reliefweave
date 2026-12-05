import type {
  BeneficiaryRecord,
  CompleteOAuthProfilePayload,
  ProviderRecord,
  SignUpPayload,
  UserProfile,
} from '../../types/auth';
import {
  completeOAuthProfileSchema,
  extractFieldErrors,
  registrationSchema,
  type FieldErrorMap,
} from '../../utils/registrationValidation';
import { isPublicRegistrableRole } from '../../utils/roles';
import { getSupabaseClient } from './supabaseClient';

export interface AuthActionResult<T = undefined> {
  data?: T;
  error: string | null;
  fieldErrors?: FieldErrorMap;
}

export interface VerifiedProfileResponse {
  profile: UserProfile | null;
  providerRecord: ProviderRecord | null;
  beneficiaryRecord: BeneficiaryRecord | null;
  needsProfile: boolean;
  oauthDefaults?: {
    fullName: string;
    email: string;
    avatarUrl: string | null;
  };
}

const GENERIC_LOGIN_ERROR =
  'Invalid email or password. Please check your credentials and try again.';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase client is not configured.');
  }
  return client;
}

/**
 * Fetches the authenticated user's profile, authoritative role, and linked
 * provider (PRV-...) or beneficiary (BEN-...) record via /api/auth/me.
 * Falls back to Supabase's JWT-verified, RLS-enforced tables if the server
 * service role key is not configured yet.
 */
export async function fetchVerifiedProfile(
  accessToken: string,
  userId: string
): Promise<AuthActionResult<VerifiedProfileResponse>> {
  try {
    const response = await fetch('/api/auth/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (response.ok) {
      const payload = (await response.json()) as {
        profile: UserProfile | null;
        providerRecord?: ProviderRecord | null;
        beneficiaryRecord?: BeneficiaryRecord | null;
        needsProfile: boolean;
        oauthUser?: {
          email: string;
          fullName: string;
          avatarUrl: string | null;
        };
      };
      return {
        data: {
          profile: payload.profile,
          providerRecord: payload.providerRecord ?? null,
          beneficiaryRecord: payload.beneficiaryRecord ?? null,
          needsProfile: payload.needsProfile,
          oauthDefaults: payload.oauthUser
            ? {
                fullName: payload.oauthUser.fullName,
                email: payload.oauthUser.email,
                avatarUrl: payload.oauthUser.avatarUrl,
              }
            : undefined,
        },
        error: null,
      };
    }

    if (response.status === 401) {
      return { error: 'SESSION_EXPIRED' };
    }

    if (response.status !== 503 && response.status !== 404) {
      return { error: 'Unable to verify your account role right now. Please try again.' };
    }
  } catch {
    // Network error reaching /api — fall through to Supabase RLS-verified query
  }

  const supabase = requireClient();
  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError || !userResult.user) {
    return { error: 'SESSION_EXPIRED' };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select(
      'id, full_name, email, phone, organisation_name, role, avatar_url, account_status, created_at, updated_at'
    )
    .eq('id', userId)
    .maybeSingle<UserProfile>();

  if (profileError) {
    return { error: 'Unable to load your profile from the database.' };
  }

  if (!profile) {
    const metadata = userResult.user.user_metadata as Record<string, unknown> | undefined;
    const fullName =
      typeof metadata?.full_name === 'string'
        ? metadata.full_name
        : typeof metadata?.name === 'string'
          ? metadata.name
          : '';
    const avatarUrl =
      typeof metadata?.avatar_url === 'string'
        ? metadata.avatar_url
        : typeof metadata?.picture === 'string'
          ? metadata.picture
          : null;

    return {
      data: {
        profile: null,
        providerRecord: null,
        beneficiaryRecord: null,
        needsProfile: true,
        oauthDefaults: {
          fullName,
          email: userResult.user.email ?? '',
          avatarUrl,
        },
      },
      error: null,
    };
  }

  let providerRecord: ProviderRecord | null = null;
  let beneficiaryRecord: BeneficiaryRecord | null = null;

  if (profile.role === 'provider') {
    const { data: providerData } = await supabase
      .from('providers')
      .select(
        'id, user_id, provider_code, organisation_name, address, city, state, postal_code, latitude, longitude, availability_status, verification_status, created_at, updated_at'
      )
      .eq('user_id', userId)
      .maybeSingle<ProviderRecord>();
    providerRecord = providerData ?? null;
  } else if (profile.role === 'beneficiary') {
    const { data: beneficiaryData } = await supabase
      .from('beneficiaries')
      .select(
        'id, user_id, beneficiary_code, address, city, state, postal_code, latitude, longitude, verification_status, created_at, updated_at'
      )
      .eq('user_id', userId)
      .maybeSingle<BeneficiaryRecord>();
    beneficiaryRecord = beneficiaryData ?? null;
  }

  return {
    data: {
      profile,
      providerRecord,
      beneficiaryRecord,
      needsProfile: false,
    },
    error: null,
  };
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<AuthActionResult<{ accessToken: string; userId: string }>> {
  const supabase = requireClient();
  const trimmedEmail = email.trim().toLowerCase();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: trimmedEmail,
    password,
  });

  if (error || !data.session || !data.user) {
    if (error?.message.toLowerCase().includes('email not confirmed')) {
      return {
        error:
          'Please verify your email address using the confirmation link sent to your inbox before signing in.',
      };
    }
    return { error: GENERIC_LOGIN_ERROR };
  }

  return {
    data: {
      accessToken: data.session.access_token,
      userId: data.user.id,
    },
    error: null,
  };
}

export interface SignUpOutcome {
  requiresEmailConfirmation: boolean;
}

export async function signUpWithEmailPassword(
  payload: SignUpPayload
): Promise<AuthActionResult<SignUpOutcome>> {
  if (!isPublicRegistrableRole(payload.role)) {
    return {
      error: 'Administrator accounts cannot be created through public registration.',
      fieldErrors: { role: 'Public registration is limited to Provider and Beneficiary accounts.' },
    };
  }

  const validation = registrationSchema.safeParse(payload);
  if (!validation.success) {
    return {
      error: validation.error.issues[0]?.message ?? 'Please review the highlighted fields.',
      fieldErrors: extractFieldErrors(validation.error),
    };
  }

  const valid = validation.data;

  // Prefer server-side validated /api/auth/register endpoint
  try {
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(valid),
    });

    if (response.ok) {
      const json = (await response.json()) as {
        registered: boolean;
        requiresEmailConfirmation: boolean;
      };
      return {
        data: {
          requiresEmailConfirmation: json.requiresEmailConfirmation,
        },
        error: null,
      };
    }

    if (response.status !== 503 && response.status !== 404) {
      const errBody = (await response.json().catch(() => null)) as {
        error?: string;
        fieldErrors?: FieldErrorMap;
      } | null;
      return {
        error: errBody?.error ?? 'Unable to complete registration. Please check your details.',
        fieldErrors: errBody?.fieldErrors,
      };
    }
  } catch {
    // Fall back to direct Supabase Auth signup only if /api is unreachable
  }

  const supabase = requireClient();
  const { data, error } = await supabase.auth.signUp({
    email: valid.email,
    password: valid.password,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback`,
      data: {
        full_name: valid.fullName,
        phone: valid.phone,
        role: valid.role,
        organisation_name: valid.role === 'provider' ? (valid.organisationName ?? null) : null,
        address: valid.address ?? null,
        city: valid.city ?? null,
        state: valid.state ?? null,
        postal_code: valid.postalCode ?? null,
      },
    },
  });

  if (error) {
    if (error.message.toLowerCase().includes('password')) {
      return {
        error: 'Password does not meet security requirements.',
        fieldErrors: { password: 'Use at least 8 characters including letters and numbers.' },
      };
    }
    return {
      error:
        'Unable to complete registration. Please verify your details and try again, or sign in if you already have an account.',
    };
  }

  return {
    data: {
      requiresEmailConfirmation: !data.session,
    },
    error: null,
  };
}

export async function signInWithGoogleOAuth(): Promise<AuthActionResult> {
  const supabase = requireClient();

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/auth/callback`,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    return {
      error: 'Google sign-in could not be started. Verify that Google OAuth is enabled in Supabase.',
    };
  }

  return { error: null };
}

export interface CompletedProfileOutcome {
  profile: UserProfile;
  providerRecord: ProviderRecord | null;
  beneficiaryRecord: BeneficiaryRecord | null;
}

export async function completeOAuthProfile(
  accessToken: string,
  userId: string,
  email: string,
  avatarUrl: string | null,
  payload: CompleteOAuthProfilePayload
): Promise<AuthActionResult<CompletedProfileOutcome>> {
  if (!isPublicRegistrableRole(payload.role)) {
    return {
      error: 'Please select either Provider or Beneficiary to complete registration.',
      fieldErrors: { role: 'Select Provider or Beneficiary.' },
    };
  }

  const validation = completeOAuthProfileSchema.safeParse(payload);
  if (!validation.success) {
    return {
      error: validation.error.issues[0]?.message ?? 'Please review the highlighted fields.',
      fieldErrors: extractFieldErrors(validation.error),
    };
  }

  const valid = validation.data;

  try {
    const response = await fetch('/api/auth/complete-oauth-profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      body: JSON.stringify(valid),
    });

    if (response.ok) {
      const json = (await response.json()) as {
        profile: UserProfile;
        providerRecord?: ProviderRecord | null;
        beneficiaryRecord?: BeneficiaryRecord | null;
      };
      return {
        data: {
          profile: json.profile,
          providerRecord: json.providerRecord ?? null,
          beneficiaryRecord: json.beneficiaryRecord ?? null,
        },
        error: null,
      };
    }

    if (response.status !== 503 && response.status !== 404) {
      const errBody = (await response.json().catch(() => null)) as {
        error?: string;
        fieldErrors?: FieldErrorMap;
      } | null;
      return {
        error: errBody?.error ?? 'Unable to complete your registration.',
        fieldErrors: errBody?.fieldErrors,
      };
    }
  } catch {
    // Fall back to RLS-enforced insert when server service role key is not configured
  }

  const supabase = requireClient();
  const { data: inserted, error: insertError } = await supabase
    .from('profiles')
    .insert({
      id: userId,
      full_name: valid.fullName,
      email,
      phone: valid.phone,
      organisation_name: valid.role === 'provider' ? (valid.organisationName ?? null) : null,
      role: valid.role,
      avatar_url: avatarUrl,
      account_status: 'active',
    })
    .select(
      'id, full_name, email, phone, organisation_name, role, avatar_url, account_status, created_at, updated_at'
    )
    .single<UserProfile>();

  if (insertError || !inserted) {
    return { error: 'Unable to save your profile. Please try again.' };
  }

  let providerRecord: ProviderRecord | null = null;
  let beneficiaryRecord: BeneficiaryRecord | null = null;

  if (valid.role === 'provider') {
    const { data: updatedProvider } = await supabase
      .from('providers')
      .update({
        organisation_name: valid.organisationName ?? null,
        address: valid.address ?? null,
        city: valid.city ?? null,
        state: valid.state ?? null,
        postal_code: valid.postalCode ?? null,
      })
      .eq('user_id', userId)
      .select(
        'id, user_id, provider_code, organisation_name, address, city, state, postal_code, latitude, longitude, availability_status, verification_status, created_at, updated_at'
      )
      .maybeSingle<ProviderRecord>();
    providerRecord = updatedProvider ?? null;
  } else {
    const { data: updatedBeneficiary } = await supabase
      .from('beneficiaries')
      .update({
        address: valid.address ?? null,
        city: valid.city ?? null,
        state: valid.state ?? null,
        postal_code: valid.postalCode ?? null,
      })
      .eq('user_id', userId)
      .select(
        'id, user_id, beneficiary_code, address, city, state, postal_code, latitude, longitude, verification_status, created_at, updated_at'
      )
      .maybeSingle<BeneficiaryRecord>();
    beneficiaryRecord = updatedBeneficiary ?? null;
  }

  return {
    data: {
      profile: inserted,
      providerRecord,
      beneficiaryRecord,
    },
    error: null,
  };
}

export async function requestPasswordResetEmail(email: string): Promise<AuthActionResult> {
  const supabase = requireClient();
  const trimmedEmail = email.trim().toLowerCase();

  const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
    redirectTo: `${window.location.origin}/reset-password`,
  });

  if (error && error.status === 429) {
    return { error: 'Too many reset requests. Please wait a few minutes before trying again.' };
  }

  return { error: null };
}

export async function updateUserPassword(newPassword: string): Promise<AuthActionResult> {
  const supabase = requireClient();
  const { error } = await supabase.auth.updateUser({ password: newPassword });

  if (error) {
    return {
      error:
        'Unable to update your password. Your reset link may have expired — please request a new one.',
    };
  }

  return { error: null };
}

export async function signOutUser(): Promise<AuthActionResult> {
  const supabase = requireClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    return { error: 'Unable to sign out cleanly. Please refresh the page.' };
  }
  return { error: null };
}
