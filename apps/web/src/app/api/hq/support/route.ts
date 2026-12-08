import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { requireHQAdmin } from '@/lib/auth/hq';
import {
  computeDefaultSlaDueAt,
  isActiveTicketStatus,
  RESOLUTION_CODES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type HQSupportTicket,
  type WorklogEntry,
} from '@/lib/support/hq-support-contract';

const statusSet = new Set<string>(TICKET_STATUSES);
const prioritySet = new Set<string>(TICKET_PRIORITIES);
const categorySet = new Set<string>(TICKET_CATEGORIES);
const resolutionCodeSet = new Set<string>(RESOLUTION_CODES);

function asMetadataObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function serializeTicket(ticket: {
  id: string;
  number: string;
  subject: string;
  description: string;
  status: string;
  priority: string;
  requesterEmail: string;
  assignee: string | null;
  organizationId: string | null;
  organization?: { id: string; name: string; slug: string } | null;
  slaDueAt: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  metadata: unknown;
}): HQSupportTicket {
  return {
    id: ticket.id,
    number: ticket.number,
    subject: ticket.subject,
    description: ticket.description,
    status: ticket.status,
    priority: ticket.priority,
    requesterEmail: ticket.requesterEmail,
    assignee: ticket.assignee,
    organizationId: ticket.organizationId,
    organization: ticket.organization ?? null,
    slaDueAt: ticket.slaDueAt ? ticket.slaDueAt.toISOString() : null,
    resolvedAt: ticket.resolvedAt ? ticket.resolvedAt.toISOString() : null,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    metadata:
      ticket.metadata && typeof ticket.metadata === 'object' && !Array.isArray(ticket.metadata)
        ? (ticket.metadata as Record<string, unknown>)
        : null,
  };
}

function appendWorklogEntries(
  metadata: Record<string, unknown>,
  entries: WorklogEntry[],
): WorklogEntry[] {
  const existing = Array.isArray(metadata.worklog)
    ? (metadata.worklog.filter(
        (item) => item && typeof item === 'object' && !Array.isArray(item),
      ) as WorklogEntry[])
    : [];
  return [...entries, ...existing].slice(0, 100);
}

async function recordSupportAudit(input: {
  organizationId: string | null;
  admin: { id: string; email?: string | null };
  action: string;
  ticketId: string;
  previousValue?: Record<string, unknown>;
  newValue?: Record<string, unknown>;
  request: NextRequest;
}) {
  if (!input.organizationId) return;
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: input.organizationId,
        userId: input.admin.id,
        userEmail: input.admin.email || null,
        userRole: 'LODGECORE_HQ_ADMIN',
        action: input.action,
        resource: 'SupportTicket',
        resourceId: input.ticketId,
        previousValue: input.previousValue as any,
        newValue: input.newValue as any,
        userAgent: input.request.headers.get('user-agent')?.slice(0, 300) || null,
        requestId: crypto.randomUUID(),
      },
    });
  } catch (err) {
    console.warn('[hq.support] audit log write skipped:', err);
  }
}

export async function GET() {
  await requireHQAdmin();
  const tickets = await prisma.supportTicket.findMany({
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { organization: { select: { id: true, name: true, slug: true } } },
  });
  return NextResponse.json({ tickets: tickets.map(serializeTicket) });
}

