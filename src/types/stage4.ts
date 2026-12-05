export type AllocationStatus =
  | 'pending'
  | 'confirmed'
  | 'partially_fulfilled'
  | 'fulfilled'
  | 'cancelled';

export type AllocationItemStatus =
  | 'calculated'
  | 'reserved'
  | 'ready_for_collection'
  | 'collected'
  | 'delivered'
  | 'released'
  | 'cancelled';

export type OrderStatus =
  | 'created'
  | 'awaiting_collection'
  | 'collecting'
  | 'ready_for_dispatch'
  | 'out_for_delivery'
  | 'delivered'
  | 'completed'
  | 'cancelled';

export type ContributionStatus = 'assigned' | 'preparing' | 'ready' | 'collected' | 'cancelled';

export type TransferStatus = 'pending' | 'in_transit' | 'completed' | 'cancelled';

export interface ProviderSummaryOption {
  id: string;
  provider_code: string;
  organisation_name: string | null;
  provider_name: string;
  city: string | null;
  state: string | null;
  availability_status: string;
}

export interface ResourceSupplyDemandSummary {
  resource_id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  available_stock: number;
  total_approved_demand: number;
  waiting_request_count: number;
  provider_count: number;
}

export interface AllocationItemView {
  id: string;
  allocation_id: string;
  request_item_id: string;
  provider_id: string;
  provider_code: string;
  provider_name: string;
  resource_id: string;
  resource_code: string;
  resource_name: string;
  requested_quantity: number;
  approved_quantity: number;
  already_allocated_quantity: number;
  calculated_quantity: number;
  allocated_quantity: number;
  unit: string;
  item_status: AllocationItemStatus;
}

export interface AllocationView {
  id: string;
  allocation_code: string;
  request_id: string;
  request_code: string;
  request_priority: 'standard' | 'urgent';
  beneficiary_code: string;
  beneficiary_name: string;
  delivery_address: string;
  allocation_status: AllocationStatus;
  calculation_batch_id: string | null;
  notes: string | null;
  cancellation_reason: string | null;
  allocated_at: string;
  confirmed_at: string | null;
  items: AllocationItemView[];
}

export interface OrderContributorView {
  id: string;
  order_id: string;
  provider_id: string;
  provider_code: string;
  provider_name: string;
  organisation_name: string | null;
  is_lead: boolean;
  contribution_status: ContributionStatus;
  pickup_address: string | null;
  confirmed_at: string | null;
  collected_at: string | null;
}

export interface StockTransferView {
  id: string;
  transfer_code: string;
  order_id: string;
  order_code?: string;
  order_status?: OrderStatus;
  from_provider_id: string;
  from_provider_code: string;
  from_provider_name: string;
  to_provider_id: string | null;
  to_provider_code: string;
  to_provider_name: string;
  resource_id: string;
  resource_code: string;
  resource_name: string;
  unit: string;
  quantity: number;
  transfer_status: TransferStatus;
  handover_confirmed_at: string | null;
  receipt_confirmed_at: string | null;
  completed_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface OrderView {
  id: string;
  order_code: string;
  allocation_id: string;
  allocation_code: string;
  request_id: string;
  request_code: string;
  beneficiary_id: string;
  beneficiary_code: string;
  beneficiary_name: string;
  lead_provider_id: string | null;
  lead_provider_code: string;
  lead_provider_name: string;
  order_status: OrderStatus;
  delivery_address: string;
  approved_by: string | null;
  approved_at: string | null;
  approval_notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  contributors: OrderContributorView[];
  transfers: StockTransferView[];
}
