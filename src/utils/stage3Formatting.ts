import type {
  InventoryTransactionType,
  ReliefRequestPriority,
  ReliefRequestStatus,
} from '../types/stage3';

export const REQUEST_STATUS_LABELS: Record<ReliefRequestStatus, string> = {
  submitted: 'Submitted',
  under_review: 'Under Review',
  approved: 'Approved',
  partially_allocated: 'Partially Allocated',
  allocated: 'Allocated',
  collection_pending: 'Collection Pending',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export const REQUEST_PRIORITY_LABELS: Record<ReliefRequestPriority, string> = {
  standard: 'Standard',
  urgent: 'Urgent',
};

export const INVENTORY_TX_LABELS: Record<InventoryTransactionType, string> = {
  stock_added: 'Stock Added',
  correction: 'Correction',
  reservation: 'Reserved',
  release: 'Released',
  handover_out: 'Handover Out',
  receipt_in: 'Receipt In',
  delivery_out: 'Delivery Dispatched Out',
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  request_approved: 'Request Approved',
  request_rejected: 'Request Rejected',
  request_item_quantity_adjusted: 'Item Quantity Adjusted',
  inventory_stock_added: 'Stock Added',
};

export function formatDateTime(isoString: string | null | undefined): string {
  if (!isoString) {
    return '—';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function getStatusToneClass(status: ReliefRequestStatus): string {
  switch (status) {
    case 'approved':
    case 'allocated':
    case 'delivered':
      return 'text-emerald-700 dark:text-emerald-300';
    case 'rejected':
    case 'cancelled':
      return 'text-red-700 dark:text-red-300';
    case 'submitted':
    case 'under_review':
      return 'text-rw-highlight';
    default:
      return 'text-rw-accent';
  }
}

export function getPriorityToneClass(priority: ReliefRequestPriority): string {
  return priority === 'urgent'
    ? 'text-red-700 dark:text-red-300 font-semibold'
    : 'text-rw-text-secondary font-medium';
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}
