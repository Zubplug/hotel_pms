import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi, isOwnedByTherapist } from '@/lib/spa/therapist-auth';
import { getAssessmentTemplate } from '@/lib/spa/therapist-assessments';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.sessions', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
    allowManagerOverride: true,
  });
  if ('error' in authRes) return authRes.error;

  const { ctx } = authRes;

  try {
    const session = await prisma.spaTreatmentSession.findUnique({
      where: { id },
      include: {
        spaLocation: { select: { id: true, name: true, warehouseId: true } },
        room: { select: { id: true, name: true } },
        appointmentItem: {
          include: {
            therapists: { select: { therapistId: true } },
            service: {
              select: {
                id: true,
                name: true,
                description: true,
                allowPause: true,
                category: { select: { name: true } },
              },
            },
            variant: { select: { name: true } },
            steps: {
              orderBy: { sequence: 'asc' },
              select: { id: true, sequence: true, nameSnapshot: true, status: true, durationMinutes: true },
            },
            appointment: {
              include: {
                guest: { select: { vipLevel: true, preferences: true } },
                intakes: { orderBy: { capturedAt: 'asc' } },
                consents: {
                  orderBy: { createdAt: 'asc' },
                  select: { id: true, titleSnapshot: true, version: true, signedName: true, signedAt: true },
                },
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

    const item = session.appointmentItem;
    const app = item.appointment;
    const serviceName = item.serviceNameSnapshot || item.service?.name || 'Spa Treatment';
    const serviceCategory = item.service?.category?.name ?? item.departmentSnapshot ?? null;
    const template = getAssessmentTemplate(serviceCategory, item.departmentSnapshot, serviceName);

    // Strictly separate Option A documentation streams from SpaAppointmentIntake
    const allIntakes = app.intakes;
    const assessmentKey = `therapist_assessment:${session.id}`;
    const internalNoteKey = `therapist_internal_note:${session.id}`;
    const customerNoteKey = `therapist_customer_note:${session.id}`;
    const aftercareKey = `therapist_aftercare:${session.id}`;
    const incidentKey = `therapist_incident:${session.id}`;
    const productKey = `therapist_product_usage:${session.id}`;

    const assessmentRow = allIntakes.filter((i) => i.fieldKey === assessmentKey).at(-1) ?? null;
    let assessmentAnswers: Record<string, string> = {};
    if (assessmentRow?.value) {
      try {
        const parsed = JSON.parse(assessmentRow.value);
        if (parsed && typeof parsed.answers === 'object') assessmentAnswers = parsed.answers;
      } catch {
        // leave empty
      }
    }

    const parseJsonList = (rows: typeof allIntakes) =>
      rows.map((r) => {
        let meta: Record<string, unknown> = {};
        if (r.value) {
          try {
            const p = JSON.parse(r.value);
            if (p && typeof p === 'object') meta = p as Record<string, unknown>;
          } catch {
            meta = { text: r.value };
          }
        }
        return {
          id: r.id,
          label: r.labelSnapshot,
          recordedAt: r.capturedAt.toISOString(),
          ...meta,
        };
      });

    const allergies = allIntakes
      .filter((i) => /allerg|contra|medical|sensitiv|pregnan/i.test(`${i.fieldKey} ${i.labelSnapshot}`))
      .filter((i) => !i.fieldKey.startsWith('therapist_'))
      .map((i) => ({ id: i.id, label: i.labelSnapshot, value: i.value }));

    // Fetch available Spa stock items for product/consumable usage dropdown (zero duplication)
    const availableProducts = session.spaLocation.warehouseId
      ? await prisma.stockItem.findMany({
          where: {
            propertyId: ctx.propertyId,
            warehouseId: session.spaLocation.warehouseId,
            isActive: true,
          },
          select: {
            id: true,
            name: true,
            sku: true,
            baseUnit: true,
            quantityOnHand: true,
          },
          orderBy: { name: 'asc' },
          take: 150,
        })
      : [];

    return NextResponse.json({
      session: {
        id: session.id,
        status: session.status,
        startedAt: session.startedAt?.toISOString() ?? null,
        pausedAt: session.pausedAt?.toISOString() ?? null,
        totalPausedSeconds: session.totalPausedSeconds,
        completedAt: session.completedAt?.toISOString() ?? null,
        therapistNotes: session.therapistNotes,
        recommendedProductNote: session.recommendedProductNote,
        appointmentId: app.id,
        appointmentNumber: app.appointmentNumber,
        appointmentStatus: app.status,
        customerName: app.customerName,
        customerType: app.customerType,
        vipLevel: app.guest?.vipLevel ?? null,
        roomName: session.room?.name ?? null,
        locationName: session.spaLocation.name,
        hasWarehouse: Boolean(session.spaLocation.warehouseId),
        serviceName,
        serviceCategory,
        serviceDescription: item.service?.description ?? null,
        variantName: item.variantNameSnapshot || item.variant?.name || null,
        durationMinutes: item.durationMinutes,
        allowPause: Boolean(item.service?.allowPause),
        scheduledStart: item.scheduledStart.toISOString(),
        scheduledEnd: item.scheduledEnd.toISOString(),
        steps: item.steps.map((s) => ({
          id: s.id,
          sequence: s.sequence,
          name: s.nameSnapshot,
          status: s.status,
          durationMinutes: s.durationMinutes,
        })),
        allergies,
        consents: app.consents.map((c) => ({
          id: c.id,
          title: c.titleSnapshot,
          version: c.version,
          signedName: c.signedName,
          signedAt: c.signedAt?.toISOString() ?? null,
        })),
        assessmentTemplate: template,
        assessment: {
          answers: assessmentAnswers,
          updatedAt: assessmentRow?.capturedAt?.toISOString() ?? null,
        },
        internalNotes: parseJsonList(allIntakes.filter((i) => i.fieldKey === internalNoteKey)),
        customerNotes: parseJsonList(allIntakes.filter((i) => i.fieldKey === customerNoteKey)),
        aftercare: parseJsonList(allIntakes.filter((i) => i.fieldKey === aftercareKey)),
        incidents: parseJsonList(allIntakes.filter((i) => i.fieldKey === incidentKey)),
        productUsage: parseJsonList(allIntakes.filter((i) => i.fieldKey === productKey)),
      },
      availableProducts: availableProducts.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        unit: p.baseUnit,
        quantityOnHand: Number(p.quantityOnHand),
      })),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load treatment session');
  }
}
