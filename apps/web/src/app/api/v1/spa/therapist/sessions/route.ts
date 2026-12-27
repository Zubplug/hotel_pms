import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const filter = (searchParams.get('filter') || 'today').toLowerCase();
  const propertyId = searchParams.get('propertyId');

  const authRes = await authorizeTherapistApi({
    propertyId,
    permission: { resource: 'spa.therapist.sessions', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;

  const { ctx } = authRes;
  if (!ctx.therapistId) {
    return NextResponse.json({ linked: false, sessions: [] });
  }

  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(now);
  dayEnd.setHours(23, 59, 59, 999);

  const itemWhere: any = {
    OR: [
      { therapistId: ctx.therapistId },
      { therapists: { some: { therapistId: ctx.therapistId } } },
    ],
    appointment: {
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      ...(filter === 'active'
        ? {}
        : { status: { notIn: ['CANCELLED', 'NO_SHOW'] } }),
    },
    ...(filter === 'active'
      ? {
          session: {
            status: { in: ['IN_PROGRESS', 'PAUSED'] },
          },
        }
      : filter === 'today'
        ? {
            scheduledStart: { gte: dayStart, lte: dayEnd },
          }
        : {}),
  };

  try {
    const rows = await prisma.spaAppointmentItem.findMany({
      where: itemWhere,
      include: {
        appointment: {
          select: {
            id: true,
            appointmentNumber: true,
            status: true,
            customerName: true,
            customerType: true,
            roomNumberSnapshot: true,
            notes: true,
            consents: { select: { id: true, signedAt: true } },
          },
        },
        service: {
          select: {
            id: true,
            name: true,
            allowPause: true,
            category: { select: { name: true } },
          },
        },
        variant: { select: { name: true } },
        room: { select: { id: true, name: true } },
        session: {
          select: {
            id: true,
            status: true,
            startedAt: true,
            pausedAt: true,
            totalPausedSeconds: true,
            completedAt: true,
          },
        },
        steps: {
          orderBy: { sequence: 'asc' },
          select: { id: true, status: true },
        },
      },
      orderBy: { scheduledStart: 'asc' },
      take: 100,
    });

    const sessions = rows.map((row) => {
      const totalSteps = row.steps.length;
      const doneSteps = row.steps.filter((s) => s.status === 'COMPLETED').length;
      return {
        appointmentItemId: row.id,
        appointmentId: row.appointmentId,
        appointmentNumber: row.appointment.appointmentNumber,
        appointmentStatus: row.appointment.status,
        sessionId: row.session?.id ?? null,
        sessionStatus: row.session?.status ?? 'READY',
        startedAt: row.session?.startedAt?.toISOString() ?? null,
        pausedAt: row.session?.pausedAt?.toISOString() ?? null,
        totalPausedSeconds: Number(row.session?.totalPausedSeconds ?? 0),
        completedAt: row.session?.completedAt?.toISOString() ?? null,
        customerName: row.appointment.customerName,
        customerType: row.appointment.customerType,
        roomNumberSnapshot: row.appointment.roomNumberSnapshot,
        serviceName: row.serviceNameSnapshot || row.service?.name || 'Spa Treatment',
        serviceCategory: row.service?.category?.name ?? row.departmentSnapshot ?? null,
        variantName: row.variantNameSnapshot || row.variant?.name || null,
        allowPause: Boolean(row.service?.allowPause),
        scheduledStart: row.scheduledStart.toISOString(),
        scheduledEnd: row.scheduledEnd.toISOString(),
        durationMinutes: row.durationMinutes,
        roomName: row.room?.name ?? null,
        hasConsentSigned: row.appointment.consents.some((c) => Boolean(c.signedAt)),
        stepsTotal: totalSteps,
        stepsCompleted: doneSteps,
      };
    });

    return NextResponse.json({ linked: true, sessions });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load treatment sessions');
  }
}
