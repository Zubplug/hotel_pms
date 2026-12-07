export const TICKET_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CUSTOMER',
  'RESOLVED',
  'CLOSED',
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ['URGENT', 'HIGH', 'NORMAL', 'LOW'] as const;

export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export type TicketSource =
  | 'OFFLINE_SYNC'
  | 'PUBLIC_WEBSITE'
  | 'CUSTOMER_PORTAL'
  | 'HQ_MANUAL'
  | 'UNKNOWN';

export const TICKET_CATEGORIES = [
  'SYNC_OUTBOX',
  'PMS_FRONTDESK',
  'NIGHT_AUDIT',
  'POS_RESTAURANT',
  'BILLING_SUBSCRIPTION',
  'HARDWARE_DEVICE',
  'ONBOARDING_ACCESS',
  'GENERAL',
] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const RESOLUTION_CODES = [
  'FIXED_CONFIG',
  'SYNC_CONFIRMED',
  'DATA_RECONCILED',
  'USER_GUIDANCE',
  'ENGINEERING_PATCH',
  'DUPLICATE_OR_NO_ACTION',
] as const;

export type ResolutionCode = (typeof RESOLUTION_CODES)[number];

export interface WorklogEntry {
  id: string;
  type: 'NOTE' | 'REPLY' | 'STATUS_CHANGE' | 'ASSIGNMENT' | 'ESCALATION' | 'SYSTEM';
  author: string;
  visibility: 'INTERNAL' | 'CUSTOMER';
  body: string;
  createdAt: string;
  meta?: Record<string, unknown>;
}

export interface HQSupportTicket {
  id: string;
  number: string;
  subject: string;
  description: string;
  status: string;
  priority: string;
  requesterEmail: string;
  assignee: string | null;
  organizationId: string | null;
  organization: { id: string; name: string; slug: string } | null;
  slaDueAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  metadata: Record<string, unknown> | null;
}

export interface HQAdminOption {
  id: string;
  email: string;
  name: string;
}

export interface HQOrganizationOption {
  id: string;
  name: string;
  slug: string;
  propertiesCount: number;
}

export const DEFAULT_SLA_HOURS: Record<TicketPriority, number> = {
  URGENT: 2,
  HIGH: 6,
  NORMAL: 24,
  LOW: 72,
};

export const ACTIVE_TICKET_STATUSES = new Set<string>([
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CUSTOMER',
]);

export const CLOSED_TICKET_STATUSES = new Set<string>(['RESOLVED', 'CLOSED']);

export function isActiveTicketStatus(status: string): boolean {
  return ACTIVE_TICKET_STATUSES.has(status.toUpperCase());
}

export function normalizePriority(priority: string | null | undefined): TicketPriority {
  const upper = (priority || 'NORMAL').toUpperCase();
  if (upper === 'URGENT' || upper === 'HIGH' || upper === 'NORMAL' || upper === 'LOW') {
    return upper;
  }
  return 'NORMAL';
}

export function computeDefaultSlaDueAt(
  priority: string,
  createdAt: Date | string,
): string {
  const base = createdAt instanceof Date ? createdAt : new Date(createdAt);
  const safeBaseMs = Number.isFinite(base.getTime()) ? base.getTime() : Date.now();
  const hours = DEFAULT_SLA_HOURS[normalizePriority(priority)];
  return new Date(safeBaseMs + hours * 3_600_000).toISOString();
}

