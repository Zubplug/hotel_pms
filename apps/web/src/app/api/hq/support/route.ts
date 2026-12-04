import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { requireHQAdmin } from '@/lib/auth/hq';

const statuses = new Set(['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED']);
const priorities = new Set(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

export async function GET() {
  await requireHQAdmin();
  const tickets = await prisma.supportTicket.findMany({
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { organization: { select: { id: true, name: true, slug: true } } },
  });
  return NextResponse.json({ tickets });
}

export async function PATCH(request: NextRequest) {
  const admin = await requireHQAdmin();
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  const status = typeof body?.status === 'string' ? body.status.toUpperCase() : undefined;
  const priority = typeof body?.priority === 'string' ? body.priority.toUpperCase() : undefined;
  const assignee = typeof body?.assignee === 'string' ? body.assignee.trim().slice(0, 160) : undefined;
  if (!id || (status && !statuses.has(status)) || (priority && !priorities.has(priority))) {
    return NextResponse.json({ error: 'Invalid support ticket update' }, { status: 400 });
  }

  const ticket = await prisma.supportTicket.findUnique({ where: { id } });
  if (!ticket) return NextResponse.json({ error: 'Support ticket not found' }, { status: 404 });

  const updated = await prisma.supportTicket.update({
    where: { id },
    data: {
      ...(status ? { status, ...(status === 'RESOLVED' || status === 'CLOSED' ? { resolvedAt: new Date() } : {}) } : {}),
      ...(priority ? { priority } : {}),
      ...(assignee !== undefined ? { assignee: assignee || null } : {}),
      metadata: {
        ...(ticket.metadata && typeof ticket.metadata === 'object' && !Array.isArray(ticket.metadata) ? ticket.metadata as Record<string, unknown> : {}),
        lastUpdatedBy: admin.email,
        lastUpdatedAt: new Date().toISOString(),
      },
    },
    include: { organization: { select: { id: true, name: true, slug: true } } },
  });
  return NextResponse.json({ ticket: updated });
}
