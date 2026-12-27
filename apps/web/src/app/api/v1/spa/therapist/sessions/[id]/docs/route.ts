import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi, isOwnedByTherapist } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const DocSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ASSESSMENT'),
    category: z.string().trim().min(2).max(40),
    answers: z.record(z.string(), z.string().max(1000)),
  }),
  z.object({
    kind: z.literal('INTERNAL_NOTE'),
    text: z.string().trim().min(2).max(1500),
  }),
  z.object({
    kind: z.literal('CUSTOMER_NOTE'),
    text: z.string().trim().min(2).max(1500),
  }),
  z.object({
    kind: z.literal('AFTERCARE'),
    text: z.string().trim().min(2).max(1500),
    recommendedProductNote: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal('INCIDENT'),
    severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
    category: z.string().trim().min(2).max(80),
    description: z.string().trim().min(5).max(1500),
    actionTaken: z.string().trim().max(1000).optional(),
  }),
]);

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let body: z.infer<typeof DocSchema>;
  try {
    body = DocSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid documentation payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.notes', action: 'create' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
    allowManagerOverride: true,
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  try {
    const session = await prisma.spaTreatmentSession.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        organizationId: true,
        propertyId: true,
        therapistId: true,
        recommendedProductNote: true,
        appointmentItem: {
          select: {
            therapistId: true,
            therapists: { select: { therapistId: true } },
            appointment: {
              select: {
                id: true,
                appointmentNumber: true,
                customerName: true,
              },
            },
          },
        },
      },
    });

    if (!session || session.organizationId !== ctx.organizationId || session.propertyId !== ctx.propertyId) {
      return NextResponse.json({ error: 'Treatment session not found' }, { status: 404 });
    }

    const assignedIds = [
      ...(session.appointmentItem.therapistId ? [session.appointmentItem.therapistId] : []),
      ...session.appointmentItem.therapists.map((t) => t.therapistId),
    ];
    if (
      !isOwnedByTherapist({
        resourceTherapistId: session.therapistId,
        assignedTherapistIds: assignedIds,
        callerTherapistId: ctx.therapistId,
        allowManagerOverride: true,
        isManagerOverride: ctx.isManagerOverride,
      })
    ) {
      return NextResponse.json({ error: 'Forbidden: you are not assigned to this session' }, { status: 403 });
    }

    if (
      (session.status === 'COMPLETED' || session.status === 'ABORTED') &&
      body.kind !== 'INCIDENT'
    ) {
      return NextResponse.json(
        { error: `This session is ${session.status.toLowerCase()}. Only incident reports can be added after finalization.` },
        { status: 409 },
      );
    }

    const nowIso = new Date().toISOString();
    const author = ctx.therapist?.displayName || 'Practitioner';
    const appointmentId = session.appointmentItem.appointment.id;

    let fieldKey = '';
    let labelSnapshot = '';
    let valuePayload: Record<string, unknown> = {};

    if (body.kind === 'ASSESSMENT') {
      fieldKey = `therapist_assessment:${session.id}`;
      labelSnapshot = `Assessment (${body.category})`;
      valuePayload = { category: body.category, answers: body.answers, updatedBy: author, updatedAt: nowIso };
    } else if (body.kind === 'INTERNAL_NOTE') {
      fieldKey = `therapist_internal_note:${session.id}`;
      labelSnapshot = 'Internal Practitioner Note';
      valuePayload = { text: body.text, visibility: 'INTERNAL', author, createdAt: nowIso };
    } else if (body.kind === 'CUSTOMER_NOTE') {
      fieldKey = `therapist_customer_note:${session.id}`;
      labelSnapshot = 'Customer-Visible Note';
      valuePayload = { text: body.text, visibility: 'CUSTOMER', author, createdAt: nowIso };
    } else if (body.kind === 'AFTERCARE') {
      fieldKey = `therapist_aftercare:${session.id}`;
      labelSnapshot = 'Aftercare Recommendation';
      valuePayload = {
        text: body.text,
        recommendedProductNote: body.recommendedProductNote || null,
        visibility: 'CUSTOMER',
        author,
        createdAt: nowIso,
      };
      if (body.recommendedProductNote && !session.recommendedProductNote) {
        await prisma.spaTreatmentSession.update({
          where: { id: session.id },
          data: { recommendedProductNote: body.recommendedProductNote },
        });
      }
    } else {
      fieldKey = `therapist_incident:${session.id}`;
      labelSnapshot = `Incident Report (${body.severity})`;
      valuePayload = {
        severity: body.severity,
        category: body.category,
        description: body.description,
        actionTaken: body.actionTaken || null,
        visibility: 'RESTRICTED_AUDIT',
        reportedBy: author,
        reportedByUserId: ctx.userId,
        reportedAt: nowIso,
      };
    }

    const entry = await prisma.spaAppointmentIntake.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        appointmentId,
        appointmentItemId: undefined,
        fieldKey,
        labelSnapshot,
        value: JSON.stringify(valuePayload),
        capturedBy: ctx.userId,
      },
    });

    // Notify Spa Managers immediately on Incident Reports (audit-visible, never overwrites notes)
    if (body.kind === 'INCIDENT') {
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
            subject: `Spa Incident (${body.severity}) — ${session.appointmentItem.appointment.appointmentNumber}`,
            body: `${author} reported ${body.category}: ${body.description.slice(0, 220)}`,
            status: 'sent',
            sentAt: new Date(),
            priority: body.severity === 'CRITICAL' || body.severity === 'HIGH' ? 'P1' : 'P2',
            category: 'OPERATIONS',
            action: `/spa/live`,
          })),
        });
      }
    }

    return NextResponse.json({
      ok: true,
      entry: {
        id: entry.id,
        label: entry.labelSnapshot,
        recordedAt: entry.capturedAt.toISOString(),
        ...valuePayload,
      },
    }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to save session documentation');
  }
}
