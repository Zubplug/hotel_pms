export type DesktopWorkspaceId =
  | 'front-desk'
  | 'pms-pos'
  | 'spa-pos'
  | 'pool-pos'
  | 'spa-reception'
  | 'laundry';

export type PaymentOfflineClassification =
  | 'LOCAL_FINAL'
  | 'PENDING_TERMINAL_CONFIRMATION'
  | 'PENDING_BANK_VERIFICATION'
  | 'PENDING_ONLINE_CONFIRMATION'
  | 'ROOM_FOLIO_POSTING';

export interface DesktopWorkspaceDefinition {
  id: DesktopWorkspaceId;
  name: string;
  shortName: string;
  subtitle: string;
  description: string;
  /** Route for the workspace's dedicated offline PIN login screen. */
  loginRoute: string;
  /** Route opened after successful PIN login. */
  entryRoute: string;
  /** Provisioned terminal desktopMode values associated with this workspace. */
  terminalModes: readonly string[];
  /** Roles allowed to sign into this workspace offline. Empty = any active staff. */
  allowedRoles: readonly string[];
  /** Optional module gate codes (checked only when terminal exposes enabledModules). */
  requiredModules: readonly string[];
  /** Outbox aggregateType prefixes owned by this workspace for isolated sync telemetry. */
  syncAggregatePrefixes: readonly string[];
  /** Event type prefixes owned by this workspace (secondary match for shared aggregates). */
  syncEventPrefixes: readonly string[];
  /** Visual identity tokens (kept consistent with LodgeCore design system). */
  theme: {
    accentHex: string;
    badgeClass: string;
    borderClass: string;
    buttonClass: string;
    glowClass: string;
    iconBgClass: string;
    keyHoverClass: string;
    dotActiveClass: string;
    surfaceGradient: string;
  };
  primary: boolean;
}

