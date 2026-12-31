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

const MFD_TAG_REGEX = /\[MFD:(\d{4}-\d{2}-\d{2})\]/i;

export function encodeBatchNotesWithMfd(notes: string | null | undefined, mfdIso: string | null | undefined): string | null {
  const cleanNotes = (notes || '').replace(MFD_TAG_REGEX, '').trim();
  const cleanMfd = (mfdIso || '').trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanMfd)) {
    return cleanNotes ? `[MFD:${cleanMfd}] ${cleanNotes}` : `[MFD:${cleanMfd}]`;
  }
  return cleanNotes || null;
}

export function extractBatchMfd(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const match = notes.match(MFD_TAG_REGEX);
  return match ? match[1] : null;
}

export type ExpiryHealthLevel = 'EXPIRED' | 'CRITICAL' | 'WATCH' | 'GOOD' | 'NONE';

export function getExpiryHealth(
  expiryIso: string | null | undefined,
  isExpired?: boolean,
  now: Date = new Date(),
): { level: ExpiryHealthLevel; label: string; daysLeft: number | null; badgeClass: string } {
  if (isExpired) {
    return {
      level: 'EXPIRED',
      label: 'Expired',
      daysLeft: 0,
      badgeClass: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
    };
  }
  if (!expiryIso) {
    return {
      level: 'NONE',
      label: 'No Expiry',
      daysLeft: null,
      badgeClass: 'border-white/[0.11] bg-white/[0.06] text-slate-300',
    };
  }
  const diffDays = Math.ceil((new Date(expiryIso).getTime() - now.getTime()) / (24 * 60 * 60_000));
  if (Number.isNaN(diffDays)) {
    return {
      level: 'NONE',
      label: 'No Expiry',
      daysLeft: null,
      badgeClass: 'border-white/[0.11] bg-white/[0.06] text-slate-300',
    };
  }
  if (diffDays <= 0) {
    return {
      level: 'EXPIRED',
      label: 'Expired',
      daysLeft: diffDays,
      badgeClass: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
    };
  }
  if (diffDays <= 30) {
    return {
      level: 'CRITICAL',
      label: `Critical (${diffDays}d)`,
      daysLeft: diffDays,
      badgeClass: 'border-orange-500/45 bg-orange-500/15 text-orange-300',
    };
  }
  if (diffDays <= 90) {
    return {
      level: 'WATCH',
      label: `Expiring (${diffDays}d)`,
      daysLeft: diffDays,
      badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    };
  }
  return {
    level: 'GOOD',
    label: expiryIso.slice(0, 10),
    daysLeft: diffDays,
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  };
}
