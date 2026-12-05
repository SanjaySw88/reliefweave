import { describe, expect, it } from 'vitest';
import {
  computeLargestRemainderAllocation,
  computeMultiProviderSplit,
  isValidOrderStatusTransition,
} from '../../src/utils/allocationMath';
import {
  cancelOrderSchema,
  confirmAllocationSchema,
  confirmHandoverSchema,
} from '../../src/utils/stage4Validation';

describe('Stage 4 proportional allocation math (Largest Remainder Method)', () => {
  it('computes the canonical 8 / 16 / 24 demand example with 24 available stock -> 4 / 8 / 12', () => {
    const result = computeLargestRemainderAllocation(24, [
      { id: 'req-a', demand: 8 },
      { id: 'req-b', demand: 16 },
      { id: 'req-c', demand: 24 },
    ]);

    expect(result.totalDemand).toBe(48);
    expect(result.totalAllocated).toBe(24);
    expect(result.allocations.map((a) => a.allocatedQuantity)).toEqual([4, 8, 12]);
  });

  it('handles rounding edge cases with largest remainders and deterministic tie-breaking', () => {
    // 1, 2, 3 with stock 5 (total demand 6):
    // exact shares: 5/6 (0 rem 5), 10/6 (1 rem 4), 15/6 (2 rem 3)
    // floor sum = 3, remaining = 2 -> goes to rem 5 and rem 4 -> [1, 2, 2]
    const uneven = computeLargestRemainderAllocation(5, [
      { id: 'r1', demand: 1 },
      { id: 'r2', demand: 2 },
      { id: 'r3', demand: 3 },
    ]);
    expect(uneven.totalAllocated).toBe(5);
    expect(uneven.allocations.map((a) => a.allocatedQuantity)).toEqual([1, 2, 2]);
    for (const row of uneven.allocations) {
      expect(row.allocatedQuantity).toBeLessThanOrEqual(row.demand);
    }

    // Equal 3-way tie with 1 unit: urgent request wins tie-break
    const equalTieOne = computeLargestRemainderAllocation(1, [
      { id: 'std-1', demand: 1, priority: 'standard', submittedAt: '2026-01-01T00:00:00Z' },
      { id: 'urg-1', demand: 1, priority: 'urgent', submittedAt: '2026-01-02T00:00:00Z' },
      { id: 'std-2', demand: 1, priority: 'standard', submittedAt: '2026-01-01T01:00:00Z' },
    ]);
    expect(equalTieOne.totalAllocated).toBe(1);
    expect(equalTieOne.allocations.map((a) => a.allocatedQuantity)).toEqual([0, 1, 0]);

    // Equal 3-way split with 2 units
    const equalTieTwo = computeLargestRemainderAllocation(2, [
      { id: 'a', demand: 1 },
      { id: 'b', demand: 1 },
      { id: 'c', demand: 1 },
    ]);
    expect(equalTieTwo.totalAllocated).toBe(2);
    expect(equalTieTwo.allocations.map((a) => a.allocatedQuantity)).toEqual([1, 1, 0]);

    // Prime denominator check: sum must exactly equal stock and never exceed demand
    const primes = computeLargestRemainderAllocation(31, [
      { id: 'p1', demand: 7 },
      { id: 'p2', demand: 13 },
      { id: 'p3', demand: 19 },
      { id: 'p4', demand: 29 },
    ]);
    expect(primes.totalAllocated).toBe(31);
    for (const row of primes.allocations) {
      expect(row.allocatedQuantity).toBeGreaterThanOrEqual(0);
      expect(row.allocatedQuantity).toBeLessThanOrEqual(row.demand);
    }
  });

  it('never exceeds approved demand when available stock exceeds total demand', () => {
    const surplus = computeLargestRemainderAllocation(100, [
      { id: 'r1', demand: 5 },
      { id: 'r2', demand: 12 },
    ]);

    expect(surplus.totalDemand).toBe(17);
    expect(surplus.totalAllocated).toBe(17);
    expect(surplus.allocations.map((a) => a.allocatedQuantity)).toEqual([5, 12]);
  });

  it('returns zero allocations when available stock is zero or total demand is zero', () => {
    const zeroStock = computeLargestRemainderAllocation(0, [
      { id: 'r1', demand: 10 },
      { id: 'r2', demand: 20 },
    ]);
    expect(zeroStock.totalAllocated).toBe(0);
    expect(zeroStock.allocations.map((a) => a.allocatedQuantity)).toEqual([0, 0]);

    const zeroDemand = computeLargestRemainderAllocation(50, [
      { id: 'r1', demand: 0 },
      { id: 'r2', demand: 0 },
    ]);
    expect(zeroDemand.totalAllocated).toBe(0);
    expect(zeroDemand.allocations.map((a) => a.allocatedQuantity)).toEqual([0, 0]);
  });

  it('rejects negative, fractional, NaN, or duplicate demand inputs and invalid stock', () => {
    expect(() =>
      computeLargestRemainderAllocation(10, [{ id: 'r1', demand: -5 }])
    ).toThrow(/Invalid demand/i);

    expect(() =>
      computeLargestRemainderAllocation(10, [{ id: 'r1', demand: 2.5 }])
    ).toThrow(/Invalid demand/i);

    expect(() =>
      computeLargestRemainderAllocation(10, [{ id: 'r1', demand: Number.NaN }])
    ).toThrow(/Invalid demand/i);

    expect(() =>
      computeLargestRemainderAllocation(-1, [{ id: 'r1', demand: 5 }])
    ).toThrow(/Available stock/i);

    expect(() =>
      computeLargestRemainderAllocation(10, [
        { id: 'dup', demand: 5 },
        { id: 'dup', demand: 5 },
      ])
    ).toThrow(/Duplicate demand/i);
  });

  it('allocates exact REQ-000008 inputs (stock 10 and 1, demand 5) -> 5 total (RESQ S 5, RESQ team 0)', () => {
    // Stock: RESQ S (PRV-000003) = 10, RESQ team (PRV-000001) = 1, total = 11
    // Demand: Food Packets approved = 5 -> target = min(5, 11) = 5
    // Exact shares: 50/11 = 4 rem 6/11 (PRV-000003), 5/11 = 0 rem 5/11 (PRV-000001)
    // Leftover 1 unit goes to largest remainder (6/11 > 5/11) -> PRV-000003 = 5, PRV-000001 = 0, total = 5
    const result = computeMultiProviderSplit(5, [
      { providerId: 'PRV-000003', availableStock: 10 },
      { providerId: 'PRV-000001', availableStock: 1 },
    ]);

    expect(result.totalAvailableStock).toBe(11);
    expect(result.targetAllocation).toBe(5);
    expect(result.totalAllocated).toBe(5);
    expect(result.splits).toEqual([
      expect.objectContaining({
        providerId: 'PRV-000003',
        availableStock: 10,
        floorQuantity: 4,
        remainderNumerator: 6,
        allocatedQuantity: 5,
      }),
      expect.objectContaining({
        providerId: 'PRV-000001',
        availableStock: 1,
        floorQuantity: 0,
        remainderNumerator: 5,
        allocatedQuantity: 0,
      }),
    ]);
  });

  it('splits multi-provider allocations using Largest Remainder so total always equals min(approvedDemand, totalAvailableStock)', () => {
    // 3:1 provider stock ratio (e.g. PRV-000003 has 15, PRV-000001 has 5) for approved demand 5:
    // Exact shares: 3.75 (floor 3, rem 15/20) and 1.25 (floor 1, rem 5/20) -> leftover 1 goes to PRV-000003 => [4, 1], sum = 5
    const ratioThreeToOne = computeMultiProviderSplit(5, [
      { providerId: 'PRV-000003', availableStock: 15 },
      { providerId: 'PRV-000001', availableStock: 5 },
    ]);
    expect(ratioThreeToOne.totalAllocated).toBe(5);
    expect(ratioThreeToOne.splits.map((s) => s.allocatedQuantity)).toEqual([4, 1]);

    // 2:1 provider stock ratio (e.g. PRV-000003 has 4, PRV-000001 has 2) for approved demand 5:
    // Exact shares: 3.333 (floor 3, rem 2/6) and 1.667 (floor 1, rem 4/6) -> leftover 1 goes to PRV-000001 => [3, 2], sum = 5
    const ratioTwoToOne = computeMultiProviderSplit(5, [
      { providerId: 'PRV-000003', availableStock: 4 },
      { providerId: 'PRV-000001', availableStock: 2 },
    ]);
    expect(ratioTwoToOne.totalAllocated).toBe(5);
    expect(ratioTwoToOne.splits.map((s) => s.allocatedQuantity)).toEqual([3, 2]);

    // Scarce total stock (PRV-000003 has 3, PRV-000001 has 1 -> total 4 < approved 5):
    // Conservation caps at min(5, 4) = 4 => [3, 1]
    const scarceStock = computeMultiProviderSplit(5, [
      { providerId: 'PRV-000003', availableStock: 3 },
      { providerId: 'PRV-000001', availableStock: 1 },
    ]);
    expect(scarceStock.totalAllocated).toBe(4);
    expect(scarceStock.splits.map((s) => s.allocatedQuantity)).toEqual([3, 1]);

    // Exhaustive conservation check across 3-provider stock combinations and varying demands
    const stockTriples: Array<[number, number, number]> = [
      [1, 1, 1],
      [3, 1, 0],
      [3, 2, 1],
      [7, 3, 2],
      [10, 5, 3],
      [19, 13, 7],
    ];
    for (const [s1, s2, s3] of stockTriples) {
      const totalStock = s1 + s2 + s3;
      for (let demand = 0; demand <= totalStock + 3; demand += 1) {
        const res = computeMultiProviderSplit(demand, [
          { providerId: 'PRV-000001', availableStock: s1 },
          { providerId: 'PRV-000002', availableStock: s2 },
          { providerId: 'PRV-000003', availableStock: s3 },
        ]);
        expect(res.totalAllocated).toBe(Math.min(demand, totalStock));
        const sumSplits = res.splits.reduce((acc, s) => acc + s.allocatedQuantity, 0);
        expect(sumSplits).toBe(Math.min(demand, totalStock));
        for (const split of res.splits) {
          expect(split.allocatedQuantity).toBeGreaterThanOrEqual(0);
          expect(split.allocatedQuantity).toBeLessThanOrEqual(split.availableStock);
        }
      }
    }
  });
});

