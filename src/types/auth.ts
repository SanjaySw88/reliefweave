export type UserRole = 'admin' | 'provider' | 'beneficiary';

export type PublicRegistrableRole = 'provider' | 'beneficiary';

export type AccountStatus = 'active' | 'suspended' | 'pending';

export type VerificationStatus = 'pending' | 'verified' | 'rejected';

export type ProviderAvailabilityStatus = 'available' | 'limited' | 'unavailable';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  organisation_name: string | null;
  role: UserRole;
  avatar_url: string | null;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface ProviderRecord {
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
  availability_status: ProviderAvailabilityStatus;
  verification_status: VerificationStatus;
  created_at: string;
  updated_at: string;
}

export interface BeneficiaryRecord {
  id: string;
  user_id: string;
  beneficiary_code: string;
  address: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  verification_status: VerificationStatus;
  created_at: string;
  updated_at: string;
}

export interface SignUpPayload {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  organisationName?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  role: PublicRegistrableRole;
}

export interface CompleteOAuthProfilePayload {
  fullName: string;
  phone: string;
  organisationName?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  role: PublicRegistrableRole;
}

export type AuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'needs_profile'
  | 'authenticated'
  | 'session_expired'
  | 'suspended';

export interface AuthState {
  status: AuthStatus;
  userId: string | null;
  email: string | null;
  profile: UserProfile | null;
  providerRecord: ProviderRecord | null;
  beneficiaryRecord: BeneficiaryRecord | null;
  accessToken: string | null;
  errorMessage: string | null;
}

export interface RoleCardConfig {
  role: UserRole;
  label: string;
  description: string;
  allowsPublicRegistration: boolean;
}
