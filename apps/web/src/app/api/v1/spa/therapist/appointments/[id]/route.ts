import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { getTherapistAppointmentDetail } from '@/lib/spa/therapist-portal-service';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const ActionSchema = z.object({
  action: z.enum(['CONFIRM_ASSIGNMENT', 'MARK_READY', 'REPORT_ISSUE', 'REQUEST_REASSIGNMENT']),
  note: z.string().trim().max(500).optional(),
});

const ACTION_LABELS: Record<z.infer<typeof ActionSchema>['action'], string> = {
  CONFIRM_ASSIGNMENT: 'Assignment Confirmed',
  MARK_READY: 'Marked Ready for Treatment',
  REPORT_ISSUE: 'Issue Reported',
  REQUEST_REASSIGNMENT: 'Reassignment Requested',
};

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.appointments', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const detail = await getTherapistAppointmentDetail(authRes.ctx, id);
    if (!detail) {
      return NextResponse.json({ error: 'Appointment not found or not assigned to you' }, { status: 404 });
    }
    return NextResponse.json({ appointment: detail });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load appointment details');
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let body: z.infer<typeof ActionSchema>;
  try {
    body = ActionSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid practitioner action' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.appointments', action: 'update' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
    requireLinkedProfile: true,
  });
  if ('error' in authRes) return authRes.error;

  try {
    const owned = await prisma.spaAppointment.findFirst({
      where: {
        id,
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        items: {
          some: {
            OR: [
              { therapistId: authRes.ctx.therapistId! },
              { therapists: { some: { therapistId: authRes.ctx.therapistId! } } },
            ],
          },
        },
      },
      select: { id: true, appointmentNumber: true, status: true },
    });

    if (!owned) {
      return NextResponse.json({ error: 'Appointment not found or not assigned to you' }, { status: 404 });
    }

    if (
      (body.action === 'REPORT_ISSUE' || body.action === 'REQUEST_REASSIGNMENT') &&
      !body.note?.trim()
    ) {
      return NextResponse.json(
        { error: 'Please include a short note explaining the issue or reassignment request.' },
        { status: 400 },
      );
    }

    const label = ACTION_LABELS[body.action];
    const valueText = [
      authRes.ctx.therapist?.displayName ? `By ${authRes.ctx.therapist.displayName}` : null,
      body.note?.trim() || null,
    ]
      .filter(Boolean)
      .join(' — ');

    const entry = await prisma.spaAppointmentIntake.create({
      data: {
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        appointmentId: owned.id,
        fieldKey: `therapist_action:${body.action.toLowerCase()}`,
        labelSnapshot: label,
        value: valueText || label,
        capturedBy: authRes.ctx.userId,
      },
    });

    return NextResponse.json({
      ok: true,
      action: body.action,
      entry: {
        id: entry.id,
        action: entry.labelSnapshot,
        detail: entry.value,
        recordedAt: entry.capturedAt.toISOString(),
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to record practitioner action');
  }
}
