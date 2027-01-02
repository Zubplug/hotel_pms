import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const UpdateRequestSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']),
  assignee: z.string().trim().max(120).optional().nullable(),
  staffNote: z.string().trim().max(1000).optional().nullable(),
  appointmentId: z.string().uuid().optional().nullable(),
});

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const authRes = await authorizeSpaApi({
    propertyId: sp.get('propertyId') || undefined,
    permission: { resource: 'spa.appointments', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  const statusFilter = sp.get('status') || undefined;
  const locationId = sp.get('locationId') || undefined;
  const search = sp.get('search')?.trim().toLowerCase() || '';

  try {
    const tickets = await prisma.supportTicket.findMany({
      where: {
        organizationId: ctx.organizationId,
        number: { startsWith: 'CONS-' },
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
    });

    const requests = tickets
      .filter((t) => {
        const meta = (t.metadata as Record<string, unknown> | null) ?? {};
        if (meta.source !== 'SPA_CONSULTATION_REQUEST') return false;
        if (meta.propertyId && String(meta.propertyId) !== ctx.propertyId) return false;
        if (locationId && meta.spaLocationId && String(meta.spaLocationId) !== locationId) return false;
        if (search) {
          const hay = [
            t.number,
            t.subject,
            t.requesterEmail,
            meta.customerName,
            meta.customerPhone,
            meta.topic,
            meta.preferredSpecialistName,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .map((t) => {
        const meta = (t.metadata as Record<string, unknown> | null) ?? {};
        return {
          id: t.id,
          number: t.number,
          subject: t.subject,
          description: t.description,
          status: t.status,
          priority: t.priority,
          requesterEmail: t.requesterEmail,
          assignee: t.assignee,
          resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
          customerName: meta.customerName ? String(meta.customerName) : null,
          customerPhone: meta.customerPhone ? String(meta.customerPhone) : null,
          channel: meta.channel ? String(meta.channel) : 'VIDEO',
          channelLabel: meta.channelLabel ? String(meta.channelLabel) : null,
          topic: meta.topic ? String(meta.topic) : null,
          preferredSpecialistId: meta.preferredSpecialistId ? String(meta.preferredSpecialistId) : null,
          preferredSpecialistName: meta.preferredSpecialistName ? String(meta.preferredSpecialistName) : null,
          preferredDate: meta.preferredDate ? String(meta.preferredDate) : null,
          preferredTimeWindow: meta.preferredTimeWindow ? String(meta.preferredTimeWindow) : null,
          timeWindowLabel: meta.timeWindowLabel ? String(meta.timeWindowLabel) : null,
          spaLocationId: meta.spaLocationId ? String(meta.spaLocationId) : null,
          spaLocationName: meta.spaLocationName ? String(meta.spaLocationName) : null,
          staffNote: meta.staffNote ? String(meta.staffNote) : null,
          suggestedServiceId: meta.suggestedServiceId ? String(meta.suggestedServiceId) : null,
          suggestedServiceName: meta.suggestedServiceName ? String(meta.suggestedServiceName) : null,
          quotedPrice: Number(meta.quotedPrice ?? 0) || 0,
          quotedDurationMinutes: meta.quotedDurationMinutes != null ? Number(meta.quotedDurationMinutes) : null,
          currency: meta.currency ? String(meta.currency) : 'NGN',
          appointmentId: meta.appointmentId ? String(meta.appointmentId) : null,
        };
      });

    return NextResponse.json({ requests });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load consultation requests');
  }
}

export async function PATCH(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const authRes = await authorizeSpaApi({
    propertyId: sp.get('propertyId') || undefined,
    permission: { resource: 'spa.appointments', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  try {
    const body = UpdateRequestSchema.parse(await req.json());
    const existing = await prisma.supportTicket.findFirst({
      where: {
        id: body.id,
        organizationId: ctx.organizationId,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Consultation request not found' }, { status: 404 });
    }
    const existingMeta = (existing.metadata as Record<string, unknown> | null) ?? {};
    if (existingMeta.source !== 'SPA_CONSULTATION_REQUEST') {
      return NextResponse.json({ error: 'Ticket is not a spa consultation request' }, { status: 400 });
    }
    if (existingMeta.propertyId && String(existingMeta.propertyId) !== ctx.propertyId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const updatedMeta = {
      ...existingMeta,
      ...(body.staffNote !== undefined ? { staffNote: body.staffNote } : {}),
      ...(body.appointmentId !== undefined ? { appointmentId: body.appointmentId } : {}),
      lastUpdatedAt: new Date().toISOString(),
    };

    const updated = await prisma.supportTicket.update({
      where: { id: existing.id },
      data: {
        status: body.status,
        ...(body.assignee !== undefined ? { assignee: body.assignee } : {}),
        resolvedAt:
          body.status === 'RESOLVED' || body.status === 'CLOSED'
            ? existing.resolvedAt ?? new Date()
            : null,
        metadata: updatedMeta,
      },
    });

    if (ctx.propertyId) {
      await prisma.auditLog.create({
        data: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          userId: authRes.userId,
          requestId: `spa_consult_req_${updated.id}_${Date.now()}`,
          action: body.appointmentId ? 'SPA_CONSULTATION_REQUEST_SCHEDULED' : 'SPA_CONSULTATION_REQUEST_UPDATED',
          resource: 'SupportTicket',
          resourceId: updated.id,
          newValue: {
            number: updated.number,
            previousStatus: existing.status,
            status: updated.status,
            appointmentId: updatedMeta.appointmentId ?? null,
          } as any,
        },
      }).catch(() => {});
    }

    return NextResponse.json({
      request: {
        id: updated.id,
        number: updated.number,
        status: updated.status,
        assignee: updated.assignee,
        staffNote: updatedMeta.staffNote ? String(updatedMeta.staffNote) : null,
        appointmentId: updatedMeta.appointmentId ? String(updatedMeta.appointmentId) : null,
        resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message || 'Invalid input' }, { status: 400 });
    }
    return handleSpaApiError(error, 'Failed to update consultation request');
  }
}
