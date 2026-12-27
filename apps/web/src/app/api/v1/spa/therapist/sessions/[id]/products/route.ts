import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi, isOwnedByTherapist } from '@/lib/spa/therapist-auth';
import { adjustSpaStock } from '@/lib/spa/inventory-service';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const ProductUsageSchema = z.object({
  stockItemId: z.string().uuid(),
  quantity: z.number().positive().max(1000),
  note: z.string().trim().max(300).optional(),
  operationId: z.string().trim().max(120).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let body: z.infer<typeof ProductUsageSchema>;
  try {
    body = ProductUsageSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid product usage payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.products', action: 'record_usage' },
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
        spaLocationId: true,
        therapistId: true,
        appointmentItem: {
          select: {
            therapistId: true,
            therapists: { select: { therapistId: true } },
            appointment: {
              select: { id: true, appointmentNumber: true },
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

    if (session.status === 'COMPLETED' || session.status === 'ABORTED') {
      return NextResponse.json(
        { error: `Cannot record product usage on a ${session.status.toLowerCase()} treatment session.` },
        { status: 409 },
      );
    }

    const stockItem = await prisma.stockItem.findFirst({
      where: { id: body.stockItemId, propertyId: ctx.propertyId },
      select: { id: true, name: true, sku: true, baseUnit: true },
    });
    if (!stockItem) {
      return NextResponse.json({ error: 'Stock item not found for this property' }, { status: 404 });
    }

    // Reuse existing idempotent FEFO inventory service — no independent deduction logic
    await adjustSpaStock({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId: session.spaLocationId,
      stockItemId: stockItem.id,
      quantityDelta: -Math.abs(body.quantity),
      reason: 'OTHER',
      notes: `Treatment usage (${session.appointmentItem.appointment.appointmentNumber})${body.note ? ` — ${body.note}` : ''}`,
      operationId: body.operationId || undefined,
      actorId: ctx.userId,
    });

    const recordedAt = new Date().toISOString();
    const author = ctx.therapist?.displayName || 'Practitioner';
    const payload = {
      stockItemId: stockItem.id,
      productName: stockItem.name,
      sku: stockItem.sku,
      unit: stockItem.baseUnit,
      quantity: body.quantity,
      note: body.note || null,
      recordedBy: author,
      recordedAt,
    };

    const entry = await prisma.spaAppointmentIntake.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        appointmentId: session.appointmentItem.appointment.id,
        fieldKey: `therapist_product_usage:${session.id}`,
        labelSnapshot: `Product Used: ${stockItem.name}`,
        value: JSON.stringify(payload),
        capturedBy: ctx.userId,
      },
    });

    return NextResponse.json({
      ok: true,
      entry: { id: entry.id, label: entry.labelSnapshot, ...payload },
    }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to record product usage');
  }
}
