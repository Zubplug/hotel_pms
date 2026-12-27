export type GuestAlertLevel = 'NONE' | 'INFO' | 'CAUTION' | 'DO_NOT_RENT';

export type ReservationPriorityTypeValue =
  | 'VIP'
  | 'LOYALTY'
  | 'ACCESSIBILITY'
  | 'BACK_TO_BACK'
  | 'MANAGEMENT'
  | 'SPECIAL_REQUEST';

export interface GuestAlertInfo {
  level: GuestAlertLevel;
  reason: string;
  updatedAt: string | null;
  updatedByName: string | null;
  isDoNotRent: boolean;
  hasAlert: boolean;
}

export interface PriorityMeta {
  type: ReservationPriorityTypeValue;
  label: string;
  shortLabel: string;
  rank: number;
  className: string;
}

export const PRIORITY_META: Record<ReservationPriorityTypeValue, PriorityMeta> = {
  MANAGEMENT: {
    type: 'MANAGEMENT',
    label: 'Management Priority',
    shortLabel: 'MGMT',
    rank: 100,
    className: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
  },
  VIP: {
    type: 'VIP',
    label: 'VIP Guest',
    shortLabel: 'VIP',
    rank: 90,
    className: 'border-[#E5C17B]/45 bg-[#E5C17B]/15 text-[#F3DDA8]',
  },
  ACCESSIBILITY: {
    type: 'ACCESSIBILITY',
    label: 'Accessibility Needed',
    shortLabel: 'ACCESS',
    rank: 80,
    className: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  },
  BACK_TO_BACK: {
    type: 'BACK_TO_BACK',
    label: 'Back-to-Back Turn',
    shortLabel: 'B2B',
    rank: 70,
    className: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  },
  LOYALTY: {
    type: 'LOYALTY',
    label: 'Loyalty Member',
    shortLabel: 'LOYAL',
    rank: 60,
    className: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  },
  SPECIAL_REQUEST: {
    type: 'SPECIAL_REQUEST',
    label: 'Special Request',
    shortLabel: 'REQ',
    rank: 50,
    className: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
  },
};

export const ALL_PRIORITY_TYPES: ReservationPriorityTypeValue[] = [
  'VIP',
  'MANAGEMENT',
  'ACCESSIBILITY',
  'BACK_TO_BACK',
  'LOYALTY',
  'SPECIAL_REQUEST',
];

export function parseGuestAlert(preferences: unknown): GuestAlertInfo {
  const obj =
    preferences && typeof preferences === 'object' && !Array.isArray(preferences)
      ? (preferences as Record<string, any>)
      : null;
  const alert =
    obj?.guestAlert && typeof obj.guestAlert === 'object' && !Array.isArray(obj.guestAlert)
      ? (obj.guestAlert as Record<string, any>)
      : null;

  const rawLevel = String(alert?.level || 'NONE').toUpperCase();
  const level: GuestAlertLevel =
    rawLevel === 'DO_NOT_RENT' || rawLevel === 'CAUTION' || rawLevel === 'INFO'
      ? rawLevel
      : 'NONE';

  return {
    level,
    reason: typeof alert?.reason === 'string' ? alert.reason.trim() : '',
    updatedAt: typeof alert?.updatedAt === 'string' ? alert.updatedAt : null,
    updatedByName: typeof alert?.updatedByName === 'string' ? alert.updatedByName : null,
    isDoNotRent: level === 'DO_NOT_RENT',
    hasAlert: level !== 'NONE',
  };
}

export function getPriorityScore(item: {
  isVip?: boolean;
  guestAlert?: { level?: string } | null;
  priorities?: Array<{ type?: string; level?: number }> | null;
}): number {
  let score = 0;
  if (item.guestAlert?.level === 'DO_NOT_RENT') score += 500;
  else if (item.guestAlert?.level === 'CAUTION') score += 300;
  else if (item.guestAlert?.level === 'INFO') score += 50;

  if (item.isVip) score += PRIORITY_META.VIP.rank;

  for (const p of item.priorities || []) {
    const meta = PRIORITY_META[p.type as ReservationPriorityTypeValue];
    if (meta) {
      score += meta.rank + Math.max(0, Number(p.level || 1) - 1) * 5;
    }
  }
  return score;
}
