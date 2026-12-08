/**
 * Shared support-ticket contract used by server routes and HQ UI.
 * Keep this outside app/hq because desktop static export excludes that UI tree.
 */
export const TICKET_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CUSTOMER',
  'RESOLVED',
  'CLOSED',
] as const;

export const TICKET_PRIORITIES = ['URGENT', 'HIGH', 'NORMAL', 'LOW'] as const;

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

export const RESOLUTION_CODES = [
  'FIXED_CONFIG',
  'SYNC_CONFIRMED',
  'DATA_RECONCILED',
  'USER_GUIDANCE',
  'ENGINEERING_PATCH',
  'DUPLICATE_OR_NO_ACTION',
] as const;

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

const DEFAULT_SLA_HOURS: Record<(typeof TICKET_PRIORITIES)[number], number> = {
  URGENT: 2,
  HIGH: 6,
  NORMAL: 24,
  LOW: 72,
};

const ACTIVE_TICKET_STATUSES = new Set<string>(['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER']);

export function isActiveTicketStatus(status: string): boolean {
  return ACTIVE_TICKET_STATUSES.has(status.toUpperCase());
}

export function computeDefaultSlaDueAt(priority: string, createdAt: Date | string): string {
  const base = createdAt instanceof Date ? createdAt : new Date(createdAt);
  const safeBaseMs = Number.isFinite(base.getTime()) ? base.getTime() : Date.now();
  const normalized = priority.toUpperCase() as keyof typeof DEFAULT_SLA_HOURS;
  const hours = DEFAULT_SLA_HOURS[normalized] ?? DEFAULT_SLA_HOURS.NORMAL;
  return new Date(safeBaseMs + hours * 3_600_000).toISOString();
}
