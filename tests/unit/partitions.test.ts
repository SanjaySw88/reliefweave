import { describe, expect, it } from 'vitest';
import {
  buildPartitionCountTable,
  countRestrictedPartitions,
  evaluateKitCombinations,
  evaluateRamanujanCongruences,
  explorePartitions,
  formatKitBreakdown,
  formatPartitionExpression,
  generatePartitions,
  generateRestrictedPartitions,
  p,
  partitionCount,
  partitionCountBigInt,
} from '../../src/utils/partitions';

describe('Stage 6 — Partition Function p(n)', () => {
  it('computes exact known values for p(0), p(1), p(5), p(6), and p(10)', () => {
    expect(p(0)).toBe(1);
    expect(p(1)).toBe(1);
    expect(p(5)).toBe(7);
    expect(p(6)).toBe(11);
    expect(p(10)).toBe(42);

    expect(partitionCount(0)).toBe(1);
    expect(partitionCount(10)).toBe(42);
    expect(partitionCountBigInt(0)).toBe(1n);
    expect(partitionCountBigInt(1)).toBe(1n);
    expect(partitionCountBigInt(5)).toBe(7n);
    expect(partitionCountBigInt(6)).toBe(11n);
    expect(partitionCountBigInt(10)).toBe(42n);
  });

  it('builds a consistent DP table and throws RangeError in partitionCount when exceeding MAX_SAFE_INTEGER', () => {
    const table = buildPartitionCountTable(15);
    expect(table[0]).toBe(1n);
    expect(table[15]).toBe(176n);
    expect(partitionCount(15)).toBe(176);

    // p(556) is around 2.2e23, far beyond Number.MAX_SAFE_INTEGER
    const p556 = partitionCountBigInt(556);
    expect(p556 > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(() => partitionCount(556)).toThrow(RangeError);
  });

  it('rejects negative or non-integer inputs', () => {
    expect(() => p(-1)).toThrow(/non-negative integer/i);
    expect(() => p(2.5)).toThrow(/non-negative integer/i);
    expect(() => generatePartitions(-3)).toThrow(/non-negative integer/i);
    expect(() => evaluateRamanujanCongruences(-1)).toThrow(/non-negative integer/i);
  });
});

describe('Stage 6 — Unrestricted Partition Generation', () => {
  it('generates unique sorted non-increasing partitions whose count matches p(n) for every n from 0 to 15', () => {
    for (let n = 0; n <= 15; n += 1) {
      const generated = generatePartitions(n);
      expect(generated.length).toBe(p(n));

      const seen = new Set<string>();
      for (const parts of generated) {
        // Sum must equal n
        const sum = parts.reduce((acc, value) => acc + value, 0);
        expect(sum).toBe(n);

        // Must be canonical non-increasing order with positive parts
        for (let i = 0; i < parts.length; i += 1) {
          expect(parts[i]).toBeGreaterThan(0);
          if (i > 0) {
            expect(parts[i - 1]).toBeGreaterThanOrEqual(parts[i]);
          }
        }

        // No duplicate partitions
        const key = parts.join(',');
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });

  it('respects maxResults cap while reporting exact p(n) and isTruncated in explorePartitions', () => {
    const capped = explorePartitions(15, 25);
    expect(capped.n).toBe(15);
    expect(capped.totalCount).toBe(176n);
    expect(capped.partitions.length).toBe(25);
    expect(capped.isTruncated).toBe(true);

    const uncapped = explorePartitions(6, 50);
    expect(uncapped.totalCount).toBe(11n);
    expect(uncapped.partitions.length).toBe(11);
    expect(uncapped.isTruncated).toBe(false);

    expect(generatePartitions(10, 0)).toEqual([]);
  });
});

describe('Stage 6 — Restricted Partitions & Kit Combinations', () => {
  it('produces the exact 7 unique combinations for target 6 with allowed sizes [1, 2, 3]', () => {
    const result = generateRestrictedPartitions(6, [1, 2, 3]);
    expect(result.totalCount).toBe(7n);
    expect(result.isTruncated).toBe(false);
    expect(result.allowedSizes).toEqual([3, 2, 1]);
    expect(result.partitions).toEqual([
      [3, 3],
      [3, 2, 1],
      [3, 1, 1, 1],
      [2, 2, 2],
      [2, 2, 1, 1],
      [2, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1],
    ]);
    expect(countRestrictedPartitions(6, [1, 2, 3])).toBe(7n);
  });

  it('enforces maxCountPerSize caps consistently between DP count and enumeration', () => {
    const maxCountPerSize = { 3: 1, 2: 2 };
    const result = generateRestrictedPartitions(6, [1, 2, 3], { maxCountPerSize });

    // Excludes [3, 3] (needs two 3-kits) and [2, 2, 2] (needs three 2-kits)
    expect(result.totalCount).toBe(5n);
    expect(result.partitions).toEqual([
      [3, 2, 1],
      [3, 1, 1, 1],
      [2, 2, 1, 1],
      [2, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1],
    ]);
    expect(countRestrictedPartitions(6, [1, 2, 3], maxCountPerSize)).toBe(5n);
  });

  it('evaluates kit combinations against total stock and per-size kit stock with plain reasons', () => {
    const fitsAll = evaluateKitCombinations({
      targetQuantity: 6,
      allowedKitSizes: [1, 2, 3],
      availableStock: 10,
    });
    expect(fitsAll.totalValidCount).toBe(7n);
    expect(fitsAll.combinations.length).toBe(7);
    expect(fitsAll.fittingCount).toBe(7);
    expect(fitsAll.nonFittingCount).toBe(0);
    expect(fitsAll.combinations[0].fits).toBe(true);
    expect(fitsAll.combinations[0].reason).toContain('Fits within available stock');
    expect(fitsAll.combinations[0].reason).toContain('4 remaining');

    const insufficientTotal = evaluateKitCombinations({
      targetQuantity: 6,
      allowedKitSizes: [1, 2, 3],
      availableStock: 4,
    });
    expect(insufficientTotal.totalValidCount).toBe(7n);
    expect(insufficientTotal.fittingCount).toBe(0);
    expect(insufficientTotal.nonFittingCount).toBe(7);
    for (const combo of insufficientTotal.combinations) {
      expect(combo.fits).toBe(false);
      expect(combo.reason).toContain('exceeding available stock of 4 by 2 units');
    }

    const mixedPerSize = evaluateKitCombinations({
      targetQuantity: 6,
      allowedKitSizes: [1, 2, 3],
      availableStock: 10,
      availableKitsBySize: { 3: 1, 2: 2 },
    });
    expect(mixedPerSize.fittingCount).toBe(5);
    expect(mixedPerSize.nonFittingCount).toBe(2);

    const threeThree = mixedPerSize.combinations.find((c) => c.parts.join(',') === '3,3');
    expect(threeThree?.fits).toBe(false);
    expect(threeThree?.reason).toContain('Needs 2 kits of size 3, but only 1 is available.');

    const twoTwoTwo = mixedPerSize.combinations.find((c) => c.parts.join(',') === '2,2,2');
    expect(twoTwoTwo?.fits).toBe(false);
    expect(twoTwoTwo?.reason).toContain('Needs 3 kits of size 2, but only 2 are available.');
  });

  it('rejects empty or invalid kit sizes and formats partition expressions cleanly', () => {
    expect(() =>
      evaluateKitCombinations({
        targetQuantity: 6,
        allowedKitSizes: [],
        availableStock: 10,
      })
    ).toThrow(/at least one positive kit size/i);

    expect(() => generateRestrictedPartitions(6, [0, 2])).toThrow(/positive integer/i);
    expect(formatPartitionExpression([3, 2, 1])).toBe('3 + 2 + 1');
    expect(formatPartitionExpression([])).toBe('∅ (0)');
    expect(formatKitBreakdown({ 3: 1, 2: 2 })).toBe('1 × 3-unit kit, 2 × 2-unit kits');
  });
});

describe('Stage 6 — Ramanujan Congruences', () => {
  it('verifies p(5n+4) ≡ 0 (mod 5), p(7n+5) ≡ 0 (mod 7), and p(11n+6) ≡ 0 (mod 11) for all n = 0..50', () => {
    const rows = evaluateRamanujanCongruences(50);
    expect(rows.length).toBe(51);

    // Spot-check n = 0 and n = 1
    expect(rows[0].mod5Input).toBe(4);
    expect(rows[0].mod5Value).toBe(5n);
    expect(rows[0].mod7Input).toBe(5);
    expect(rows[0].mod7Value).toBe(7n);
    expect(rows[0].mod11Input).toBe(6);
    expect(rows[0].mod11Value).toBe(11n);
    expect(rows[1].mod5Input).toBe(9);
    expect(rows[1].mod5Value).toBe(30n);

    // Every congruence must hold for all n = 0..50 (including p(556) mod 11 = 0)
    for (const row of rows) {
      expect(row.mod5Remainder).toBe(0n);
      expect(row.mod5Holds).toBe(true);
      expect(row.mod7Remainder).toBe(0n);
      expect(row.mod7Holds).toBe(true);
      expect(row.mod11Remainder).toBe(0n);
      expect(row.mod11Holds).toBe(true);
    }
  });
});
