import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { createSpaAppointment, SpaBookingConflictError } from '@/lib/spa/appointment-service';

const createAppointmentSchema = z.object({
  id: z.string().uuid().optional(),
  spaLocationId: z.string().uuid(),
  source: z.enum(['WALK_IN', 'PHONE', 'FRONT_DESK', 'ONLINE']).default('WALK_IN'),
  customerType: z.enum(['HOTEL_GUEST', 'EXTERNAL']).default('EXTERNAL'),
  deliveryMode: z.enum(['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE']).default('IN_SPA'),
  deliveryAddress: z.string().trim().max(400).nullable().optional(),
  deliveryFee: z.coerce.number().min(0).nullable().optional(),
  guestId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  roomNumber: z.string().trim().max(32).nullable().optional(),
  customerName: z.string().trim().min(2).max(160),
  customerPhone: z.string().trim().max(40).nullable().optional(),
  customerEmail: z.string().trim().email().nullable().optional().or(z.literal('')),
  scheduledStart: z.string().datetime(),
  notes: z.string().trim().max(600).nullable().optional(),
  operationId: z.string().trim().max(120).nullable().optional(),
        items: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        sessionId: z.string().uuid().optional(),
        spaServiceId: z.string().uuid(),
        variantId: z.string().uuid().nullable().optional(),
        addonIds: z.array(z.string().uuid()).optional(),
        therapistId: z.string().uuid().nullable().optional(),
        therapistIds: z.array(z.string().uuid()).optional(),
        roomId: z.string().uuid().nullable().optional(),
        resourceId: z.string().uuid().nullable().optional(),
        equipmentId: z.string().uuid().nullable().optional(),
      }),
    )
    .min(1),
  intakes: z
    .array(
      z.object({
        appointmentItemId: z.string().uuid().nullable().optional(),
        fieldKey: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(160),
        value: z.string().max(2000).nullable().optional(),
      }),
    )
    .max(100)
    .optional(),
  consents: z
    .array(
      z.object({
        appointmentItemId: z.string().uuid().nullable().optional(),
        templateId: z.string().uuid().nullable().optional(),
        title: z.string().trim().min(1).max(160),
        body: z.string().max(8000),
        version: z.string().trim().min(1).max(20).optional(),
        signedName: z.string().max(160).nullable().optional(),
      }),
    )
    .max(40)
    .optional(),
});

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const spaLocationId = request.nextUrl.searchParams.get('spaLocationId');
  const dateParam = request.nextUrl.searchParams.get('date'); // YYYY-MM-DD

  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;

  let dayFilter: { gte: Date; lt: Date } | undefined;
  if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    const start = new Date(`${dateParam}T00:00:00.000Z`);
    const end = new Date(start.getTime() + 24 * 60 * 60_000);
    dayFilter = { gte: start, lt: end };
  }

  const appointments = await prisma.spaAppointment.findMany({
    where: {
      organizationId: ctx.organizationId,
      ...(ctx.propertyId ? { propertyId: ctx.propertyId } : {}),
      ...(spaLocationId ? { spaLocationId } : {}),
      ...(dayFilter ? { scheduledStart: dayFilter } : {}),
    },
    include: {
      items: {
        include: {
          service: {
            select: {
              id: true,
              name: true,
              code: true,
              department: true,
              serviceType: true,
              treatmentType: true,
              durationMinutes: true,
              bufferMinutes: true,
              allowPause: true,
              requiredTherapists: true,
              imageUrl: true,
              isConsultation: true,
              consultationChannels: true,
            },
          },
          therapist: { select: { id: true, displayName: true } },
          therapists: { include: { therapist: { select: { id: true, displayName: true } } }, orderBy: { role: 'asc' } },
          room: { select: { id: true, name: true, code: true, status: true } },
          equipment: { select: { id: true, name: true, serialCode: true, extraFee: true } },
          steps: { orderBy: { sequence: 'asc' } },
          session: true,
        },
        orderBy: { scheduledStart: 'asc' },
      },
      consultationRoom: { select: { id: true, channel: true, status: true, consultationTier: true } },
      posOrder: { select: { id: true, orderNumber: true, status: true, paymentStatus: true, total: true } },
      intakes: { orderBy: { createdAt: 'asc' } },
      consents: { orderBy: { createdAt: 'asc' } },
    },
    orderBy: [{ scheduledStart: 'asc' }],
  });

  return NextResponse.json({ appointments });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid appointment payload' }, { status: 400 });
    }

    const location = await prisma.spaLocation.findUnique({ where: { id: parsed.data.spaLocationId } });
    if (!location) return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: location.propertyId,
      permission: { resource: 'spa.appointments', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (location.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const appointment = await createSpaAppointment({
      id: parsed.data.id,
      organizationId: location.organizationId,
      propertyId: location.propertyId,
      spaLocationId: location.id,
      source: parsed.data.source,
      customerType: parsed.data.customerType,
      deliveryMode: parsed.data.deliveryMode,
      deliveryAddress: parsed.data.deliveryAddress ?? null,
      deliveryFee: parsed.data.deliveryFee ?? null,
      guestId: parsed.data.guestId ?? null,
      reservationId: parsed.data.reservationId ?? null,
      roomNumber: parsed.data.roomNumber ?? null,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone ?? null,
      customerEmail: parsed.data.customerEmail || null,
      scheduledStart: new Date(parsed.data.scheduledStart),
      notes: parsed.data.notes ?? null,
      operationId: parsed.data.operationId ?? null,
      createdBy: authResult.userId,
      items: parsed.data.items,
      intakes: parsed.data.intakes,
      consents: parsed.data.consents,
    });

    return NextResponse.json({ appointment }, { status: 201 });
  } catch (error) {
    if (error instanceof SpaBookingConflictError) {
      return NextResponse.json({ error: error.message, conflict: { resourceType: error.resourceType, resourceId: error.resourceId } }, { status: 409 });
    }
    return handleSpaApiError(error, 'Unable to create Spa appointment');
  }
}
