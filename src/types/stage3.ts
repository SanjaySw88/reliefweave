export type ReliefRequestStatus =
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'partially_allocated'
  | 'allocated'
  | 'collection_pending'
  | 'out_for_delivery'
  | 'delivered'
  | 'rejected'
  | 'cancelled';

export type ReliefRequestPriority = 'standard' | 'urgent';

export type InventoryTransactionType =
  | 'stock_added'
  | 'correction'
  | 'reservation'
  | 'release'
  | 'handover_out'
  | 'receipt_in'
  | 'delivery_out';

export interface ResourceCatalogItem {
  id: string;
  resource_code: string;
  resource_name: string;
  category: string;
  unit: string;
  description: string | null;
  is_active: boolean;
}

export interface HouseholdSummary {
  contact_name?: string;
  contact_phone?: string;
  infants_count?: number;
  elderly_count?: number;
  special_needs?: string | null;
}

export interface ReliefRequestItemView {
  id: string;
  request_id: string;
  resource_id: string;
  resource_code: string;
  resource_name: string;
  category: string;
  requested_quantity: number;
  approved_quantity: number;
  allocated_quantity: number;
  unit: string;
}

export interface ReliefRequestView {
  id: string;
  request_code: string;
  beneficiary_id: string;
  beneficiary_code?: string;
  beneficiary_name?: string;
  beneficiary_email?: string;
  beneficiary_phone?: string | null;
  request_status: ReliefRequestStatus;
  priority: ReliefRequestPriority;
  family_size: number;
  address: string;
  additional_notes: string | null;
  household_summary: HouseholdSummary;
  submitted_at: string;
  reviewed_by: string | null;
  reviewed_by_name?: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  items: ReliefRequestItemView[];
}

export interface AuditLogView {
  id: string;
  actor_id: string | null;
  actor_name?: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ProviderInventoryItemView {
  id: string;
  provider_id: string;
  resource_id: string;
  resource_code: string;
  resource_name: string;
  category: string;
  unit: string;
  total_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
  updated_at: string;
}

export interface InventoryTransactionView {
  id: string;
  provider_id: string;
  resource_id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  transaction_type: InventoryTransactionType;
  quantity: number;
  reference_type: string | null;
  notes: string | null;
  created_at: string;
}
