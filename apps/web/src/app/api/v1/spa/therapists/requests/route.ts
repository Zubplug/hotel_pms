import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;
  if (!ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    const [leaves, intakeAlerts] = await Promise.all([
      prisma.spaTherapistLeave.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          status: { in: ['PENDING', 'APPROVED', 'REJECTED'] },
        },
        include: {
          therapist: {
            select: {
              id: true,
              displayName: true,
              spaLocation: { select: { name: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 100,
      }),
      prisma.spaAppointmentIntake.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          OR: [
            { fieldKey: { startsWith: 'therapist_incident:' } },
            { fieldKey: 'therapist_action:request_reassignment' },
            { fieldKey: 'therapist_action:report_issue' },
          ],
        },
        include: {
          appointment: {
            select: {
              id: true,
              appointmentNumber: true,
              customerName: true,
              status: true,
              scheduledStart: true,
            },
          },
        },
        orderBy: { capturedAt: 'desc' },
        take: 100,
      }),
    ]);

    const incidents = intakeAlerts
      .filter((i) => i.fieldKey.startsWith('therapist_incident:'))
      .map((i) => {
        let meta: Record<string, unknown> = {};
        try {
          if (i.value) meta = JSON.parse(i.value);
        } catch {
          meta = { description: i.value };
        }
        return {
          id: i.id,
          appointmentId: i.appointment.id,
          appointmentNumber: i.appointment.appointmentNumber,
          customerName: i.appointment.customerName,
          label: i.labelSnapshot,
          severity: String(meta.severity || 'MEDIUM'),
          category: String(meta.category || 'Incident'),
          description: String(meta.description || i.value || ''),
          actionTaken: meta.actionTaken ? String(meta.actionTaken) : null,
          reportedBy: meta.reportedBy ? String(meta.reportedBy) : 'Practitioner',
          recordedAt: i.capturedAt.toISOString(),
        };
      });

    const operationalRequests = intakeAlerts
      .filter((i) => !i.fieldKey.startsWith('therapist_incident:'))
      .map((i) => ({
        id: i.id,
        type: i.fieldKey.endsWith('request_reassignment') ? 'REASSIGNMENT' : 'ISSUE',
        label: i.labelSnapshot,
        detail: i.value || '',
        appointmentId: i.appointment.id,
        appointmentNumber: i.appointment.appointmentNumber,
        appointmentStatus: i.appointment.status,
        customerName: i.appointment.customerName,
        scheduledStart: i.appointment.scheduledStart.toISOString(),
        recordedAt: i.capturedAt.toISOString(),
      }));

    return NextResponse.json({
      leaves: leaves.map((l) => ({
        id: l.id,
        therapistId: l.therapistId,
        therapistName: l.therapist.displayName,
        locationName: l.therapist.spaLocation?.name ?? null,
        leaveType: l.leaveType,
        startsAt: l.startsAt.toISOString(),
        endsAt: l.endsAt.toISOString(),
        reason: l.reason,
        status: l.status,
        createdAt: l.createdAt.toISOString(),
      })),
      incidents,
      operationalRequests,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load therapist requests');
  }
}
