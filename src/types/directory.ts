export type VerificationStatus = 'pending' | 'verified' | 'rejected';
export type ProviderAvailabilityStatus = 'available' | 'limited' | 'unavailable';

export interface AdminBeneficiaryRow {
  id: string;
  user_id: string;
  beneficiary_code: string;
  full_name: string;
  email: string;
  phone: string | null;
  city: string | null;
  state: string | null;
  verification_status: VerificationStatus;
  request_count: number;
  created_at: string;
}

export interface AdminBeneficiariesPayload {
  beneficiaries: AdminBeneficiaryRow[];
  totalCount: number;
}

export interface AdminProviderRow {
  id: string;
  user_id: string;
  provider_code: string;
  organisation_name: string | null;
  contact_name: string;
  city: string | null;
  state: string | null;
  verification_status: VerificationStatus;
  availability_status: ProviderAvailabilityStatus;
  total_stock: number;
  reserved_stock: number;
  available_stock: number;
  created_at: string;
}

export interface AdminProvidersPayload {
  providers: AdminProviderRow[];
  totalCount: number;
}

export interface AdminInventoryResourceTotal {
  resource_id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  provider_count: number;
  total_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
}

export interface AdminInventoryRow {
  id: string;
  provider_id: string;
  provider_code: string;
  organisation_name: string | null;
  provider_city: string | null;
  resource_id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  total_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
  updated_at: string;
}

export interface AdminInventoryPayload {
  resourceTotals: AdminInventoryResourceTotal[];
  rows: AdminInventoryRow[];
  selectedResourceId: string | null;
}

export interface StatusCountItem {
  status: string;
  count: number;
}

export interface AdminOperationsPayload {
  generatedAt: string;
  totalRequests: number;
  requestsByStatus: StatusCountItem[];
  totalOrders: number;
  ordersByStatus: StatusCountItem[];
  allocationsPendingConfirmation: number;
  transfersAwaitingHandover: number;
  transfersAwaitingReceipt: number;
  transfersAwaitingTotal: number;
}

export interface BeneficiaryProfileData {
  id: string;
  user_id: string;
  beneficiary_code: string;
  full_name: string;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  verification_status: VerificationStatus;
}

export interface BeneficiaryProfileUpdateInput {
  fullName: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
}
