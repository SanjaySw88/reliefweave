import type { OrderStatus } from '../types/stage4';

export interface AllocationDemandInput {
  id: string;
  demand: number;
  priority?: 'standard' | 'urgent';
  submittedAt?: string;
}

export interface ProportionalAllocationEntry {
  id: string;
  demand: number;
  exactShare: number;
  floorQuantity: number;
  remainderNumerator: number;
  allocatedQuantity: number;
}

export interface ProportionalAllocationResult {
  availableStock: number;
  totalDemand: number;
  totalAllocated: number;
  allocations: ProportionalAllocationEntry[];
}

/**
 * Computes proportional allocation across approved demands using the
 * Largest Remainder (Hamilton) method:
 *   Allocation_i = AvailableStock * (Demand_i / TotalDemand)
 *
 * Guarantees:
 * - Never exceeds availableStock.
 * - Never exceeds any individual item's approved demand.
 * - Exact integer remainder arithmetic avoids floating-point drift.
 * - Deterministic tie-breaking: largest remainder -> largest demand -> urgent first -> earliest submittedAt -> id asc.
 */
export function computeLargestRemainderAllocation(
  availableStock: number,
  demands: readonly AllocationDemandInput[]
): ProportionalAllocationResult {
  if (!Number.isInteger(availableStock) || availableStock < 0) {
    throw new Error('Available stock must be a non-negative integer.');
  }

  const seenIds = new Set<string>();
  for (const item of demands) {
    if (!item.id || typeof item.id !== 'string') {
      throw new Error('Each demand entry must include a valid id.');
    }
    if (seenIds.has(item.id)) {
      throw new Error(`Duplicate demand entry id: ${item.id}`);
    }
    seenIds.add(item.id);

    if (!Number.isInteger(item.demand) || item.demand < 0) {
      throw new Error(`Invalid demand for ${item.id}: demand must be a non-negative integer.`);
    }
  }

  const totalDemand = demands.reduce((sum, item) => sum + item.demand, 0);

  if (demands.length === 0 || availableStock === 0 || totalDemand === 0) {
    return {
      availableStock,
      totalDemand,
      totalAllocated: 0,
      allocations: demands.map((item) => ({
        id: item.id,
        demand: item.demand,
        exactShare: 0,
        floorQuantity: 0,
        remainderNumerator: 0,
        allocatedQuantity: 0,
      })),
    };
  }

  const effectiveStock = Math.min(availableStock, totalDemand);

  if (effectiveStock === totalDemand) {
    return {
      availableStock,
      totalDemand,
      totalAllocated: totalDemand,
      allocations: demands.map((item) => ({
        id: item.id,
        demand: item.demand,
        exactShare: item.demand,
        floorQuantity: item.demand,
        remainderNumerator: 0,
        allocatedQuantity: item.demand,
      })),
    };
  }

  const working = demands.map((item, originalIndex) => {
    const numerator = effectiveStock * item.demand;
    const floorQuantity = Math.min(item.demand, Math.floor(numerator / totalDemand));
    const remainderNumerator = numerator % totalDemand;
    const exactShare = numerator / totalDemand;
    const priorityRank = item.priority === 'urgent' ? 0 : 1;

    return {
      id: item.id,
      demand: item.demand,
      exactShare,
      floorQuantity,
      remainderNumerator,
      allocatedQuantity: floorQuantity,
      priorityRank,
      submittedAt: item.submittedAt ?? '',
      originalIndex,
    };
  });

  const floorSum = working.reduce((sum, entry) => sum + entry.floorQuantity, 0);
  let remaining = effectiveStock - floorSum;

  if (remaining > 0) {
    const ranked = [...working]
      .filter((entry) => entry.allocatedQuantity < entry.demand)
      .sort((a, b) => {
        if (b.remainderNumerator !== a.remainderNumerator) {
          return b.remainderNumerator - a.remainderNumerator;
        }
        if (b.demand !== a.demand) {
          return b.demand - a.demand;
        }
        if (a.priorityRank !== b.priorityRank) {
          return a.priorityRank - b.priorityRank;
        }
        if (a.submittedAt !== b.submittedAt) {
          return a.submittedAt.localeCompare(b.submittedAt);
        }
        return a.id.localeCompare(b.id);
      });

    for (const candidate of ranked) {
      if (remaining <= 0) {
        break;
      }
      if (candidate.allocatedQuantity < candidate.demand) {
        candidate.allocatedQuantity += 1;
        remaining -= 1;
      }
    }
  }

  const allocations: ProportionalAllocationEntry[] = working.map((entry) => ({
    id: entry.id,
    demand: entry.demand,
    exactShare: entry.exactShare,
    floorQuantity: entry.floorQuantity,
    remainderNumerator: entry.remainderNumerator,
    allocatedQuantity: entry.allocatedQuantity,
  }));

  const totalAllocated = allocations.reduce((sum, entry) => sum + entry.allocatedQuantity, 0);

  return {
    availableStock,
    totalDemand,
    totalAllocated,
    allocations,
  };
}

export interface ProviderStockInput {
  providerId: string;
  availableStock: number;
}