export function getTicketSource(ticket: Pick<HQSupportTicket, 'number' | 'metadata'>): TicketSource {
  const raw = typeof ticket.metadata?.source === 'string' ? ticket.metadata.source.toUpperCase() : '';
  if (raw === 'OFFLINE_SYNC') return 'OFFLINE_SYNC';
  if (raw === 'PUBLIC_WEBSITE') return 'PUBLIC_WEBSITE';
  if (raw === 'CUSTOMER_PORTAL' || raw === 'PORTAL') return 'CUSTOMER_PORTAL';
  if (raw === 'HQ_MANUAL') return 'HQ_MANUAL';

  if (ticket.number.startsWith('LC-SYNC-')) return 'OFFLINE_SYNC';
  if (ticket.number.startsWith('LC-PUBLIC-')) return 'PUBLIC_WEBSITE';
  if (ticket.number.startsWith('LC-HQ-')) return 'HQ_MANUAL';
  if (ticket.number.startsWith('LC-')) return 'CUSTOMER_PORTAL';
  return 'UNKNOWN';
}

export function getTicketCategory(
  ticket: Pick<HQSupportTicket, 'subject' | 'description' | 'number' | 'metadata'>,
): TicketCategory {
  const explicit =
    typeof ticket.metadata?.category === 'string' ? ticket.metadata.category.toUpperCase() : '';
  if ((TICKET_CATEGORIES as readonly string[]).includes(explicit)) {
    return explicit as TicketCategory;
  }

  const source = getTicketSource(ticket);
  if (source === 'OFFLINE_SYNC') {
    const channel = typeof ticket.metadata?.channel === 'string' ? ticket.metadata.channel.toUpperCase() : '';
    if (channel === 'POS') return 'POS_RESTAURANT';
    return 'SYNC_OUTBOX';
  }

  const corpus = `${ticket.subject} ${ticket.description}`.toLowerCase();
  if (/night audit|business date|trial balance|eod/.test(corpus)) return 'NIGHT_AUDIT';
  if (/invoice|billing|subscription|payment|plan|stripe|paystack/.test(corpus)) {
    return 'BILLING_SUBSCRIPTION';
  }
  if (/pos|restaurant|kitchen|bar|table|kds/.test(corpus)) return 'POS_RESTAURANT';
  if (/printer|keycard|encoder|router|desktop|offline|hardware|terminal/.test(corpus)) {
    return 'HARDWARE_DEVICE';
  }
  if (/sync|outbox|concurrency|conflict|edge node/.test(corpus)) return 'SYNC_OUTBOX';
  if (/login|password|invite|onboard|role|permission|2fa|mfa/.test(corpus)) {
    return 'ONBOARDING_ACCESS';
  }
  if (/check.?in|check.?out|folio|reservation|room|housekeeping|frontdesk/.test(corpus)) {
    return 'PMS_FRONTDESK';
  }
  return 'GENERAL';
}

export interface SlaAssessment {
  state: 'MET' | 'RESOLVED_LATE' | 'BREACHED' | 'AT_RISK' | 'ON_TRACK';
  dueAt: string;
  isExplicitSla: boolean;
  remainingMs: number;
  elapsedMs: number;
  label: string;
}

export function formatDurationShort(ms: number): string {
  const abs = Math.abs(ms);
  const totalMinutes = Math.max(1, Math.round(abs / 60_000));
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (totalHours < 24) return mins > 0 ? `${totalHours}h ${mins}m` : `${totalHours}h`;
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}

