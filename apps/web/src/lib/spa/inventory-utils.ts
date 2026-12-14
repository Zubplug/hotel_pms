import { getUnitConversionToBase } from '../inventory/units';

export type FefoBatchCandidate = {
  id: string;
  batchNumber: string;
  expiryDate: Date | string | null;
  receivedAt: Date | string;
  quantityRemaining: number;
  unitCost: number;
  isExpired?: boolean;
};

export type FefoAllocation = {
  batchId: string;
  batchNumber: string;
  allocatedQty: number;
  unitCost: number;
};

/**
 * Resolves unit conversions from Spa BOM unit to the underlying StockItem baseUnit.
 * Supports StockItemUnit explicit overrides plus standard metric liquid/mass ratios.
 */
export function resolveSpaUnitConversion(
  unit: string,
  baseUnit: string,
  stockUnits: Array<{ unit: string; unitsInBase: unknown }> = [],
): number {
  const direct = getUnitConversionToBase(unit, baseUnit, stockUnits);
  if (direct > 0) return direct;
  if (unit === 'ML' && baseUnit === 'LITRE') return 0.001;
  if (unit === 'LITRE' && baseUnit === 'ML') return 1000;
  if (unit === 'GRAM' && baseUnit === 'KG') return 0.001;
  if (unit === 'KG' && baseUnit === 'GRAM') return 1000;
  return 1;
}

/**
 * Pure FEFO (First-Expired, First-Out) allocator: prioritizes non-expired batches
 * with earliest expiryDate first, then earliest receivedAt.
 */
export function allocateFefoBatches(
  batches: FefoBatchCandidate[],
  requiredQty: number,
  now: Date = new Date(),
): { allocations: FefoAllocation[]; remainingUnallocated: number } {
  if (requiredQty <= 0) return { allocations: [], remainingUnallocated: 0 };
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).getTime();

  const sorted = [...batches]
    .filter((b) => Number(b.quantityRemaining) > 0 && !b.isExpired)
    .filter((b) => {
      if (!b.expiryDate) return true;
      const exp = b.expiryDate instanceof Date ? b.expiryDate.getTime() : new Date(b.expiryDate).getTime();
      return Number.isNaN(exp) || exp >= todayStart;
    })
    .sort((a, b) => {
      const expA = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
      const expB = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
      if (expA !== expB) return expA - expB;
      return new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime();
    });

  let remaining = requiredQty;
  const allocations: FefoAllocation[] = [];
  for (const batch of sorted) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Number(batch.quantityRemaining));
    if (take <= 0) continue;
    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      allocatedQty: Number(take.toFixed(4)),
      unitCost: Number(batch.unitCost ?? 0),
    });
    remaining = Number((remaining - take).toFixed(4));
  }

  return { allocations, remainingUnallocated: Math.max(0, remaining) };
}
