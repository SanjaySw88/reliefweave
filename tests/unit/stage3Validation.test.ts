import { describe, expect, it } from 'vitest';
import {
  addStockSchema,
  adjustItemQuantitySchema,
  nonNegativeApprovedQuantitySchema,
  positiveQuantitySchema,
  reliefRequestSubmissionSchema,
  reviewRequestDecisionSchema,
} from '../../src/utils/stage3Validation';

const RES_FOOD_ID = '11111111-1111-4111-8111-111111111111';
const RES_WATER_ID = '22222222-2222-4222-8222-222222222222';
const REQ_ID = '33333333-3333-4333-8333-333333333333';
const ITEM_ID = '44444444-4444-4444-8444-444444444444';

function buildValidRequestPayload() {
  return {
    idempotencyKey: '55555555-5555-4555-8555-555555555555',
    contactName: 'Nadia Rahman',
    contactPhone: '+1 555 210 9988',
    address: '42 Harbor Shelter Lane, Block B, Bay City, CA 94107',
    priority: 'urgent' as const,
    familySize: 5,
    infantsCount: 1,
    elderlyCount: 2,
    specialNeeds: 'Lactose-free infant formula needed.',
    additionalNotes: 'Accessible entrance near gate 3.',
    items: [
      { resourceId: RES_FOOD_ID, requestedQuantity: 10 },
      { resourceId: RES_WATER_ID, requestedQuantity: 20 },
    ],
  };
}

describe('Stage 3 request validation (reliefRequestSubmissionSchema)', () => {
  it('accepts a valid multi-step relief request submission', () => {
    const result = reliefRequestSubmissionSchema.safeParse(buildValidRequestPayload());
    expect(result.success).toBe(true);
  });

  it('accepts submission with omitted optional specialNeeds and additionalNotes', () => {
    const payload = buildValidRequestPayload();
    const { specialNeeds: _s, additionalNotes: _a, ...minimal } = payload;
    const result = reliefRequestSubmissionSchema.safeParse(minimal);
    expect(result.success).toBe(true);
  });

  it('rejects when infantsCount + elderlyCount exceeds familySize', () => {
    const payload = {
      ...buildValidRequestPayload(),
      familySize: 2,
      infantsCount: 2,
      elderlyCount: 1,
    };
    const result = reliefRequestSubmissionSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === 'familySize')).toBe(true);
    }
  });

  it('rejects requests with no relief items selected', () => {
    const payload = { ...buildValidRequestPayload(), items: [] };
    const result = reliefRequestSubmissionSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('rejects duplicate resource IDs in the same request', () => {
    const payload = {
      ...buildValidRequestPayload(),
      items: [
        { resourceId: RES_FOOD_ID, requestedQuantity: 2 },
        { resourceId: RES_FOOD_ID, requestedQuantity: 3 },
      ],
    };
    const result = reliefRequestSubmissionSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.message.includes('once per relief request'))).toBe(
        true
      );
    }
  });

  it('rejects missing or short idempotency keys and invalid phone numbers', () => {
    const payload = {
      ...buildValidRequestPayload(),
      idempotencyKey: 'short',
      contactPhone: 'abc',
    };
    const result = reliefRequestSubmissionSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });
});

describe('Stage 3 quantity validation', () => {
  it('accepts valid positive integer stock quantities', () => {
    expect(positiveQuantitySchema.safeParse(1).success).toBe(true);
    expect(positiveQuantitySchema.safeParse(250).success).toBe(true);
    expect(positiveQuantitySchema.safeParse(100000).success).toBe(true);
  });

  it('rejects zero, negative, fractional, NaN, and oversized stock quantities', () => {
    expect(positiveQuantitySchema.safeParse(0).success).toBe(false);
    expect(positiveQuantitySchema.safeParse(-5).success).toBe(false);
    expect(positiveQuantitySchema.safeParse(2.5).success).toBe(false);
    expect(positiveQuantitySchema.safeParse(Number.NaN).success).toBe(false);
    expect(positiveQuantitySchema.safeParse(100001).success).toBe(false);
  });

  it('allows zero for approved quantity adjustments but rejects negatives and decimals', () => {
    expect(nonNegativeApprovedQuantitySchema.safeParse(0).success).toBe(true);
    expect(nonNegativeApprovedQuantitySchema.safeParse(15).success).toBe(true);
    expect(nonNegativeApprovedQuantitySchema.safeParse(-1).success).toBe(false);
    expect(nonNegativeApprovedQuantitySchema.safeParse(3.2).success).toBe(false);
  });

  it('validates addStockSchema payloads', () => {
    expect(
      addStockSchema.safeParse({
        resourceId: RES_FOOD_ID,
        quantity: 40,
        notes: 'Received at central hub',
      }).success
    ).toBe(true);

    expect(
      addStockSchema.safeParse({
        resourceId: 'not-a-uuid',
        quantity: 0,
      }).success
    ).toBe(false);
  });
});

describe('Stage 3 admin review and item adjustment validation', () => {
  it('requires a reason of at least 5 characters when rejecting or approving', () => {
    expect(
      reviewRequestDecisionSchema.safeParse({
        action: 'review',
        requestId: REQ_ID,
        decision: 'rejected',
        reason: '   ',
      }).success
    ).toBe(false);

    expect(
      reviewRequestDecisionSchema.safeParse({
        action: 'review',
        requestId: REQ_ID,
        decision: 'rejected',
        reason: 'No',
      }).success
    ).toBe(false);

    expect(
      reviewRequestDecisionSchema.safeParse({
        action: 'review',
        requestId: REQ_ID,
        decision: 'approved',
        reason: 'Household verified by regional relief coordinator.',
      }).success
    ).toBe(true);
  });

  it('requires a valid quantity and explanation when adjusting approved quantities', () => {
    expect(
      adjustItemQuantitySchema.safeParse({
        action: 'adjust_item',
        requestId: REQ_ID,
        requestItemId: ITEM_ID,
        approvedQuantity: 4,
        explanation: '',
      }).success
    ).toBe(false);

    expect(
      adjustItemQuantitySchema.safeParse({
        action: 'adjust_item',
        requestId: REQ_ID,
        requestItemId: ITEM_ID,
        approvedQuantity: 4,
        explanation: 'Aligned quantity with household size of four.',
      }).success
    ).toBe(true);
  });
});