export const DESKTOP_WORKSPACES: readonly DesktopWorkspaceDefinition[] = [
  {
    id: 'front-desk',
    name: 'LodgeCore Front Desk',
    shortName: 'Front Desk',
    subtitle: 'Front Desk Operations',
    description: 'Arrivals, departures, room assignments, guest folios, keycards, and offline shift reconciliation.',
    loginRoute: '/desktop/workspaces/front-desk',
    entryRoute: '/frontdesk',
    terminalModes: ['FRONT_DESK'],
    allowedRoles: [
      'RECEPTIONIST',
      'FRONT_DESK',
      'FRONT_DESK_MANAGER',
      'NIGHT_AUDITOR',
      'MANAGER',
      'GENERAL_MANAGER',
      'ADMIN',
      'SUPER_ADMIN',
      'DIRECTOR',
      'CEO',
    ],
    requiredModules: [],
    syncAggregatePrefixes: ['RESERVATION', 'FOLIO', 'FRONTDESK_SESSION', 'CITY_LEDGER', 'KEYCARD', 'GUEST', 'ROOM', 'HOUSEKEEPING', 'MAINTENANCE'],
    syncEventPrefixes: ['CHECK_IN', 'CHECK_OUT', 'FRONTDESK_', 'KEYCARD_', 'RESERVATION_', 'FOLIO_', 'GUEST_CREDIT_', 'CITY_LEDGER_'],
    theme: {
      accentHex: '#E5C17B',
      badgeClass: 'bg-[#E5C17B]/15 text-[#F3DDA8] border-[#E5C17B]/30',
      borderClass: 'border-[#E5C17B]/25 hover:border-[#E5C17B]/55',
      buttonClass: 'bg-gradient-to-r from-[#E5C17B] to-[#C99B3B] text-[#09090B] hover:brightness-105',
      glowClass: 'from-[#E5C17B]/20 via-amber-500/5 to-transparent',
      iconBgClass: 'bg-[#E5C17B]/15 text-[#F3DDA8] border-[#E5C17B]/30',
      keyHoverClass: 'hover:bg-[#E5C17B]/15 hover:text-[#F3DDA8] hover:border-[#E5C17B]/40',
      dotActiveClass: 'bg-[#E5C17B] shadow-[0_0_12px_rgba(229,193,123,0.65)]',
      surfaceGradient: 'from-[#0D0C0A] via-[#09090B] to-[#13100A]',
    },
    primary: true,
  },
  {
    id: 'pms-pos',
    name: 'LodgeCore POS',
    shortName: 'PMS POS',
    subtitle: 'Hotel Point of Sale',
    description: 'Restaurant, bar, and room service orders, tables, KOT dispatch, cashier shifts, and offline receipts.',
    loginRoute: '/desktop/workspaces/pms-pos',
    entryRoute: '/desktop/workspaces/pms-pos',
    terminalModes: ['POS'],
    allowedRoles: [
      'WAITER',
      'WAITRESS',
      'CASHIER',
      'BARMAN',
      'BARTENDER',
      'FNB_MANAGER',
      'POS_SUPERVISOR',
      'MANAGER',
      'GENERAL_MANAGER',
      'ADMIN',
      'SUPER_ADMIN',
      'DIRECTOR',
      'CEO',
    ],
    requiredModules: [],
    syncAggregatePrefixes: ['POS_', 'POS_ORDER', 'POS_SESSION', 'BREAKFAST', 'ORDER'],
    syncEventPrefixes: ['POS_', 'KOT_', 'BREAKFAST_', 'CASH_MOVEMENT', 'SAFE_'],
    theme: {
      accentHex: '#6366F1',
      badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
      borderClass: 'border-indigo-400/25 hover:border-indigo-400/55',
      buttonClass: 'bg-gradient-to-r from-indigo-500 to-violet-600 text-white hover:brightness-110',
      glowClass: 'from-indigo-500/20 via-violet-500/5 to-transparent',
      iconBgClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
      keyHoverClass: 'hover:bg-indigo-500/20 hover:text-indigo-200 hover:border-indigo-400/40',
      dotActiveClass: 'bg-indigo-400 shadow-[0_0_12px_rgba(99,102,241,0.7)]',
      surfaceGradient: 'from-[#070B16] via-[#090F1E] to-[#0E132B]',
    },
    primary: true,
  },
  {
    id: 'spa-pos',
    name: 'LodgeCore Spa POS',
    shortName: 'Spa POS',
    subtitle: 'Spa & Wellness Operations',
    description: 'Independent treatment, salon, barber, nails, retail, package, and membership sales with local persistence.',
    loginRoute: '/desktop/workspaces/spa-pos',
    entryRoute: '/desktop/workspaces/spa-pos',
    terminalModes: ['SPA_POS'],
    allowedRoles: [
      'SPA_CASHIER',
      'SPA_FRONT_DESK',
      'SPA_RECEPTIONIST',
      'SPA_MANAGER',
      'SPA_THERAPIST',
      'MANAGER',
      'GENERAL_MANAGER',
      'ADMIN',
      'SUPER_ADMIN',
      'DIRECTOR',
      'CEO',
    ],
    requiredModules: [],
    syncAggregatePrefixes: ['SPA'],
    syncEventPrefixes: ['SPA_'],
    theme: {
      accentHex: '#F43F5E',
      badgeClass: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
      borderClass: 'border-rose-400/25 hover:border-rose-400/55',
      buttonClass: 'bg-gradient-to-r from-rose-500 to-amber-500 text-white hover:brightness-110',
      glowClass: 'from-rose-500/20 via-amber-500/5 to-transparent',
      iconBgClass: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
      keyHoverClass: 'hover:bg-rose-500/20 hover:text-rose-100 hover:border-rose-400/40',
      dotActiveClass: 'bg-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.7)]',
      surfaceGradient: 'from-[#10090E] via-[#0B0F1A] to-[#1A0D16]',
    },
    primary: true,
  },
  {
    id: 'pool-pos',
    name: 'LodgeCore Pool POS',
    shortName: 'Pool POS',
    subtitle: 'Poolside Operations',
    description: 'Dedicated pool passes, poolside F&B and retail sales, occupancy tracking, guest charges, and shift drawer.',
    loginRoute: '/desktop/workspaces/pool-pos',
    entryRoute: '/desktop/workspaces/pool-pos',
    terminalModes: ['POOL_POS'],
    allowedRoles: [
      'POOL_ATTENDANT',
      'LIFEGUARD',
      'CASHIER',
      'WAITER',
      'WAITRESS',
      'FNB_MANAGER',
      'MANAGER',
      'GENERAL_MANAGER',
      'ADMIN',
      'SUPER_ADMIN',
      'DIRECTOR',
      'CEO',
    ],
    requiredModules: [],
    syncAggregatePrefixes: ['POOL'],
    syncEventPrefixes: ['POOL_'],
    theme: {
      accentHex: '#0EA5E9',
      badgeClass: 'bg-sky-500/15 text-sky-200 border-sky-400/30',
      borderClass: 'border-sky-400/25 hover:border-sky-400/55',
      buttonClass: 'bg-gradient-to-r from-sky-400 to-teal-400 text-slate-950 hover:brightness-105',
      glowClass: 'from-sky-500/20 via-teal-500/5 to-transparent',
      iconBgClass: 'bg-sky-500/15 text-sky-200 border-sky-400/30',
      keyHoverClass: 'hover:bg-sky-500/20 hover:text-sky-100 hover:border-sky-400/40',
      dotActiveClass: 'bg-sky-400 shadow-[0_0_12px_rgba(14,165,233,0.7)]',
      surfaceGradient: 'from-[#06101B] via-[#071521] to-[#05202A]',
    },
    primary: true,
  },
  {
    id: 'spa-reception',
    name: 'Spa Reception',
    shortName: 'Spa Desk',
    subtitle: 'Spa Calendar & Rooms',
    description: 'Appointment calendar, therapist schedules, intake & consent forms, and treatment room status.',
    loginRoute: '/desktop/workspaces/spa-pos?next=/spa/calendar',
    entryRoute: '/spa/calendar',
    terminalModes: ['SPA_RECEPTION'],
    allowedRoles: [
      'SPA_RECEPTIONIST',
      'SPA_FRONT_DESK',
      'SPA_CASHIER',
      'SPA_MANAGER',
      'SPA_THERAPIST',
      'MANAGER',
      'GENERAL_MANAGER',
      'ADMIN',
      'SUPER_ADMIN',
      'DIRECTOR',
      'CEO',
    ],
    requiredModules: [],
    syncAggregatePrefixes: ['SPA'],
    syncEventPrefixes: ['SPA_'],
    theme: {
      accentHex: '#EC4899',
      badgeClass: 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-400/30',
      borderClass: 'border-fuchsia-400/25 hover:border-fuchsia-400/55',
      buttonClass: 'bg-gradient-to-r from-fuchsia-500 to-rose-500 text-white hover:brightness-110',
      glowClass: 'from-fuchsia-500/20 via-rose-500/5 to-transparent',
      iconBgClass: 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-400/30',
      keyHoverClass: 'hover:bg-fuchsia-500/20 hover:text-fuchsia-100 hover:border-fuchsia-400/40',
      dotActiveClass: 'bg-fuchsia-400 shadow-[0_0_12px_rgba(236,72,153,0.7)]',
      surfaceGradient: 'from-[#110918] via-[#0B0F1A] to-[#1A0D1C]',
    },
    primary: false,
  },
  {
    id: 'laundry',
    name: 'Laundry Desk',
    shortName: 'Laundry',
    subtitle: 'Valet & Laundry Operations',
    description: 'Create laundry tickets, track pressing/delivery stages, and post room charges offline.',
    loginRoute: '/desktop/workspaces/front-desk?next=/laundry',
    entryRoute: '/laundry',
    terminalModes: [],
    allowedRoles: [
      'RECEPTIONIST',
      'FRONT_DESK',
      'LAUNDRY',
      'HOUSEKEEPING',
      'MANAGER',
      'GENERAL_MANAGER',
      'ADMIN',
      'SUPER_ADMIN',
      'DIRECTOR',
      'CEO',
    ],
    requiredModules: [],
    syncAggregatePrefixes: ['LAUNDRY'],
    syncEventPrefixes: ['LAUNDRY_'],
    theme: {
      accentHex: '#14B8A6',
      badgeClass: 'bg-teal-500/15 text-teal-200 border-teal-400/30',
      borderClass: 'border-teal-400/25 hover:border-teal-400/55',
      buttonClass: 'bg-gradient-to-r from-teal-400 to-emerald-500 text-slate-950 hover:brightness-105',
      glowClass: 'from-teal-500/20 via-emerald-500/5 to-transparent',
      iconBgClass: 'bg-teal-500/15 text-teal-200 border-teal-400/30',
      keyHoverClass: 'hover:bg-teal-500/20 hover:text-teal-100 hover:border-teal-400/40',
      dotActiveClass: 'bg-teal-400 shadow-[0_0_12px_rgba(20,184,166,0.7)]',
      surfaceGradient: 'from-[#061210] via-[#081214] to-[#081F1D]',
    },
    primary: false,
  },
];

