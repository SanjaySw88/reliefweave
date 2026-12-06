import { z } from 'zod';
import type { DeliveryStatus } from '../types/stage5.js';

const uuidSchema = z.string().uuid('A valid identifier is required.');

export const createDeliverySchema = z.object({
  action: z.literal('create_delivery'),
  orderId: uuidSchema,
  notes: z
    .string()
    .trim()
    .max(500, 'Dispatch notes must be 500 characters or fewer.')
    .optional(),
});

export const updateDeliveryStatusSchema = z.object({
  action: z.literal('update_status'),
  deliveryId: uuidSchema,
  nextStatus: z.enum(['out_for_delivery', 'delivered']),
  deliveryNotes: z
    .string()
    .trim()
    .max(500, 'Delivery notes must be 500 characters or fewer.')
    .optional(),
});

export const markNotificationReadSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('mark_read'),
    notificationId: uuidSchema,
  }),
  z.object({
    action: z.literal('mark_all_read'),
  }),
]);

export type DeliveryTransitionValidation =
  | { allowed: true }
  | { allowed: false; code: 'DUPLICATE_TRANSITION' | 'INVALID_TRANSITION'; reason: string };

/**
 * Pure delivery state-machine guard mirroring the database trigger and RPC checks.
 * Allowed sequence: dispatched -> out_for_delivery -> delivered.
 */
export function validateDeliveryTransition(
  currentStatus: DeliveryStatus,
  nextStatus: 'out_for_delivery' | 'delivered'
): DeliveryTransitionValidation {
  if (currentStatus === nextStatus) {
    return {
      allowed: false,
      code: 'DUPLICATE_TRANSITION',
      reason: `Delivery is already ${currentStatus.replace(/_/g, ' ')}.`,
    };
  }

  if (currentStatus === 'delivered') {
    return {
      allowed: false,
      code: 'DUPLICATE_TRANSITION',
      reason: 'Delivery has already been completed and cannot be updated further.',
    };
  }

  if (currentStatus === 'dispatched' && nextStatus === 'out_for_delivery') {
    return { allowed: true };
  }

  if (currentStatus === 'out_for_delivery' && nextStatus === 'delivered') {
    return { allowed: true };
  }

  return {
    allowed: false,
    code: 'INVALID_TRANSITION',
    reason: `Cannot move delivery from ${currentStatus.replace(/_/g, ' ')} directly to ${nextStatus.replace(/_/g, ' ')}.`,
  };
}

/**
 * Computes average duration in hours between dispatched_at and delivered_at for completed deliveries.
 */
export function computeAverageDeliveryHours(
  deliveries: ReadonlyArray<{
    delivery_status: string;
    dispatched_at: string | null;
    delivered_at: string | null;
  }>
): number | null {
  let totalMs = 0;
  let count = 0;

  for (const d of deliveries) {
    if (d.delivery_status !== 'delivered' || !d.dispatched_at || !d.delivered_at) {
      continue;
    }
    const start = Date.parse(d.dispatched_at);
    const end = Date.parse(d.delivered_at);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      continue;
    }
    totalMs += end - start;
    count += 1;
  }

  if (count === 0) {
    return null;
  }
  return Math.round((totalMs / count / 3_600_000) * 10) / 10;
}

/**
 * Computes fulfillment rate percentage safely without dividing by zero.
 */
export function computePercentage(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((numerator / denominator) * 1000) / 10);
}