export function getSlaAssessment(
  ticket: Pick<HQSupportTicket, 'status' | 'priority' | 'slaDueAt' | 'resolvedAt' | 'createdAt' | 'updatedAt'>,
  now: Date = new Date(),
): SlaAssessment {
  const isExplicitSla = Boolean(ticket.slaDueAt);
  const dueAt = ticket.slaDueAt || computeDefaultSlaDueAt(ticket.priority, ticket.createdAt);
  const dueMs = new Date(dueAt).getTime();
  const createdMs = new Date(ticket.createdAt).getTime();
  const nowMs = now.getTime();
  const elapsedMs = Math.max(0, nowMs - createdMs);

  if (!isActiveTicketStatus(ticket.status)) {
    const resolvedMs = new Date(ticket.resolvedAt || ticket.updatedAt || ticket.createdAt).getTime();
    const diffMs = dueMs - resolvedMs;
    if (diffMs >= 0) {
      return {
        state: 'MET',
        dueAt,
        isExplicitSla,
        remainingMs: diffMs,
        elapsedMs: Math.max(0, resolvedMs - createdMs),
        label: `Met (${formatDurationShort(diffMs)} buffer)`,
      };
    }
    return {
      state: 'RESOLVED_LATE',
      dueAt,
      isExplicitSla,
      remainingMs: diffMs,
      elapsedMs: Math.max(0, resolvedMs - createdMs),
      label: `Resolved ${formatDurationShort(diffMs)} late`,
    };
  }

  const remainingMs = dueMs - nowMs;
  const totalBudgetMs = Math.max(3_600_000, dueMs - createdMs);
  const atRiskThreshold = Math.min(2 * 3_600_000, totalBudgetMs * 0.25);

  if (remainingMs <= 0) {
    return {
      state: 'BREACHED',
      dueAt,
      isExplicitSla,
      remainingMs,
      elapsedMs,
      label: `Breached by ${formatDurationShort(remainingMs)}`,
    };
  }
  if (remainingMs <= atRiskThreshold) {
    return {
      state: 'AT_RISK',
      dueAt,
      isExplicitSla,
      remainingMs,
      elapsedMs,
      label: `${formatDurationShort(remainingMs)} left`,
    };
  }
  return {
    state: 'ON_TRACK',
    dueAt,
    isExplicitSla,
    remainingMs,
    elapsedMs,
    label: `${formatDurationShort(remainingMs)} left`,
  };
}

export interface SyncDiagnosticInfo {
  isSyncDiagnostic: boolean;
  channel: string | null;
  propertyId: string | null;
  propertyName: string | null;
  deviceId: string | null;
  operatorId: string | null;
  idempotencyKey: string | null;
  eventType: string | null;
  aggregateType: string | null;
  aggregateId: string | null;
  error: string | null;
  failureClass: string | null;
  retryable: boolean | null;
  attemptCount: number | null;
  occurredAt: string | null;
  resolvedAutomatically: boolean;
  resolutionReason: string | null;
  rawPayload: unknown;
}

export function extractSyncDiagnostics(
  ticket: Pick<HQSupportTicket, 'number' | 'metadata'>,
): SyncDiagnosticInfo {
  const m = ticket.metadata || {};
  const isSync = getTicketSource(ticket) === 'OFFLINE_SYNC';
  return {
    isSyncDiagnostic: isSync,
    channel: typeof m.channel === 'string' ? m.channel : null,
    propertyId: typeof m.propertyId === 'string' ? m.propertyId : null,
    propertyName: typeof m.propertyName === 'string' ? m.propertyName : null,
    deviceId: typeof m.deviceId === 'string' ? m.deviceId : null,
    operatorId: typeof m.operatorId === 'string' ? m.operatorId : null,
    idempotencyKey: typeof m.idempotencyKey === 'string' ? m.idempotencyKey : null,
    eventType: typeof m.eventType === 'string' ? m.eventType : null,
    aggregateType: typeof m.aggregateType === 'string' ? m.aggregateType : null,
    aggregateId: typeof m.aggregateId === 'string' ? m.aggregateId : null,
    error: typeof m.error === 'string' ? m.error : null,
    failureClass: typeof m.failureClass === 'string' ? m.failureClass : null,
    retryable: typeof m.retryable === 'boolean' ? m.retryable : null,
    attemptCount: typeof m.attemptCount === 'number' ? m.attemptCount : null,
    occurredAt: typeof m.occurredAt === 'string' ? m.occurredAt : null,
    resolvedAutomatically: Boolean(m.resolvedAutomatically),
    resolutionReason: typeof m.resolutionReason === 'string' ? m.resolutionReason : null,
    rawPayload: m.rawPayload ?? null,
  };
}