export function getWorkspaceById(id: DesktopWorkspaceId): DesktopWorkspaceDefinition {
  return DESKTOP_WORKSPACES.find((w) => w.id === id) ?? DESKTOP_WORKSPACES[0];
}

export function getWorkspaceForDesktopMode(mode?: string | null): DesktopWorkspaceDefinition | null {
  if (!mode) return null;
  const upper = mode.toUpperCase();
  return DESKTOP_WORKSPACES.find((w) => w.terminalModes.includes(upper)) ?? null;
}

export function isRoleAuthorizedForWorkspace(
  role: string | null | undefined,
  workspace: DesktopWorkspaceDefinition,
): boolean {
  if (!role) return false;
  if (workspace.allowedRoles.length === 0) return true;
  const normalized = role.trim().toUpperCase();
  return workspace.allowedRoles.includes(normalized);
}

/**
 * Check whether an outbox event row belongs to a specific workspace so each
 * workspace displays an isolated queue count and failure/conflict badge.
 */
export function doesOutboxEventBelongToWorkspace(
  event: { aggregateType?: string | null; AggregateType?: string | null; eventType?: string | null; EventType?: string | null },
  workspace: DesktopWorkspaceDefinition,
): boolean {
  const agg = String(event.aggregateType ?? event.AggregateType ?? '').toUpperCase();
  const evt = String(event.eventType ?? event.EventType ?? '').toUpperCase();

  if (workspace.id === 'pms-pos') {
    if (agg.startsWith('SPA') || agg.startsWith('POOL') || evt.startsWith('SPA_') || evt.startsWith('POOL_')) {
      return false;
    }
  }
  if (workspace.id === 'front-desk') {
    if (agg.startsWith('SPA') || agg.startsWith('POOL') || agg.startsWith('POS') || agg.startsWith('LAUNDRY')) {
      return false;
    }
  }

  return (
    workspace.syncAggregatePrefixes.some((p) => agg.startsWith(p)) ||
    workspace.syncEventPrefixes.some((p) => evt.startsWith(p))
  );
}

