/**
 * RELIEFWEAVE — Stage 6 Pure TypeScript Integer Partition & Ramanujan Module
 *
 * NOTE: This module is intentionally separate from allocation logic.
 * Partitions generate and count candidate kit combinations; they never
 * decide which beneficiaries receive stock.
 */

export interface PartitionGenerationResult {
  n: number;
  totalCount: bigint;
  partitions: number[][];
  isTruncated: boolean;
}

export interface RestrictedPartitionOptions {
  maxCountPerSize?: Readonly<Record<number, number>>;
  maxResults?: number;
}

export interface RestrictedPartitionResult {
  target: number;
  allowedSizes: number[];
  totalCount: bigint;
  partitions: number[][];
  isTruncated: boolean;
}

export interface RamanujanCongruenceRow {
  n: number;
  mod5Input: number;
  mod5Value: bigint;
  mod5Remainder: bigint;
  mod5Holds: boolean;
  mod7Input: number;
  mod7Value: bigint;
  mod7Remainder: bigint;
  mod7Holds: boolean;
  mod11Input: number;
  mod11Value: bigint;
  mod11Remainder: bigint;
  mod11Holds: boolean;
}

export interface KitCombinationInput {
  targetQuantity: number;
  allowedKitSizes: readonly number[];
  availableStock: number;
  availableKitsBySize?: Readonly<Record<number, number>>;
  maxResults?: number;
}

export interface EvaluatedKitCombination {
  parts: number[];
  kitCounts: Record<number, number>;
  totalKits: number;
  totalUnits: number;
  fits: boolean;
  reason: string;
}

export interface KitCombinationResult {
  targetQuantity: number;
  allowedKitSizes: number[];
  availableStock: number;
  totalValidCount: bigint;
  combinations: EvaluatedKitCombination[];
  fittingCount: number;
  nonFittingCount: number;
  isTruncated: boolean;
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
}

function normalizeAllowedSizes(allowedSizes: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const size of allowedSizes) {
    if (!Number.isInteger(size) || size <= 0) {
      throw new Error(`Allowed part size must be a positive integer (received ${String(size)}).`);
    }
    unique.add(size);
  }
  return Array.from(unique).sort((a, b) => b - a);
}

function validateMaxCountMap(
  map: Readonly<Record<number, number>> | undefined,
  label: string
): Record<number, number> {
  const normalized: Record<number, number> = {};
  if (!map) {
    return normalized;
  }
  for (const [rawKey, rawVal] of Object.entries(map)) {
    const key = Number(rawKey);
    if (!Number.isInteger(key) || key <= 0) {
      throw new Error(`${label} keys must be positive integers.`);
    }
    if (!Number.isInteger(rawVal) || rawVal < 0) {
      throw new Error(`${label} for size ${key} must be a non-negative integer.`);
    }
    normalized[key] = rawVal;
  }
  return normalized;
}

/**
 * Builds the exact BigInt dynamic programming table for p(0)..p(maxN)
 * using coin-change style unrestricted integer partition DP.
 */
export function buildPartitionCountTable(maxN: number): bigint[] {
  assertNonNegativeInteger(maxN, 'maxN');
  const dp: bigint[] = new Array<bigint>(maxN + 1).fill(0n);
  dp[0] = 1n;

  for (let part = 1; part <= maxN; part += 1) {
    for (let sum = part; sum <= maxN; sum += 1) {
      dp[sum] += dp[sum - part];
    }
  }

  return dp;
}

/**
 * Exact integer partition function p(n) returning a BigInt.
 * Uses coin-change dynamic programming so large inputs (e.g., p(556) for
 * Ramanujan's mod-11 congruence at n = 50) remain 100% exact.
 */
export function partitionCountBigInt(n: number): bigint {
  assertNonNegativeInteger(n, 'n');
  const table = buildPartitionCountTable(n);
  return table[n];
}

/**
 * Number of unrestricted integer partitions p(n) as a JS safe integer.
 * Throws a RangeError if p(n) exceeds Number.MAX_SAFE_INTEGER.
 */
export function partitionCount(n: number): number {
  const exact = partitionCountBigInt(n);
  if (exact > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(
      `p(${n}) = ${exact.toString()} exceeds Number.MAX_SAFE_INTEGER. Use partitionCountBigInt(${n}) instead.`
    );
  }
  return Number(exact);
}

/** Mathematical shorthand alias for partitionCount(n). */
export const p = partitionCount;

/**
 * Generates integer partitions of n as canonical sorted (non-increasing) arrays,
 * without duplicates. Optional maxResults caps the returned list for large n.
 */
