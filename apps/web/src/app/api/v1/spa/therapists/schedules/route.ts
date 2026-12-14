import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const SaveSchedulesSchema = z.object({
  therapistId: z.string().uuid(),
  shifts: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
        isWorking: z.boolean(),
      }),
    )
    .min(1)
    .max(7),
});

const CreateLeaveSchema = z.object({
  therapistId: z.string().uuid(),
  leaveType: z.enum(['ANNUAL', 'SICK', 'OFF', 'TRAINING']).default('OFF'),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  reason: z.string().trim().max(300).optional().nullable(),
});

export async function POST(req: NextRequest) {
  let body: z.infer<typeof SaveSchedulesSchema>;
  try {
    body = SaveSchedulesSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid shift payload' }, { status: 400 });
  }

  const therapist = await prisma.spaTherapist.findUnique({ where: { id: body.therapistId } });
  if (!therapist) return NextResponse.json({ error: 'Therapist not found' }, { status: 404 });

  const authRes = await authorizeSpaApi({
    propertyId: therapist.propertyId,
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (therapist.organizationId !== authRes.ctx.organizationId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const saved = await prisma.$transaction(async (tx) => {
      for (const s of body.shifts) {
        await tx.spaTherapistSchedule.upsert({
          where: { therapistId_dayOfWeek: { therapistId: therapist.id, dayOfWeek: s.dayOfWeek } },
          create: {
            organizationId: therapist.organizationId,
            propertyId: therapist.propertyId,
            spaLocationId: therapist.spaLocationId,
            therapistId: therapist.id,
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            isWorking: s.isWorking,
          },
          update: {
            startTime: s.startTime,
            endTime: s.endTime,
            isWorking: s.isWorking,
          },
        });
      }
      return tx.spaTherapistSchedule.findMany({
        where: { therapistId: therapist.id },
        orderBy: [{ dayOfWeek: 'asc' }],
      });
    });

    return NextResponse.json({ schedules: saved });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to save therapist shift roster');
  }
}

export async function PUT(req: NextRequest) {
  let body: z.infer<typeof CreateLeaveSchema>;
  try {
    body = CreateLeaveSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid leave payload' }, { status: 400 });
  }

  const therapist = await prisma.spaTherapist.findUnique({ where: { id: body.therapistId } });
  if (!therapist) return NextResponse.json({ error: 'Therapist not found' }, { status: 404 });

  const authRes = await authorizeSpaApi({
    propertyId: therapist.propertyId,
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (therapist.organizationId !== authRes.ctx.organizationId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const start = new Date(body.startsAt);
  const end = new Date(body.endsAt);
  if (end <= start) {
    return NextResponse.json({ error: 'Leave end time must be after start time' }, { status: 400 });
  }

  try {
    const leave = await prisma.spaTherapistLeave.create({
      data: {
        organizationId: therapist.organizationId,
        propertyId: therapist.propertyId,
        therapistId: therapist.id,
        leaveType: body.leaveType,
        startsAt: start,
        endsAt: end,
        reason: body.reason || null,
        status: 'APPROVED',
      },
    });
    return NextResponse.json({ leave }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to record therapist leave');
  }
}

export async function DELETE(req: NextRequest) {
  const leaveId = req.nextUrl.searchParams.get('id');
  if (!leaveId) return NextResponse.json({ error: 'Leave id is required' }, { status: 400 });

  const existing = await prisma.spaTherapistLeave.findUnique({ where: { id: leaveId } });
  if (!existing) return NextResponse.json({ error: 'Leave record not found' }, { status: 404 });

  const authRes = await authorizeSpaApi({
    propertyId: existing.propertyId,
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (existing.organizationId !== authRes.ctx.organizationId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await prisma.spaTherapistLeave.update({
    where: { id: existing.id },
    data: { status: 'CANCELLED' },
  });
  return NextResponse.json({ cancelled: true });
}
