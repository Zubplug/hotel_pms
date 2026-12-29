import { therapistMatchesServiceZone, type ZoneMatchCandidate, type ZoneTarget } from './mobile-zone-matching';

export type AutoAssignStrategy = 'LEAST_BUSY' | 'HIGHEST_RATED';

export interface AutoAssignTherapistCandidate extends ZoneMatchCandidate {
  displayName: string;
  isActive: boolean;
  qualifiedServiceIds: string[];
  dailyBookingCount: number;
  ratingAvg: number;
  isFreeForWindow: boolean;
}

export interface AutoAssignSelectionResult {
  therapistIds: string[];
  strategy: AutoAssignStrategy;
  eligibleCount: number;
  reason:
    | 'ASSIGNED'
    | 'PARTIAL'
    | 'NO_ZONE_MATCH'
    | 'NO_QUALIFIED_SPECIALIST'
    | 'NO_AVAILABLE_SPECIALIST';
}

/**
 * Selects the best eligible mobile specialist(s) for an appointment using:
 * 1. Active status on the property
 * 2. Strict zone matching (assignedZoneIds / country / state)
 * 3. Service qualification (empty list = qualified for all)
 * 4. Availability within the requested appointment + travel buffer window
 * 5. Fairness ranking (LEAST_BUSY or HIGHEST_RATED)
 */
export function selectBestMobileTherapists(params: {
  candidates: AutoAssignTherapistCandidate[];
  serviceId: string;
  zoneTarget: ZoneTarget;
  requiredCount?: number;
  strategy?: AutoAssignStrategy;
  excludeIds?: string[];
}): AutoAssignSelectionResult {
  const needed = Math.max(1, params.requiredCount ?? 1);
  const strategy: AutoAssignStrategy = params.strategy ?? 'LEAST_BUSY';
  const excluded = new Set(params.excludeIds ?? []);

  const active = params.candidates.filter((c) => c.isActive && !excluded.has(c.id));
  const inZone = active.filter((c) => therapistMatchesServiceZone(c, params.zoneTarget));
  if (inZone.length === 0) {
    return {
      therapistIds: [],
      strategy,
      eligibleCount: 0,
      reason: 'NO_ZONE_MATCH',
    };
  }

  const qualified = inZone.filter(
    (c) => c.qualifiedServiceIds.length === 0 || c.qualifiedServiceIds.includes(params.serviceId),
  );
  if (qualified.length === 0) {
    return {
      therapistIds: [],
      strategy,
      eligibleCount: 0,
      reason: 'NO_QUALIFIED_SPECIALIST',
    };
  }

  const available = qualified.filter((c) => c.isFreeForWindow);
  if (available.length === 0) {
    return {
      therapistIds: [],
      strategy,
      eligibleCount: 0,
      reason: 'NO_AVAILABLE_SPECIALIST',
    };
  }

  const ranked = [...available].sort((a, b) => {
    const loadDiff = a.dailyBookingCount - b.dailyBookingCount;
    const ratingDiff = b.ratingAvg - a.ratingAvg;
    if (strategy === 'HIGHEST_RATED') {
      return ratingDiff !== 0 ? ratingDiff : loadDiff;
    }
    return loadDiff !== 0 ? loadDiff : ratingDiff;
  });

  const picked = ranked.slice(0, needed).map((c) => c.id);
  return {
    therapistIds: picked,
    strategy,
    eligibleCount: available.length,
    reason: picked.length >= needed ? 'ASSIGNED' : 'PARTIAL',
  };
}