export function generatePartitions(n: number, maxResults?: number): number[][] {
  assertNonNegativeInteger(n, 'n');
  if (maxResults !== undefined) {
    assertNonNegativeInteger(maxResults, 'maxResults');
    if (maxResults === 0) {
      return [];
    }
  }

  if (n === 0) {
    return [[]];
  }

  const results: number[][] = [];
  const current: number[] = [];

  function backtrack(remaining: number, maxPart: number): void {
    if (maxResults !== undefined && results.length >= maxResults) {
      return;
    }
    if (remaining === 0) {
      results.push([...current]);
      return;
    }
    const start = Math.min(remaining, maxPart);
    for (let part = start; part >= 1; part -= 1) {
      current.push(part);
      backtrack(remaining - part, part);
      current.pop();
      if (maxResults !== undefined && results.length >= maxResults) {
        return;
      }
    }
  }

  backtrack(n, n);
  return results;
}

/**
 * Computes both exact p(n) and a capped list of canonical partitions for UI exploration.
 */
export function explorePartitions(n: number, maxResults = 100): PartitionGenerationResult {
  assertNonNegativeInteger(n, 'n');
  assertNonNegativeInteger(maxResults, 'maxResults');

  const totalCount = partitionCountBigInt(n);
  const partitions = generatePartitions(n, maxResults);
  const isTruncated = BigInt(partitions.length) < totalCount;

  return {
    n,
    totalCount,
    partitions,
    isTruncated,
  };
}

/**
 * Counts restricted partitions of target using only allowedSizes and optional
 * per-size max counts, via exact BigInt bounded coin-change DP.
 */
export function countRestrictedPartitions(
  target: number,
  allowedSizes: readonly number[],
  maxCountPerSize?: Readonly<Record<number, number>>
): bigint {
  assertNonNegativeInteger(target, 'target');
  const sizes = normalizeAllowedSizes(allowedSizes);
  const limits = validateMaxCountMap(maxCountPerSize, 'maxCountPerSize');

  const dp: bigint[] = new Array<bigint>(target + 1).fill(0n);
  dp[0] = 1n;

  for (const size of sizes) {
    const limit = limits[size];
    if (limit === undefined) {
      // Unbounded coin-change transition
      for (let sum = size; sum <= target; sum += 1) {
        dp[sum] += dp[sum - size];
      }
    } else if (limit > 0) {
      // Bounded transition: iterate sums downward so each part is applied once
      for (let sum = target; sum >= size; sum -= 1) {
        let ways = 0n;
        const maxTake = Math.min(limit, Math.floor(sum / size));
        for (let count = 1; count <= maxTake; count += 1) {
          ways += dp[sum - count * size];
        }
        dp[sum] += ways;
      }
    }
  }

  return dp[target];
}

/**
 * Generates unique sorted (non-increasing) restricted partitions of target using
 * only allowedSizes and optional maxCountPerSize caps.
 */
export function generateRestrictedPartitions(
  target: number,
  allowedSizes: readonly number[],
  options: RestrictedPartitionOptions = {}
): RestrictedPartitionResult {
  assertNonNegativeInteger(target, 'target');
  const sizes = normalizeAllowedSizes(allowedSizes);
  const limits = validateMaxCountMap(options.maxCountPerSize, 'maxCountPerSize');
  if (options.maxResults !== undefined) {
    assertNonNegativeInteger(options.maxResults, 'maxResults');
  }

  const totalCount = countRestrictedPartitions(target, sizes, limits);
  const maxResults = options.maxResults;

  if (maxResults === 0) {
    return {
      target,
      allowedSizes: sizes,
      totalCount,
      partitions: [],
      isTruncated: totalCount > 0n,
    };
  }

  if (target === 0) {
    return {
      target,
      allowedSizes: sizes,
      totalCount: 1n,
      partitions: [[]],
      isTruncated: false,
    };
  }

  const partitions: number[][] = [];
  const current: number[] = [];

  function backtrack(index: number, remaining: number): void {
    if (maxResults !== undefined && partitions.length >= maxResults) {
      return;
    }
    if (remaining === 0) {
      partitions.push([...current]);
      return;
    }
    if (index >= sizes.length) {
      return;
    }

    const size = sizes[index];
    const cap = limits[size];
    const maxTake =
      cap === undefined
        ? Math.floor(remaining / size)
        : Math.min(cap, Math.floor(remaining / size));

    // Try higher counts of the larger size first for clean lexicographic descending order
    for (let count = maxTake; count >= 0; count -= 1) {
      for (let c = 0; c < count; c += 1) {
        current.push(size);
      }
      backtrack(index + 1, remaining - count * size);
      for (let c = 0; c < count; c += 1) {
        current.pop();
      }
      if (maxResults !== undefined && partitions.length >= maxResults) {
        return;
      }
    }
  }

  backtrack(0, target);

  return {
    target,
    allowedSizes: sizes,
    totalCount,
    partitions,
    isTruncated: BigInt(partitions.length) < totalCount,
  };
}

/**
 * Evaluates Ramanujan's three partition congruences for n = 0..maxN:
 *   p(5n + 4)  ≡ 0 (mod 5)
 *   p(7n + 5)  ≡ 0 (mod 7)
 *   p(11n + 6) ≡ 0 (mod 11)
 */