export interface WorkspaceSyncSummary {
  totalPending: number;
  totalFailed: number;
  totalConflict: number;
  workspacePending: number;
  workspaceFailed: number;
  workspaceConflict: number;
  state: 'SYNCED' | 'OFFLINE' | 'SYNCING' | 'PENDING' | 'FAILED' | 'CONFLICT';
}

export function summarizeWorkspaceSync(
  events: any[] | null | undefined,
  workspace: DesktopWorkspaceDefinition,
  isOnline: boolean,
  syncEngineState?: string | null,
): WorkspaceSyncSummary {
  const list = Array.isArray(events) ? events : [];
  let totalPending = 0;
  let totalFailed = 0;
  let totalConflict = 0;
  let workspacePending = 0;
  let workspaceFailed = 0;
  let workspaceConflict = 0;

  for (const ev of list) {
    const status = String(ev?.status ?? ev?.Status ?? '').toUpperCase();
    const isPending = status === 'PENDING' || status === 'IN_PROGRESS' || status === 'QUEUED' || status === 'RETRY';
    const isFailed = status === 'FAILED' || status === 'DEAD_LETTER' || status === 'ERROR';
    const isConflict = status === 'CONFLICT' || status === 'NEEDS_REVIEW';
    if (isPending) totalPending++;
    if (isFailed) totalFailed++;
    if (isConflict) totalConflict++;

    if (doesOutboxEventBelongToWorkspace(ev, workspace)) {
      if (isPending) workspacePending++;
      if (isFailed) workspaceFailed++;
      if (isConflict) workspaceConflict++;
    }
  }

  const engine = String(syncEngineState ?? '').toUpperCase();
  let state: WorkspaceSyncSummary['state'] = 'SYNCED';
  if (workspaceConflict > 0) state = 'CONFLICT';
  else if (workspaceFailed > 0 || engine === 'ERROR') state = 'FAILED';
  else if (engine === 'SYNCING') state = 'SYNCING';
  else if (!isOnline) state = 'OFFLINE';
  else if (workspacePending > 0) state = 'PENDING';

  return {
    totalPending,
    totalFailed,
    totalConflict,
    workspacePending,
    workspaceFailed,
    workspaceConflict,
    state,
  };
}

/**
 * Classifies payment tenders recorded while offline so external tenders are
 * never misrepresented as settled before verification/sync completes.
 */
