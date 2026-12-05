import { describe, expect, it } from 'vitest';
import {
  computeAverageDeliveryHours,
  computePercentage,
  createDeliverySchema,
  markNotificationReadSchema,
  updateDeliveryStatusSchema,
  validateDeliveryTransition,
} from '../../src/utils/stage5Validation';

describe('Stage 5 — Delivery Transition & Validation Unit Tests', () => {
  it('allows only dispatched -> out_for_delivery -> delivered transitions', () => {
    expect(validateDeliveryTransition('dispatched', 'out_for_delivery')).toEqual({ allowed: true });
    expect(validateDeliveryTransition('out_for_delivery', 'delivered')).toEqual({ allowed: true });

    // Out-of-order jump rejected
    const skipped = validateDeliveryTransition('dispatched', 'delivered');
    expect(skipped.allowed).toBe(false);
    if (!skipped.allowed) {
      expect(skipped.code).toBe('INVALID_TRANSITION');
    }

    // Duplicate updates rejected
    const dupOut = validateDeliveryTransition('out_for_delivery', 'out_for_delivery');
    expect(dupOut.allowed).toBe(false);
    if (!dupOut.allowed) {
      expect(dupOut.code).toBe('DUPLICATE_TRANSITION');
    }

    // Updating after delivered rejected (both duplicate delivered and backward transition)
    const afterDelivered = validateDeliveryTransition('delivered', 'out_for_delivery');
    expect(afterDelivered.allowed).toBe(false);
    if (!afterDelivered.allowed) {
      expect(afterDelivered.code).toBe('DUPLICATE_TRANSITION');
    }
  });

  it('validates createDelivery, updateDeliveryStatus, and markNotificationRead schemas', () => {
    const validUuid = '50000000-0000-4000-8000-000000000001';

    expect(
      createDeliverySchema.safeParse({
        action: 'create_delivery',
        orderId: validUuid,
        notes: 'Loaded onto relief van #4',
      }).success
    ).toBe(true);

    expect(
      createDeliverySchema.safeParse({
        action: 'create_delivery',
        orderId: 'not-a-uuid',
      }).success
    ).toBe(false);

    expect(
      updateDeliveryStatusSchema.safeParse({
        action: 'update_status',
        deliveryId: validUuid,
        nextStatus: 'delivered',
        deliveryNotes: 'Signed by household representative.',
      }).success
    ).toBe(true);

    expect(
      updateDeliveryStatusSchema.safeParse({
        action: 'update_status',
        deliveryId: validUuid,
        nextStatus: 'dispatched',
      }).success
    ).toBe(false);

    expect(
      markNotificationReadSchema.safeParse({
        action: 'mark_all_read',
      }).success
    ).toBe(true);

    expect(
      markNotificationReadSchema.safeParse({
        action: 'mark_read',
        notificationId: validUuid,
      }).success
    ).toBe(true);
  });

  it('computes average delivery duration hours and safe percentages accurately', () => {
    const avg = computeAverageDeliveryHours([
      {
        delivery_status: 'delivered',
        dispatched_at: '2026-06-01T08:00:00.000Z',
        delivered_at: '2026-06-01T10:30:00.000Z', // 2.5h
      },
      {
        delivery_status: 'delivered',
        dispatched_at: '2026-06-01T09:00:00.000Z',
        delivered_at: '2026-06-01T12:30:00.000Z', // 3.5h
      },
      {
        delivery_status: 'out_for_delivery',
        dispatched_at: '2026-06-01T10:00:00.000Z',
        delivered_at: null,
      },
    ]);
    expect(avg).toBe(3);
    expect(computeAverageDeliveryHours([])).toBeNull();

    expect(computePercentage(3, 4)).toBe(75);
    expect(computePercentage(0, 0)).toBe(0);
    expect(computePercentage(12, 10)).toBe(100);
  });
});
