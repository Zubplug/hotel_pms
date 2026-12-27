import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const LeaveRequestSchema = z.object({
  leaveType: z.enum(['ANNUAL', 'SICK', 'OFF', 'TRAINING']).default('OFF'),
  startsAt: z.string().min(10),
  endsAt: z.string().min(10),
  reason: z.string().trim().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.availability', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  if (!ctx.therapistId) {
    return NextResponse.json({ linked: false, workingHours: [], leaves: [] });
  }

  try {
    const [workingHours, leaves] = await Promise.all([
      prisma.spaTherapistSchedule.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          therapistId: ctx.therapistId,
        },
        orderBy: { dayOfWeek: 'asc' },
        select: { id: true, dayOfWeek: true, startTime: true, endTime: true, isWorking: true },
      }),
      prisma.spaTherapistLeave.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          therapistId: ctx.therapistId,
        },
        orderBy: { startsAt: 'desc' },
        take: 40,
        select: {
          id: true,
          leaveType: true,
          startsAt: true,
          endsAt: true,
          reason: true,
          status: true,
          createdAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      linked: true,
      workingHours,
      leaves: leaves.map((l) => ({
        ...l,
        startsAt: l.startsAt.toISOString(),
        endsAt: l.endsAt.toISOString(),
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load availability');
  }
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof LeaveRequestSchema>;
  try {
    body = LeaveRequestSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid leave request payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.availability', action: 'request' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
    requireLinkedProfile: true,
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  const startsAt = new Date(body.startsAt);
  const endsAt = new Date(body.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    return NextResponse.json({ error: 'End time must be after start time.' }, { status: 400 });
  }

  try {
    // Check for conflicting active appointments before accepting the request
    const conflicts = await prisma.spaAppointmentItem.count({
      where: {
        OR: [
          { therapistId: ctx.therapistId! },
          { therapists: { some: { therapistId: ctx.therapistId! } } },
        ],
        appointment: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'] },
        },
        scheduledStart: { lt: endsAt },
        scheduledEnd: { gt: startsAt },
      },
    });

    const leave = await prisma.spaTherapistLeave.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        therapistId: ctx.therapistId!,
        leaveType: body.leaveType,
        startsAt,
        endsAt,
        reason: [
          body.reason?.trim() || null,
          conflicts > 0 ? `(Conflict alert: ${conflicts} existing booking${conflicts === 1 ? '' : 's'} overlap)` : null,
        ]
          .filter(Boolean)
          .join(' ') || null,
        // Always PENDING — requires manager approval, never overrides existing schedule
        status: 'PENDING',
      },
    });

    const managers = await prisma.userRole.findMany({
      where: {
        role: {
          organizationId: ctx.organizationId,
          name: { in: ['SPA_MANAGER', 'GENERAL_MANAGER', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'] },
        },
        OR: [{ propertyId: ctx.propertyId }, { propertyId: null }],
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    if (managers.length > 0) {
      await prisma.notification.createMany({
        data: managers.map((m) => ({
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          recipientType: 'staff',
          recipientId: m.userId,
          channel: 'in_app',
          subject: `Leave Request — ${ctx.therapist?.displayName || 'Practitioner'}`,
          body: `${body.leaveType} request (${startsAt.toLocaleDateString()} – ${endsAt.toLocaleDateString()})${conflicts > 0 ? ` · ${conflicts} overlapping booking(s)` : ''}.`,
          status: 'sent',
          sentAt: new Date(),
          priority: conflicts > 0 ? 'P1' : 'P2',
          category: 'APPROVALS',
          action: '/spa/therapists',
        })),
      });
    }

    return NextResponse.json(
      {
        leave: {
          ...leave,
          startsAt: leave.startsAt.toISOString(),
          endsAt: leave.endsAt.toISOString(),
          createdAt: leave.createdAt.toISOString(),
        },
        conflictCount: conflicts,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleSpaApiError(error, 'Unable to submit time-off request');
  }
}
