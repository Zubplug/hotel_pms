export type GuestRequestSource = 'ROOM_QR' | 'PORTAL' | 'DESK';

export interface GuestRequestMessage {
  id: string;
  sender: 'GUEST' | 'STAFF';
  senderName: string;
  text: string;
  createdAt: string;
}

export interface GuestRequestDetailsMeta {
  source: GuestRequestSource;
  slaMinutes: number;
  categoryLabel?: string;
  quickPreset?: string;
  messages: GuestRequestMessage[];
  lastNote?: string;
}

export interface GuestQrPreset {
  id: string;
  label: string;
  type: 'WAKE_UP_CALL' | 'EXTRA_BED' | 'AIRPORT_TRANSFER' | 'LAUNDRY' | 'ROOM_SERVICE' | 'SPECIAL_REQUEST' | 'OTHER';
  slaMinutes: number;
  placeholder: string;
  defaultText: string;
  needsSchedule?: boolean;
  isLateCheckout?: boolean;
}

export const GUEST_QR_PRESETS: GuestQrPreset[] = [
  {
    id: 'towels',
    label: 'Towels & Toiletries',
    type: 'SPECIAL_REQUEST',
    slaMinutes: 10,
    placeholder: 'e.g., 2 bath towels, soap, toothbrush kit',
    defaultText: 'Extra towels / toiletries please',
  },
  {
    id: 'pillows',
    label: 'Pillows / Blanket',
    type: 'EXTRA_BED',
    slaMinutes: 15,
    placeholder: 'e.g., 2 extra pillows or 1 blanket',
    defaultText: 'Extra pillows / blanket please',
  },
  {
    id: 'taxi',
    label: 'Taxi / Transfer',
    type: 'AIRPORT_TRANSFER',
    slaMinutes: 15,
    placeholder: 'e.g., Airport pickup or taxi to VI at 9:00 AM',
    defaultText: 'Please arrange a taxi / transfer',
    needsSchedule: true,
  },
  {
    id: 'wakeup',
    label: 'Wake-Up Call',
    type: 'WAKE_UP_CALL',
    slaMinutes: 10,
    placeholder: 'e.g., Call my room at 6:30 AM sharp',
    defaultText: 'Wake-up call requested',
    needsSchedule: true,
  },
  {
    id: 'late_checkout',
    label: 'Late Check-Out',
    type: 'SPECIAL_REQUEST',
    slaMinutes: 30,
    placeholder: 'e.g., Requesting late check-out until 2:00 PM',
    defaultText: 'Requesting late check-out',
    needsSchedule: true,
    isLateCheckout: true,
  },
  {
    id: 'laundry',
    label: 'Laundry Pickup',
    type: 'LAUNDRY',
    slaMinutes: 20,
    placeholder: 'e.g., 1 bag ready by the door',
    defaultText: 'Please pick up laundry from my room',
  },
  {
    id: 'maintenance',
    label: 'AC / Wi-Fi / Fix',
    type: 'OTHER',
    slaMinutes: 20,
    placeholder: 'e.g., AC is not cooling, TV remote, Wi-Fi help',
    defaultText: 'Maintenance / room assistance needed',
  },
  {
    id: 'message',
    label: 'Message Desk',
    type: 'SPECIAL_REQUEST',
    slaMinutes: 15,
    placeholder: 'Type your message to Front Desk…',
    defaultText: '',
  },
];

export const DEFAULT_SLA_MINUTES_BY_TYPE: Record<string, number> = {
  WAKE_UP_CALL: 10,
  AIRPORT_TRANSFER: 15,
  EXTRA_BED: 15,
  LAUNDRY: 20,
  ROOM_SERVICE: 25,
  SPECIAL_REQUEST: 15,
  OTHER: 20,
};

export type GuestRequestSlaPolicy = Record<keyof typeof DEFAULT_SLA_MINUTES_BY_TYPE | string, number>;

export function resolveGuestRequestSlaPolicy(settings: Record<string, unknown> | null | undefined): Record<string, number> {
  const raw =
    settings && typeof settings.guestRequestSla === 'object' && settings.guestRequestSla !== null && !Array.isArray(settings.guestRequestSla)
      ? (settings.guestRequestSla as Record<string, unknown>)
      : {};
  const result: Record<string, number> = {};
  for (const [key, fallback] of Object.entries(DEFAULT_SLA_MINUTES_BY_TYPE)) {
    const val = Number(raw[key]);
    result[key] = Number.isFinite(val) && val >= 1 && val <= 240 ? Math.round(val) : fallback;
  }
  return result;
}