describe('Stage 4 order status transitions and schema validation', () => {
  it('allows only valid order status transitions', () => {
    expect(isValidOrderStatusTransition('created', 'awaiting_collection')).toBe(true);
    expect(isValidOrderStatusTransition('created', 'ready_for_dispatch')).toBe(true);
    expect(isValidOrderStatusTransition('awaiting_collection', 'collecting')).toBe(true);
    expect(isValidOrderStatusTransition('collecting', 'ready_for_dispatch')).toBe(true);
    expect(isValidOrderStatusTransition('collecting', 'cancelled')).toBe(true);

    expect(isValidOrderStatusTransition('created', 'delivered')).toBe(false);
    expect(isValidOrderStatusTransition('awaiting_collection', 'delivered')).toBe(false);
    expect(isValidOrderStatusTransition('cancelled', 'awaiting_collection')).toBe(false);
    expect(isValidOrderStatusTransition('delivered', 'cancelled')).toBe(false);
  });

  it('validates lead provider requirement, cancellation reason, and handover IDs', () => {
    expect(
      confirmAllocationSchema.safeParse({
        action: 'confirm',
        allocationId: '11111111-1111-4111-8111-111111111111',
        leadProviderId: '',
      }).success
    ).toBe(false);

    expect(
      cancelOrderSchema.safeParse({
        action: 'cancel',
        orderId: '11111111-1111-4111-8111-111111111111',
        reason: 'no',
      }).success
    ).toBe(false);

    expect(
      confirmHandoverSchema.safeParse({
        action: 'confirm_handover',
        transferId: '22222222-2222-4222-8222-222222222222',
        notes: 'Handed over sealed cartons',
      }).success
    ).toBe(true);
  });
});