export function extractWorklog(ticket: HQSupportTicket): WorklogEntry[] {
  const entries: WorklogEntry[] = [];
  const rawList = ticket.metadata?.worklog;

  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.body !== 'string' || typeof rec.createdAt !== 'string') continue;
      entries.push({
        id: typeof rec.id === 'string' ? rec.id : `${rec.createdAt}-${entries.length}`,
        type:
          rec.type === 'NOTE' ||
          rec.type === 'REPLY' ||
          rec.type === 'STATUS_CHANGE' ||
          rec.type === 'ASSIGNMENT' ||
          rec.type === 'ESCALATION' ||
          rec.type === 'SYSTEM'
            ? rec.type
            : 'NOTE',
        author: typeof rec.author === 'string' ? rec.author : 'HQ Support',
        visibility: rec.visibility === 'CUSTOMER' ? 'CUSTOMER' : 'INTERNAL',
        body: rec.body,
        createdAt: rec.createdAt,
        meta:
          rec.meta && typeof rec.meta === 'object' && !Array.isArray(rec.meta)
            ? (rec.meta as Record<string, unknown>)
            : undefined,
      });
    }
  }

  entries.push({
    id: `created-${ticket.id}`,
    type: 'SYSTEM',
    author: ticket.requesterEmail || 'System',
    visibility: 'CUSTOMER',
    body: `Ticket opened via ${getTicketSource(ticket).replaceAll('_', ' ').toLowerCase()}.`,
    createdAt: ticket.createdAt,
  });

  if (ticket.metadata?.resolvedAutomatically) {
    entries.push({
      id: `autoresolved-${ticket.id}`,
      type: 'SYSTEM',
      author: 'Sync Watchdog',
      visibility: 'INTERNAL',
      body: `Auto-resolved (${String(ticket.metadata.resolutionReason || 'OFFLINE_SYNC_CONFIRMED')}).`,
      createdAt:
        typeof ticket.metadata.resolvedAt === 'string'
          ? ticket.metadata.resolvedAt
          : ticket.resolvedAt || ticket.updatedAt,
    });
  } else if (
    typeof ticket.metadata?.lastUpdatedAt === 'string' &&
    typeof ticket.metadata?.lastUpdatedBy === 'string' &&
    entries.length === 1
  ) {
    entries.push({
      id: `legacy-update-${ticket.id}`,
      type: 'STATUS_CHANGE',
      author: ticket.metadata.lastUpdatedBy,
      visibility: 'INTERNAL',
      body: `Ticket updated by ${ticket.metadata.lastUpdatedBy}.`,
      createdAt: ticket.metadata.lastUpdatedAt,
    });
  }

  return entries.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export interface SupportMetricsSummary {
  total: number;
  activeCount: number;
  openCount: number;
  inProgressCount: number;
  waitingCustomerCount: number;
  unassignedActiveCount: number;
  urgentHighActiveCount: number;
  breachedCount: number;
  atRiskCount: number;
  syncDiagnosticActiveCount: number;
  resolvedCount: number;
  slaCompliancePct: number | null;
  medianResolutionMs: number | null;
  dailyVolume: Array<{ date: string; label: string; opened: number; resolved: number; syncOpened: number }>;
  priorityBreakdown: Array<{ name: string; value: number; color: string }>;
  sourceBreakdown: Array<{ name: string; value: number }>;
  orgHotspots: Array<{
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    activeCount: number;
    urgentOrBreachedCount: number;
    syncCount: number;
  }>;
}

const PRIORITY_COLORS: Record<string, string> = {
  URGENT: '#fb7185',
  HIGH: '#fbbf24',
  NORMAL: '#38bdf8',
  LOW: '#94a3b8',
};

