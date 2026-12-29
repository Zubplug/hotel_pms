export interface ZoneMatchCandidate {
  id: string;
  assignedZoneIds?: string[] | null;
  serviceCountry?: string | null;
  serviceState?: string | null;
}

export interface ZoneTarget {
  zoneId?: string | null;
  country?: string | null;
  state?: string | null;
}

/**
 * Checks whether a specialist is eligible to serve a booking location.
 * - If the therapist has explicit assignedZoneIds, the booking zoneId MUST match one of them.
 * - If no zones are assigned, falls back to matching serviceCountry / serviceState when configured.
 * - Unconstrained therapists match any booking (for backwards compatibility with In-Spa / Hybrid).
 */
export function therapistMatchesServiceZone(
  therapist: ZoneMatchCandidate,
  target: ZoneTarget,
): boolean {
  const assigned = (therapist.assignedZoneIds ?? []).filter(Boolean);
  if (assigned.length > 0) {
    if (!target.zoneId) return false;
    return assigned.includes(target.zoneId);
  }
  if (therapist.serviceCountry && target.country) {
    if (therapist.serviceCountry.trim().toLowerCase() !== target.country.trim().toLowerCase()) {
      return false;
    }
  }
  if (therapist.serviceState && target.state) {
    if (therapist.serviceState.trim().toLowerCase() !== target.state.trim().toLowerCase()) {
      return false;
    }
  }
  return true;
}

/** Filters a pool of therapists down to only those covering the requested zone/region. */
export function filterTherapistsByZone<T extends ZoneMatchCandidate>(
  therapists: T[],
  target: ZoneTarget,
): T[] {
  return therapists.filter((t) => therapistMatchesServiceZone(t, target));
}