export interface ProviderSplitEntry {
  providerId: string;
  availableStock: number;
  exactShare: number;
  floorQuantity: number;
  remainderNumerator: number;
  allocatedQuantity: number;
}

export interface ProviderSplitResult {
  approvedDemand: number;
  totalAvailableStock: number;
  targetAllocation: number;
  totalAllocated: number;
  splits: ProviderSplitEntry[];
}

/**
 * Splits a request's required quantity across multiple providers proportionally to
 * each provider's available stock using the Largest Remainder (Hamilton) method:
 *   ProviderQty_p = Target * (Stock_p / TotalAvailableStock)
 *   where Target = min(approvedDemand, TotalAvailableStock).
 *
 * Guarantees:
 * - SUM(allocatedQuantity) === min(approvedDemand, totalAvailableStock).
 * - 0 <= allocatedQuantity <= availableStock for every provider.
 * - Leftover units are assigned by largest remainder -> largest stock -> providerId asc.
 */
export function computeMultiProviderSplit(
  approvedDemand: number,
  providers: readonly ProviderStockInput[]
): ProviderSplitResult {
  if (!Number.isInteger(approvedDemand) || approvedDemand < 0) {
    throw new Error('Approved demand must be a non-negative integer.');
  }

  const seenProviders = new Set<string>();
  for (const prv of providers) {
    if (!prv.providerId || typeof prv.providerId !== 'string') {
      throw new Error('Each provider entry must include a valid providerId.');
    }
    if (seenProviders.has(prv.providerId)) {
      throw new Error(`Duplicate providerId: ${prv.providerId}`);
    }
    seenProviders.add(prv.providerId);

    if (!Number.isInteger(prv.availableStock) || prv.availableStock < 0) {
      throw new Error(
        `Invalid availableStock for ${prv.providerId}: stock must be a non-negative integer.`
      );
    }
  }

  const totalAvailableStock = providers.reduce((sum, prv) => sum + prv.availableStock, 0);
  const targetAllocation = Math.min(approvedDemand, totalAvailableStock);

  if (providers.length === 0 || targetAllocation === 0) {
    return {
      approvedDemand,
      totalAvailableStock,
      targetAllocation,
      totalAllocated: 0,
      splits: providers.map((prv) => ({
        providerId: prv.providerId,
        availableStock: prv.availableStock,
        exactShare: 0,
        floorQuantity: 0,
        remainderNumerator: 0,
        allocatedQuantity: 0,
      })),
    };
  }

  if (targetAllocation === totalAvailableStock) {
    return {
      approvedDemand,
      totalAvailableStock,
      targetAllocation,
      totalAllocated: totalAvailableStock,
      splits: providers.map((prv) => ({
        providerId: prv.providerId,
        availableStock: prv.availableStock,
        exactShare: prv.availableStock,
        floorQuantity: prv.availableStock,
        remainderNumerator: 0,
        allocatedQuantity: prv.availableStock,
      })),
    };
  }

  const working = providers.map((prv) => {
    const numerator = targetAllocation * prv.availableStock;
    const floorQuantity = Math.min(
      prv.availableStock,
      Math.floor(numerator / totalAvailableStock)
    );
    const remainderNumerator = numerator % totalAvailableStock;

    return {
      providerId: prv.providerId,
      availableStock: prv.availableStock,
      exactShare: numerator / totalAvailableStock,
      floorQuantity,
      remainderNumerator,
      allocatedQuantity: floorQuantity,
    };
  });

  const floorSum = working.reduce((sum, entry) => sum + entry.floorQuantity, 0);
  let remaining = targetAllocation - floorSum;

  if (remaining > 0) {
    const ranked = [...working]
      .filter((entry) => entry.allocatedQuantity < entry.availableStock)
      .sort((a, b) => {
        if (b.remainderNumerator !== a.remainderNumerator) {
          return b.remainderNumerator - a.remainderNumerator;
        }
        if (b.availableStock !== a.availableStock) {
          return b.availableStock - a.availableStock;
        }
        return a.providerId.localeCompare(b.providerId);
      });

    for (const candidate of ranked) {
      if (remaining <= 0) {
        break;
      }
      if (candidate.allocatedQuantity < candidate.availableStock) {
        candidate.allocatedQuantity += 1;
        remaining -= 1;
      }
    }
  }

  const totalAllocated = working.reduce((sum, entry) => sum + entry.allocatedQuantity, 0);

  return {
    approvedDemand,
    totalAvailableStock,
    targetAllocation,
    totalAllocated,
    splits: working,
  };
}

const VALID_ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  created: ['awaiting_collection', 'ready_for_dispatch', 'cancelled'],
  awaiting_collection: ['collecting', 'ready_for_dispatch', 'cancelled'],
  collecting: ['ready_for_dispatch', 'cancelled'],
  ready_for_dispatch: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'completed', 'cancelled'],
  delivered: [],
  completed: [],
  cancelled: [],
};

export function isValidOrderStatusTransition(from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) {
    return true;
  }
  return VALID_ORDER_TRANSITIONS[from].includes(to);
}