export const STAFF_QUICK_REPLIES = [
  'Noted! On the way shortly.',
  'Housekeeping has been notified — about 5–10 mins.',
  'Arranged! Our team will update you right away.',
  'We received your message and are looking into it now.',
  'Done! Let us know if you need anything else.',
];

export function parseGuestRequestDetails(raw: unknown, requestType?: string): GuestRequestDetailsMeta {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const rawSource = String(obj.source || '').toUpperCase();
  const source: GuestRequestSource =
    rawSource === 'ROOM_QR' ? 'ROOM_QR' : rawSource === 'PORTAL' ? 'PORTAL' : 'DESK';

  const rawSla = Number(obj.slaMinutes);
  const slaMinutes =
    Number.isFinite(rawSla) && rawSla > 0
      ? Math.round(rawSla)
      : DEFAULT_SLA_MINUTES_BY_TYPE[String(requestType || '').toUpperCase()] ?? 15;

  const rawMessages = Array.isArray(obj.messages) ? obj.messages : [];
  const messages: GuestRequestMessage[] = rawMessages
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m, idx): GuestRequestMessage => ({
      id: typeof m.id === 'string' && m.id ? m.id : `msg-${idx}`,
      sender: String(m.sender || '').toUpperCase() === 'GUEST' ? 'GUEST' : 'STAFF',
      senderName: typeof m.senderName === 'string' && m.senderName.trim() ? m.senderName.trim() : (String(m.sender || '').toUpperCase() === 'GUEST' ? 'Guest' : 'Front Desk'),
      text: typeof m.text === 'string' ? m.text : '',
      createdAt: typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
    }))
    .filter((m) => m.text.trim().length > 0);

  return {
    source,
    slaMinutes,
    categoryLabel: typeof obj.categoryLabel === 'string' ? obj.categoryLabel : undefined,
    quickPreset: typeof obj.quickPreset === 'string' ? obj.quickPreset : undefined,
    messages,
    lastNote: typeof obj.lastNote === 'string' ? obj.lastNote : undefined,
  };
}

export type SlaState = 'completed' | 'cancelled' | 'on_time' | 'warning' | 'overdue';

export interface SlaSnapshot {
  elapsedMinutes: number;
  slaMinutes: number;
  overdueMinutes: number;
  state: SlaState;
  label: string;
}

export function computeRequestSla(args: {
  status: string;
  requestedAt: string | Date;
  completedAt?: string | Date | null;
  slaMinutes: number;
  nowMs?: number;
}): SlaSnapshot {
  const status = String(args.status || 'PENDING').toUpperCase();
  const startMs = new Date(args.requestedAt).getTime();
  const slaMinutes = Math.max(1, args.slaMinutes || 15);
  const nowMs = args.nowMs ?? Date.now();

  if (status === 'CANCELLED') {
    return {
      elapsedMinutes: 0,
      slaMinutes,
      overdueMinutes: 0,
      state: 'cancelled',
      label: 'Cancelled',
    };
  }

  const endMs = status === 'COMPLETED' && args.completedAt ? new Date(args.completedAt).getTime() : nowMs;
  const elapsedMinutes = Math.max(0, Math.floor((endMs - startMs) / 60000));
  const overdueMinutes = Math.max(0, elapsedMinutes - slaMinutes);

  if (status === 'COMPLETED') {
    return {
      elapsedMinutes,
      slaMinutes,
      overdueMinutes,
      state: 'completed',
      label: overdueMinutes > 0 ? `Done in ${elapsedMinutes}m (+${overdueMinutes}m)` : `Done in ${elapsedMinutes}m`,
    };
  }

  if (elapsedMinutes > slaMinutes) {
    return {
      elapsedMinutes,
      slaMinutes,
      overdueMinutes,
      state: 'overdue',
      label: `OVERDUE +${overdueMinutes}m (${slaMinutes}m SLA)`,
    };
  }

  if (elapsedMinutes >= Math.ceil(slaMinutes * 0.75)) {
    return {
      elapsedMinutes,
      slaMinutes,
      overdueMinutes: 0,
      state: 'warning',
      label: `${elapsedMinutes}m / ${slaMinutes}m SLA`,
    };
  }

  return {
    elapsedMinutes,
    slaMinutes,
    overdueMinutes: 0,
    state: 'on_time',
    label: `${elapsedMinutes}m / ${slaMinutes}m SLA`,
  };
}

export function guestStatusLabel(status: string): string {
  switch (String(status || '').toUpperCase()) {
    case 'PENDING':
      return 'New';
    case 'ACKNOWLEDGED':
      return 'Accepted';
    case 'IN_PROGRESS':
      return 'In Progress';
    case 'COMPLETED':
      return 'Done';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status;
  }
}