export async function POST(request: NextRequest) {
  const admin = await requireHQAdmin();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  const subject = typeof body?.subject === 'string' ? body.subject.trim().slice(0, 180) : '';
  const description =
    typeof body?.description === 'string' ? body.description.trim().slice(0, 10000) : '';
  const priority =
    typeof body?.priority === 'string' && prioritySet.has(body.priority.toUpperCase())
      ? body.priority.toUpperCase()
      : 'NORMAL';
  const organizationId =
    typeof body?.organizationId === 'string' && body.organizationId.trim()
      ? body.organizationId.trim()
      : null;
  const requesterEmail =
    typeof body?.requesterEmail === 'string' && body.requesterEmail.trim()
      ? body.requesterEmail.trim().slice(0, 254)
      : admin.email || 'hq-ops@lodgecore.app';
  const assignee =
    typeof body?.assignee === 'string' && body.assignee.trim()
      ? body.assignee.trim().slice(0, 160)
      : null;
  const category =
    typeof body?.category === 'string' && categorySet.has(body.category.toUpperCase())
      ? body.category.toUpperCase()
      : 'GENERAL';
  const customSlaRaw = typeof body?.slaDueAt === 'string' ? body.slaDueAt.trim() : '';

  if (subject.length < 3 || description.length < 5) {
    return NextResponse.json(
      { error: 'Subject (min 3 chars) and description (min 5 chars) are required.' },
      { status: 400 },
    );
  }

  let slaDueAt: Date;
  if (customSlaRaw) {
    const parsedSla = new Date(customSlaRaw);
    if (!Number.isFinite(parsedSla.getTime())) {
      return NextResponse.json({ error: 'Invalid SLA deadline timestamp.' }, { status: 400 });
    }
    slaDueAt = parsedSla;
  } else {
    slaDueAt = new Date(computeDefaultSlaDueAt(priority, new Date()));
  }

  if (organizationId) {
    const orgExists = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });
    if (!orgExists) {
      return NextResponse.json({ error: 'Selected organization was not found.' }, { status: 404 });
    }
  }

  const nowIso = new Date().toISOString();
  const number = `LC-HQ-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const author = admin.email || 'HQ Support';

  const initialWorklog: WorklogEntry[] = [
    {
      id: crypto.randomUUID(),
      type: 'SYSTEM',
      author,
      visibility: 'INTERNAL',
      body: `Created from LodgeCore HQ Workbench (${category.replaceAll('_', ' ')}).`,
      createdAt: nowIso,
    },
  ];

  const created = await prisma.supportTicket.create({
    data: {
      ...(organizationId ? { organizationId } : { organizationId: null }),
      number,
      subject,
      description,
      status: assignee ? 'IN_PROGRESS' : 'OPEN',
      priority,
      requesterEmail,
      assignee,
      slaDueAt,
      metadata: {
        source: 'HQ_MANUAL',
        category,
        createdBy: author,
        lastUpdatedBy: author,
        lastUpdatedAt: nowIso,
        worklog: initialWorklog,
      },
    } as any,
    include: { organization: { select: { id: true, name: true, slug: true } } },
  });

  await recordSupportAudit({
    organizationId,
    admin,
    action: 'SUPPORT_TICKET_CREATED',
    ticketId: created.id,
    newValue: { number: created.number, priority, status: created.status, assignee },
    request,
  });

  return NextResponse.json({ ticket: serializeTicket(created) }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const admin = await requireHQAdmin();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  const singleId = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : null;
  const bulkIds = Array.isArray(body?.ids)
    ? body.ids.filter((val): val is string => typeof val === 'string' && val.trim().length > 0)
    : [];
  const targetIds = Array.from(new Set(singleId ? [singleId, ...bulkIds] : bulkIds));

  const status =
    typeof body?.status === 'string' && body.status.trim()
      ? body.status.trim().toUpperCase()
      : undefined;
  const priority =
    typeof body?.priority === 'string' && body.priority.trim()
      ? body.priority.trim().toUpperCase()
      : undefined;
  const assignee =
    body?.assignee === null
      ? null
      : typeof body?.assignee === 'string'
        ? body.assignee.trim().slice(0, 160) || null
        : undefined;
  const category =
    typeof body?.category === 'string' && body.category.trim()
      ? body.category.trim().toUpperCase()
      : undefined;
  const resolutionCode =
    typeof body?.resolutionCode === 'string' && body.resolutionCode.trim()
      ? body.resolutionCode.trim().toUpperCase()
      : undefined;
  const resolutionSummary =
    typeof body?.resolutionSummary === 'string'
      ? body.resolutionSummary.trim().slice(0, 2000)
      : undefined;
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 4000) : '';
  const noteVisibility = body?.noteVisibility === 'CUSTOMER' ? 'CUSTOMER' : 'INTERNAL';
  const noteType =
    body?.noteType === 'REPLY' || body?.noteType === 'ESCALATION' ? body.noteType : 'NOTE';
  const customSlaRaw =
    body?.slaDueAt === null
      ? null
      : typeof body?.slaDueAt === 'string'
        ? body.slaDueAt.trim()
        : undefined;
  const recalculateSla = body?.recalculateSla === true;

  if (
    targetIds.length === 0 ||
    targetIds.length > 50 ||
    (status && !statusSet.has(status)) ||
    (priority && !prioritySet.has(priority)) ||
    (category && !categorySet.has(category)) ||
    (resolutionCode && !resolutionCodeSet.has(resolutionCode))
  ) {
    return NextResponse.json({ error: 'Invalid support ticket update payload.' }, { status: 400 });
  }

  let explicitSlaDate: Date | null | undefined;
  if (customSlaRaw === null) {
    explicitSlaDate = null;
  } else if (customSlaRaw !== undefined) {
    const parsed = new Date(customSlaRaw);
    if (!Number.isFinite(parsed.getTime())) {
      return NextResponse.json({ error: 'Invalid SLA deadline timestamp.' }, { status: 400 });
    }
    explicitSlaDate = parsed;
  }

  const existingTickets = await prisma.supportTicket.findMany({
    where: { id: { in: targetIds } },
    include: { organization: { select: { id: true, name: true, slug: true } } },
  });

  if (existingTickets.length === 0) {
    return NextResponse.json({ error: 'Support ticket not found.' }, { status: 404 });
  }

  const actor = admin.email || 'HQ Support';
  const now = new Date();
  const nowIso = now.toISOString();
  const updatedTickets: HQSupportTicket[] = [];

  for (const ticket of existingTickets) {
    const currentMeta = asMetadataObject(ticket.metadata);
    const newEntries: WorklogEntry[] = [];

    if (status && status !== ticket.status) {
      newEntries.push({
        id: crypto.randomUUID(),
        type: 'STATUS_CHANGE',
        author: actor,
        visibility: 'INTERNAL',
        body: `Status changed from ${ticket.status.replaceAll('_', ' ')} to ${status.replaceAll('_', ' ')}.`,
        createdAt: nowIso,
      });
    }

    if (priority && priority !== ticket.priority) {
      newEntries.push({
        id: crypto.randomUUID(),
        type: priority === 'URGENT' ? 'ESCALATION' : 'STATUS_CHANGE',
        author: actor,
        visibility: 'INTERNAL',
        body: `Priority updated from ${ticket.priority} to ${priority}.`,
        createdAt: nowIso,
      });
    }

    if (assignee !== undefined && assignee !== ticket.assignee) {
      newEntries.push({
        id: crypto.randomUUID(),
        type: 'ASSIGNMENT',
        author: actor,
        visibility: 'INTERNAL',
        body: assignee ? `Assigned owner to ${assignee}.` : 'Returned ticket to unassigned queue.',
        createdAt: nowIso,
      });
    }

    if (explicitSlaDate instanceof Date) {
      newEntries.push({
        id: crypto.randomUUID(),
        type: 'SYSTEM',
        author: actor,
        visibility: 'INTERNAL',
        body: `Custom SLA deadline set to ${explicitSlaDate.toISOString()}.`,
        createdAt: nowIso,
      });
    }

    if (note) {
      newEntries.push({
        id: crypto.randomUUID(),
        type: noteVisibility === 'CUSTOMER' ? 'REPLY' : noteType,
        author: actor,
        visibility: noteVisibility,
        body: note,
        createdAt: nowIso,
      });
    }

    if (resolutionSummary) {
      newEntries.push({
        id: crypto.randomUUID(),
        type: 'STATUS_CHANGE',
        author: actor,
        visibility: 'INTERNAL',
        body: `Resolution (${(resolutionCode || 'FIXED_CONFIG').replaceAll('_', ' ')}): ${resolutionSummary}`,
        createdAt: nowIso,
      });
    }

    const nextStatus = status ?? ticket.status;
    let nextResolvedAt: Date | null | undefined;
    if (status) {
      if (!isActiveTicketStatus(nextStatus)) {
        nextResolvedAt = ticket.resolvedAt || now;
      } else if (ticket.resolvedAt) {
        nextResolvedAt = null;
      }
    }

    let nextSlaDueAt: Date | null | undefined = explicitSlaDate;
    if (nextSlaDueAt === undefined) {
      if (recalculateSla && priority) {
        nextSlaDueAt = new Date(computeDefaultSlaDueAt(priority, ticket.createdAt));
      } else if (!ticket.slaDueAt && priority) {
        nextSlaDueAt = new Date(computeDefaultSlaDueAt(priority, ticket.createdAt));
      }
    }

    const mergedWorklog = appendWorklogEntries(currentMeta, newEntries);
    const nextMeta: Record<string, unknown> = {
      ...currentMeta,
      ...(category ? { category } : {}),
      ...(resolutionCode ? { resolutionCode } : {}),
      ...(resolutionSummary ? { resolutionSummary } : {}),
      lastUpdatedBy: actor,
      lastUpdatedAt: nowIso,
      worklog: mergedWorklog,
    };

    const updated = await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: {
        ...(status ? { status } : {}),
        ...(nextResolvedAt !== undefined ? { resolvedAt: nextResolvedAt } : {}),
        ...(priority ? { priority } : {}),
        ...(assignee !== undefined ? { assignee } : {}),
        ...(nextSlaDueAt !== undefined ? { slaDueAt: nextSlaDueAt } : {}),
        metadata: nextMeta as any,
      },
      include: { organization: { select: { id: true, name: true, slug: true } } },
    });

    await recordSupportAudit({
      organizationId: ticket.organizationId,
      admin,
      action:
        status === 'RESOLVED' || status === 'CLOSED'
          ? 'SUPPORT_TICKET_RESOLVED'
          : 'SUPPORT_TICKET_UPDATED',
      ticketId: ticket.id,
      previousValue: {
        status: ticket.status,
        priority: ticket.priority,
        assignee: ticket.assignee,
      },
      newValue: {
        status: updated.status,
        priority: updated.priority,
        assignee: updated.assignee,
        ...(resolutionCode ? { resolutionCode } : {}),
      },
      request,
    });

    updatedTickets.push(serializeTicket(updated));
  }

  return NextResponse.json({
    ticket: updatedTickets[0],
    tickets: updatedTickets,
  });
}