export function evaluateRamanujanCongruences(maxN: number): RamanujanCongruenceRow[] {
  assertNonNegativeInteger(maxN, 'maxN');
  const maxInput = 11 * maxN + 6;
  const table = buildPartitionCountTable(maxInput);

  const rows: RamanujanCongruenceRow[] = [];
  for (let n = 0; n <= maxN; n += 1) {
    const mod5Input = 5 * n + 4;
    const mod5Value = table[mod5Input];
    const mod5Remainder = mod5Value % 5n;

    const mod7Input = 7 * n + 5;
    const mod7Value = table[mod7Input];
    const mod7Remainder = mod7Value % 7n;

    const mod11Input = 11 * n + 6;
    const mod11Value = table[mod11Input];
    const mod11Remainder = mod11Value % 11n;

    rows.push({
      n,
      mod5Input,
      mod5Value,
      mod5Remainder,
      mod5Holds: mod5Remainder === 0n,
      mod7Input,
      mod7Value,
      mod7Remainder,
      mod7Holds: mod7Remainder === 0n,
      mod11Input,
      mod11Value,
      mod11Remainder,
      mod11Holds: mod11Remainder === 0n,
    });
  }

  return rows;
}

/**
 * Generates candidate kit combinations summing to targetQuantity from allowedKitSizes,
 * then checks each combination against total availableStock and optional per-size kit stock,
 * explaining in plain language why each combination fits or does not fit.
 */
export function evaluateKitCombinations(input: KitCombinationInput): KitCombinationResult {
  assertNonNegativeInteger(input.targetQuantity, 'targetQuantity');
  assertNonNegativeInteger(input.availableStock, 'availableStock');

  const allowedSizes = normalizeAllowedSizes(input.allowedKitSizes);
  if (allowedSizes.length === 0) {
    throw new Error('Provide at least one positive kit size.');
  }
  const perSizeStock = validateMaxCountMap(input.availableKitsBySize, 'availableKitsBySize');

  const generated = generateRestrictedPartitions(input.targetQuantity, allowedSizes, {
    maxResults: input.maxResults ?? 200,
  });

  const combinations: EvaluatedKitCombination[] = generated.partitions.map((parts) => {
    const kitCounts: Record<number, number> = {};
    for (const part of parts) {
      kitCounts[part] = (kitCounts[part] ?? 0) + 1;
    }

    const totalUnits = parts.reduce((sum, part) => sum + part, 0);
    const totalKits = parts.length;
    const issues: string[] = [];

    if (totalUnits > input.availableStock) {
      const shortfall = totalUnits - input.availableStock;
      issues.push(
        `Requires ${totalUnits} ${totalUnits === 1 ? 'unit' : 'units'}, exceeding available stock of ${input.availableStock} by ${shortfall} ${shortfall === 1 ? 'unit' : 'units'}.`
      );
    }

    for (const size of allowedSizes) {
      const needed = kitCounts[size] ?? 0;
      const availableForSize = perSizeStock[size];
      if (availableForSize !== undefined && needed > availableForSize) {
        issues.push(
          `Needs ${needed} ${needed === 1 ? 'kit' : 'kits'} of size ${size}, but only ${availableForSize} ${availableForSize === 1 ? 'is' : 'are'} available.`
        );
      }
    }

    const fits = issues.length === 0;
    const remainingUnits = input.availableStock - totalUnits;
    const reason = fits
      ? `Fits within available stock (${totalUnits} of ${input.availableStock} ${input.availableStock === 1 ? 'unit' : 'units'} used; ${remainingUnits} remaining).`
      : issues.join(' ');

    return {
      parts,
      kitCounts,
      totalKits,
      totalUnits,
      fits,
      reason,
    };
  });

  const fittingCount = combinations.filter((c) => c.fits).length;

  return {
    targetQuantity: input.targetQuantity,
    allowedKitSizes: allowedSizes,
    availableStock: input.availableStock,
    totalValidCount: generated.totalCount,
    combinations,
    fittingCount,
    nonFittingCount: combinations.length - fittingCount,
    isTruncated: generated.isTruncated,
  };
}

/**
 * Formats a sorted partition array as an addition expression, e.g. [3, 2, 1] -> "3 + 2 + 1".
 */
export function formatPartitionExpression(parts: readonly number[]): string {
  if (parts.length === 0) {
    return '∅ (0)';
  }
  return parts.join(' + ');
}

/**
 * Formats kit counts as readable packing labels, e.g. { 3: 1, 2: 1, 1: 1 } -> "1 × 3-unit, 1 × 2-unit, 1 × 1-unit".
 */
export function formatKitBreakdown(kitCounts: Readonly<Record<number, number>>): string {
  const entries = Object.entries(kitCounts)
    .map(([size, count]) => [Number(size), count] as const)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[0] - a[0]);

  if (entries.length === 0) {
    return '0 kits';
  }

  return entries
    .map(([size, count]) => `${count} × ${size}-unit ${count === 1 ? 'kit' : 'kits'}`)
    .join(', ');
}
