import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import {
  buildMapsNavigationUrl,
  isValidDispatchTransition,
  parseAppointmentDispatchNotes,
  redactDispatchForClient,
  serializeAppointmentDispatchNotes,
  verifyArrivalPin,
  type MobileDispatchState,
} from '@/lib/spa/mobile-dispatch';
import {
  extractSpaMobileDispatchConfig,
  extractSpaOperatingMode,
} from '@hotel-pms/types';

const DispatchActionSchema = z.object({
  action: z.enum(['EN_ROUTE', 'ARRIVED']),
  arrivalPin: z.string().trim().regex(/^\d{6}$/, 'Arrival PIN must be 6 digits').optional(),
});

async function loadAssignedAppointment(ctx: { organizationId: string; propertyId: string | null; therapistId: string }, appointmentId: string) {
  return prisma.spaAppointment.findFirst({
    where: {
      id: appointmentId,
      organizationId: ctx.organizationId,
      ...(ctx.propertyId ? { propertyId: ctx.propertyId } : {}),
      items: {
        some: {
          OR: [
            { therapistId: ctx.therapistId },
            { therapists: { some: { therapistId: ctx.therapistId } } },
          ],
        },
      },
    },
    select: {
      id: true,
      organizationId: true,
      propertyId: true,
      spaLocationId: true,
      appointmentNumber: true,
      customerName: true,
      customerPhone: true,
      deliveryMode: true,
      deliveryAddress: true,
      status: true,
      notes: true,
      spaLocation: {
        select: {
          deliveryFeeConfig: true,
        },
      },
    },
  });
}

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
  if (!authRes.ctx.therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account' }, { status: 403 });
  }

  try {
    const app = await loadAssignedAppointment(
      { ...authRes.ctx, therapistId: authRes.ctx.therapistId },
      id,
    );
    if (!app) {
      return NextResponse.json({ error: 'Appointment not found or not assigned to you' }, { status: 404 });
    }
    const { dispatch } = parseAppointmentDispatchNotes(app.notes);
    const operatingMode = extractSpaOperatingMode(app.spaLocation?.deliveryFeeConfig);
    const config = extractSpaMobileDispatchConfig(app.spaLocation?.deliveryFeeConfig);

    return NextResponse.json({
      appointmentId: app.id,
      appointmentNumber: app.appointmentNumber,
      operatingMode,
      deliveryMode: app.deliveryMode,
      customerName: app.customerName,
      customerPhone: app.customerPhone,
      deliveryAddress: app.deliveryAddress,
      mapsUrl: buildMapsNavigationUrl(app.deliveryAddress, dispatch?.landmark),
      emergencyDispatchContact: dispatch?.emergencyDispatchContact ?? config.emergencyDispatchContact ?? null,
      dispatch: redactDispatchForClient(dispatch),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load dispatch status');
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let body: z.infer<typeof DispatchActionSchema>;
  try {
    body = DispatchActionSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid dispatch action' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.appointments', action: 'update' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account' }, { status: 403 });
  }

  try {
    const app = await loadAssignedAppointment(
      { ...authRes.ctx, therapistId: authRes.ctx.therapistId },
      id,
    );
    if (!app) {
      return NextResponse.json({ error: 'Appointment not found or not assigned to you' }, { status: 404 });
    }

    if (['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(app.status)) {
      return NextResponse.json({ error: `Cannot update dispatch status for a ${app.status} appointment.` }, { status: 409 });
    }

    const config = extractSpaMobileDispatchConfig(app.spaLocation?.deliveryFeeConfig);
    const { dispatch: existing } = parseAppointmentDispatchNotes(app.notes);
    const current: MobileDispatchState = existing ?? {
      stage: 'SCHEDULED',
      requireArrivalPin: false,
      emergencyDispatchContact: config.emergencyDispatchContact ?? null,
    };

    if (!isValidDispatchTransition(current.stage, body.action)) {
      return NextResponse.json(
        { error: `Invalid dispatch transition from ${current.stage} to ${body.action}.` },
        { status: 409 },
      );
    }

    const nowIso = new Date().toISOString();
    const updated: MobileDispatchState = { ...current, stage: body.action };

    if (body.action === 'EN_ROUTE') {
      updated.enRouteAt = nowIso;
      updated.enRouteBy = authRes.ctx.userId;
    } else if (body.action === 'ARRIVED') {
      if (current.requireArrivalPin && current.pinHash) {
        if (!body.arrivalPin) {
          return NextResponse.json(
            { error: 'Arrival PIN is required from the customer before marking Arrived.' },
            { status: 400 },
          );
        }
        if (!verifyArrivalPin(body.arrivalPin, current.pinHash, app.id)) {
          return NextResponse.json(
            { error: 'Invalid arrival PIN. Please confirm the 6-digit code with the customer.' },
            { status: 403 },
          );
        }
        updated.pinVerifiedAt = nowIso;
        updated.pinVerifiedBy = authRes.ctx.userId;
      }
      updated.arrivedAt = nowIso;
      updated.arrivedBy = authRes.ctx.userId;
    }

    const nextNotes = serializeAppointmentDispatchNotes(app.notes, updated);

    await prisma.$transaction([
      prisma.spaAppointment.update({
        where: { id: app.id },
        data: { notes: nextNotes },
      }),
      prisma.auditLog.create({
        data: {
          organizationId: app.organizationId,
          propertyId: app.propertyId,
          userId: authRes.ctx.userId,
          userRole: 'SPA_THERAPIST',
          action: body.action === 'EN_ROUTE' ? 'SPA_MOBILE_DISPATCH_EN_ROUTE' : 'SPA_MOBILE_DISPATCH_ARRIVED',
          resource: 'SpaAppointment',
          resourceId: app.id,
          requestId: req.headers.get('x-request-id') || crypto.randomUUID(),
          newValue: {
            stage: updated.stage,
            appointmentNumber: app.appointmentNumber,
            therapistId: authRes.ctx.therapistId,
            pinVerified: Boolean(updated.pinVerifiedAt),
            timestamp: nowIso,
          },
        },
      }),
    ]);

    return NextResponse.json({
      appointmentId: app.id,
      dispatch: redactDispatchForClient(updated),
      mapsUrl: buildMapsNavigationUrl(app.deliveryAddress, updated.landmark),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update dispatch status');
  }
}
