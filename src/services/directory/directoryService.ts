import type { Stage3ApiResult } from '../stage3/stage3Service';
import type {
  AdminBeneficiariesPayload,
  AdminInventoryPayload,
  AdminOperationsPayload,
  AdminProvidersPayload,
  BeneficiaryProfileData,
  BeneficiaryProfileUpdateInput,
  ProviderAvailabilityStatus,
  VerificationStatus,
} from '../../types/directory';

import { safeApiRequest } from '../apiClient';

async function authenticatedDirectoryFetch<T>(
  url: string,
  accessToken: string,
  options?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH'; body?: unknown }
): Promise<Stage3ApiResult<T>> {
  return safeApiRequest<T>(url, {
    method: options?.method ?? 'GET',
    accessToken,
    body: options?.body,
  });
}

export async function fetchAdminBeneficiaries(
  accessToken: string,
  search?: string
): Promise<Stage3ApiResult<AdminBeneficiariesPayload>> {
  const trimmed = search?.trim() ?? '';
  const query = trimmed ? `?search=${encodeURIComponent(trimmed)}` : '';
  return authenticatedDirectoryFetch<AdminBeneficiariesPayload>(
    `/api/admin/beneficiaries${query}`,
    accessToken
  );
}

export async function updateAdminBeneficiaryVerification(
  accessToken: string,
  payload: {
    beneficiaryId: string;
    verificationStatus: VerificationStatus;
  }
): Promise<
  Stage3ApiResult<{
    beneficiary: {
      id: string;
      beneficiary_code: string;
      verification_status: VerificationStatus;
    };
    changed: boolean;
    message: string;
  }>
> {
  return authenticatedDirectoryFetch('/api/admin/beneficiaries/update', accessToken, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchAdminProviders(
  accessToken: string
): Promise<Stage3ApiResult<AdminProvidersPayload>> {
  return authenticatedDirectoryFetch<AdminProvidersPayload>('/api/admin/providers', accessToken);
}

export async function updateAdminProviderStatus(
  accessToken: string,
  payload: {
    providerId: string;
    verificationStatus?: VerificationStatus;
    availabilityStatus?: ProviderAvailabilityStatus;
  }
): Promise<
  Stage3ApiResult<{
    provider: {
      id: string;
      provider_code: string;
      organisation_name: string | null;
      verification_status: VerificationStatus;
      availability_status: ProviderAvailabilityStatus;
    };
    changed: boolean;
    message: string;
  }>
> {
  return authenticatedDirectoryFetch('/api/admin/providers/update', accessToken, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchAdminInventory(
  accessToken: string,
  resourceId?: string
): Promise<Stage3ApiResult<AdminInventoryPayload>> {
  const query = resourceId ? `?resourceId=${encodeURIComponent(resourceId)}` : '';
  return authenticatedDirectoryFetch<AdminInventoryPayload>(
    `/api/admin/inventory${query}`,
    accessToken
  );
}

export async function fetchAdminOperations(
  accessToken: string
): Promise<Stage3ApiResult<AdminOperationsPayload>> {
  return authenticatedDirectoryFetch<AdminOperationsPayload>('/api/admin/operations', accessToken);
}

export async function fetchBeneficiaryProfile(
  accessToken: string
): Promise<Stage3ApiResult<{ profile: BeneficiaryProfileData }>> {
  return authenticatedDirectoryFetch<{ profile: BeneficiaryProfileData }>(
    '/api/beneficiary/profile',
    accessToken
  );
}

export async function updateBeneficiaryProfile(
  accessToken: string,
  payload: BeneficiaryProfileUpdateInput
): Promise<Stage3ApiResult<{ profile: BeneficiaryProfileData; message: string }>> {
  return authenticatedDirectoryFetch<{ profile: BeneficiaryProfileData; message: string }>(
    '/api/beneficiary/profile',
    accessToken,
    {
      method: 'PUT',
      body: payload,
    }
  );
}