export function computeSupportMetrics(
  tickets: HQSupportTicket[],
  now: Date = new Date(),
): SupportMetricsSummary {
  let activeCount = 0;
  let openCount = 0;
  let inProgressCount = 0;
  let waitingCustomerCount = 0;
  let unassignedActiveCount = 0;
  let urgentHighActiveCount = 0;
  let breachedCount = 0;
  let atRiskCount = 0;
  let syncDiagnosticActiveCount = 0;
  let resolvedCount = 0;
  let slaMetCount = 0;
  let slaEvaluatedCount = 0;
  const resolutionDurations: number[] = [];

  const priorityCounts: Record<string, number> = { URGENT: 0, HIGH: 0, NORMAL: 0, LOW: 0 };
  const sourceCounts: Record<string, number> = {};
  const hotspotMap = new Map<
    string,
    {
      organizationId: string;
      organizationName: string;
      organizationSlug: string;
      activeCount: number;
      urgentOrBreachedCount: number;
      syncCount: number;
    }
  >();

  for (const ticket of tickets) {
    const status = ticket.status.toUpperCase();
    const priority = normalizePriority(ticket.priority);
    const source = getTicketSource(ticket);
    const sla = getSlaAssessment(ticket, now);

    priorityCounts[priority] = (priorityCounts[priority] || 0) + 1;
    const sourceLabel = source.replaceAll('_', ' ');
    sourceCounts[sourceLabel] = (sourceCounts[sourceLabel] || 0) + 1;

    if (isActiveTicketStatus(status)) {
      activeCount += 1;
      if (status === 'OPEN') openCount += 1;
      if (status === 'IN_PROGRESS') inProgressCount += 1;
      if (status === 'WAITING_CUSTOMER') waitingCustomerCount += 1;
      if (!ticket.assignee) unassignedActiveCount += 1;
      if (priority === 'URGENT' || priority === 'HIGH') urgentHighActiveCount += 1;
      if (sla.state === 'BREACHED') breachedCount += 1;
      if (sla.state === 'AT_RISK') atRiskCount += 1;
      if (source === 'OFFLINE_SYNC') syncDiagnosticActiveCount += 1;

      if (ticket.organization) {
        const current = hotspotMap.get(ticket.organization.id) || {
          organizationId: ticket.organization.id,
          organizationName: ticket.organization.name,
          organizationSlug: ticket.organization.slug,
          activeCount: 0,
          urgentOrBreachedCount: 0,
          syncCount: 0,
        };
        current.activeCount += 1;
        if (priority === 'URGENT' || priority === 'HIGH' || sla.state === 'BREACHED') {
          current.urgentOrBreachedCount += 1;
        }
        if (source === 'OFFLINE_SYNC') current.syncCount += 1;
        hotspotMap.set(ticket.organization.id, current);
      }
    } else {
      resolvedCount += 1;
      slaEvaluatedCount += 1;
      if (sla.state === 'MET') slaMetCount += 1;
      const start = new Date(ticket.createdAt).getTime();
      const end = new Date(ticket.resolvedAt || ticket.updatedAt || ticket.createdAt).getTime();
      if (end >= start) resolutionDurations.push(end - start);
    }
  }

  let medianResolutionMs: number | null = null;
  if (resolutionDurations.length > 0) {
    const sorted = [...resolutionDurations].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    medianResolutionMs =
      sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }

  // Last 14 calendar days intake vs resolved
  const dayBuckets = new Map<
    string,
    { date: string; label: string; opened: number; resolved: number; syncOpened: number }
  >();
  for (let offset = 13; offset >= 0; offset -= 1) {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - offset);
    const key = d.toISOString().slice(0, 10);
    dayBuckets.set(key, {
      date: key,
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      opened: 0,
      resolved: 0,
      syncOpened: 0,
    });
  }

  for (const ticket of tickets) {
    const createdKey = ticket.createdAt.slice(0, 10);
    const openedBucket = dayBuckets.get(createdKey);
    if (openedBucket) {
      openedBucket.opened += 1;
      if (getTicketSource(ticket) === 'OFFLINE_SYNC') openedBucket.syncOpened += 1;
    }
    const resolvedDate = ticket.resolvedAt || (!isActiveTicketStatus(ticket.status) ? ticket.updatedAt : null);
    if (resolvedDate) {
      const resolvedKey = resolvedDate.slice(0, 10);
      const resolvedBucket = dayBuckets.get(resolvedKey);
      if (resolvedBucket) resolvedBucket.resolved += 1;
    }
  }

  const priorityBreakdown = TICKET_PRIORITIES.map((p) => ({
    name: p,
    value: priorityCounts[p] || 0,
    color: PRIORITY_COLORS[p],
  })).filter((entry) => entry.value > 0);

  const sourceBreakdown = Object.entries(sourceCounts)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  const orgHotspots = Array.from(hotspotMap.values())
    .sort(
      (a, b) =>
        b.urgentOrBreachedCount - a.urgentOrBreachedCount ||
        b.activeCount - a.activeCount ||
        b.syncCount - a.syncCount,
    )
    .slice(0, 5);

  return {
    total: tickets.length,
    activeCount,
    openCount,
    inProgressCount,
    waitingCustomerCount,
    unassignedActiveCount,
    urgentHighActiveCount,
    breachedCount,
    atRiskCount,
    syncDiagnosticActiveCount,
    resolvedCount,
    slaCompliancePct:
      slaEvaluatedCount > 0 ? Math.round((slaMetCount / slaEvaluatedCount) * 100) : null,
    medianResolutionMs,
    dailyVolume: Array.from(dayBuckets.values()),
    priorityBreakdown,
    sourceBreakdown,
    orgHotspots,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTicketsCsv(tickets: HQSupportTicket[], now: Date = new Date()): string {
  const headers = [
    'Number',
    'Status',
    'Priority',
    'Source',
    'Category',
    'Subject',
    'Organization',
    'Requester',
    'Assignee',
    'SLA State',
    'SLA Due At',
    'Created At',
    'Resolved At',
  ];
  const rows = tickets.map((t) => {
    const sla = getSlaAssessment(t, now);
    return [
      t.number,
      t.status,
      t.priority,
      getTicketSource(t),
      getTicketCategory(t),
      t.subject,
      t.organization?.name || 'Unlinked',
      t.requesterEmail,
      t.assignee || 'Unassigned',
      sla.state,
      sla.dueAt,
      t.createdAt,
      t.resolvedAt || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}

export const HQ_RUNBOOK_MACROS: Array<{
  id: string;
  label: string;
  visibility: 'INTERNAL' | 'CUSTOMER';
  suggestedStatus?: TicketStatus;
  body: string;
}> = [
  {
    id: 'sync-concurrency-check',
    label: 'Sync concurrency audit note',
    visibility: 'INTERNAL',
    suggestedStatus: 'IN_PROGRESS',
    body: 'Reviewed optimistic concurrency diagnostic. Verified cloud aggregate version vs edge node payload and confirmed no duplicate financial posting was applied silently.',
  },
  {
    id: 'request-edge-logs',
    label: 'Request desktop diagnostic bundle',
    visibility: 'CUSTOMER',
    suggestedStatus: 'WAITING_CUSTOMER',
    body: 'Hi team — we are investigating this case from HQ. Please share the affected device ID, approximate timestamp, and whether a retry in Sync Diagnostics succeeds once connectivity is restored.',
  },
  {
    id: 'escalate-l2',
    label: 'Escalate to Platform L2',
    visibility: 'INTERNAL',
    suggestedStatus: 'IN_PROGRESS',
    body: 'Escalating to Platform Engineering L2 for aggregate state reconciliation and outbox verification. Keeping original idempotency key intact.',
  },
  {
    id: 'confirm-resolved',
    label: 'Customer resolution confirmation',
    visibility: 'CUSTOMER',
    suggestedStatus: 'RESOLVED',
    body: 'We have completed verification from LodgeCore HQ and confirmed operations for your property are healthy. Please reply if anything else surfaces during today’s shift.',
  },
];