export function classifyOfflinePaymentMethod(method: string): {
  classification: PaymentOfflineClassification;
  label: string;
  settledOffline: boolean;
} {
  const m = String(method || 'CASH').toUpperCase();
  if (m === 'CASH' || m === 'LOYALTY' || m === 'PREPAID_CREDIT' || m === 'PACKAGE_CREDIT' || m === 'VOUCHER') {
    return {
      classification: 'LOCAL_FINAL',
      label: 'Recorded locally',
      settledOffline: true,
    };
  }
  if (m === 'CARD' || m === 'POS' || m === 'POS_TERMINAL') {
    return {
      classification: 'PENDING_TERMINAL_CONFIRMATION',
      label: 'Terminal slip confirmation required',
      settledOffline: false,
    };
  }
  if (m === 'TRANSFER' || m === 'BANK_TRANSFER') {
    return {
      classification: 'PENDING_BANK_VERIFICATION',
      label: 'Awaiting bank transfer verification',
      settledOffline: false,
    };
  }
  if (m === 'ROOM_CHARGE' || m === 'ROOM_FOLIO') {
    return {
      classification: 'ROOM_FOLIO_POSTING',
      label: 'Queued for room folio reconciliation',
      settledOffline: true,
    };
  }
  return {
    classification: 'PENDING_ONLINE_CONFIRMATION',
    label: 'Awaiting online verification',
    settledOffline: false,
  };
}

const ACTIVE_WORKSPACE_KEY = 'lodgecore_desktop_active_workspace';

export function rememberActiveWorkspace(workspaceId: DesktopWorkspaceId) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId);
  } catch {
    // ignore storage errors
  }
}

export function readActiveWorkspace(): DesktopWorkspaceId | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    if (DESKTOP_WORKSPACES.some((w) => w.id === val)) {
      return val as DesktopWorkspaceId;
    }
  } catch {
    // ignore
  }
  return null;
}

export interface OfflineShiftRecord {
  id: string;
  workspaceId: 'spa-pos' | 'pool-pos';
  locationId: string;
  cashierName: string;
  cashierId?: string;
  openingCash: number;
  openedAt: string;
  status: 'OPEN' | 'CLOSED';
  closedAt?: string;
  actualCash?: number;
  expectedCash?: number;
  variance?: number;
  closingNotes?: string;
  cashMovements: Array<{
    id: string;
    type: 'CASH_IN' | 'CASH_OUT';
    amount: number;
    reason: string;
    createdAt: string;
    createdBy: string;
  }>;
  cashSalesTotal: number;
  cardSalesTotal: number;
  transferSalesTotal: number;
  roomChargeTotal: number;
  refundTotal: number;
  transactionCount: number;
}

export function getOfflineShiftStorageKey(workspaceId: 'spa-pos' | 'pool-pos', locationId = 'default'): string {
  return `lc_offline_shift_${workspaceId}_${locationId || 'default'}`;
}

export function getOfflineShiftHistoryStorageKey(workspaceId: 'spa-pos' | 'pool-pos', locationId = 'default'): string {
  return `lc_offline_shift_history_${workspaceId}_${locationId || 'default'}`;
}

export function readOfflineShift(workspaceId: 'spa-pos' | 'pool-pos', locationId = 'default'): OfflineShiftRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getOfflineShiftStorageKey(workspaceId, locationId));
    return raw ? (JSON.parse(raw) as OfflineShiftRecord) : null;
  } catch {
    return null;
  }
}

export function saveOfflineShift(shift: OfflineShiftRecord | null, workspaceId: 'spa-pos' | 'pool-pos', locationId = 'default'): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getOfflineShiftStorageKey(workspaceId, locationId);
    if (!shift) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(shift));
  } catch {
    // ignore storage errors
  }
}

export function readOfflineShiftHistory(workspaceId: 'spa-pos' | 'pool-pos', locationId = 'default'): OfflineShiftRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getOfflineShiftHistoryStorageKey(workspaceId, locationId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendOfflineShiftHistory(shift: OfflineShiftRecord, workspaceId: 'spa-pos' | 'pool-pos', locationId = 'default'): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readOfflineShiftHistory(workspaceId, locationId);
    const next = [shift, ...current.filter((s) => s.id !== shift.id)].slice(0, 30);
    localStorage.setItem(getOfflineShiftHistoryStorageKey(workspaceId, locationId), JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}
