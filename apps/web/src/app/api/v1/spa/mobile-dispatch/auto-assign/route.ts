import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import {
  extractSpaMobileDispatchConfig,
  extractSpaOperatingMode,
  resolveTravelBufferMinutes,
} from '@hotel-pms/types';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { parseAppointmentDispatchNotes } from '@/lib/spa/mobile-dispatch';
import { selectBestMobileTherapists } from '@/lib/spa/mobile-auto-assign';

const AutoAssignSchema = z.object({
  appointmentId: z.string().uuid(),
});

/**
 * POST /api/v1/spa/mobile-dispatch/auto-assign
 * Automatically assigns the best eligible specialist to an unassigned Mobile Spa
 * appointment using zone matching, service qualification, travel-buffer availability,
 * and the property's configured autoAssignStrategy (LEAST_BUSY | HIGHEST_RATED).
 */
export async function POST(request: NextRequest) {
  const authRes = await authorizeSpaApi();
  if ('error' in authRes) return authRes.error;

  let body: z.infer<typeof AutoAssignSchema>;
  try {
    body = AutoAssignSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: 'Invalid auto-assign payload.' }, { status: 400 });
  }

  try {
    const appointment = await prisma.spaAppointment.findFirst({
      where: {
        id: body.appointmentId,
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
      },
      include: {
        spaLocation: { select: { id: true, deliveryFeeConfig: true } },
        items: {
          include: {
            service: { select: { id: true, requiredTherapists: true } },
            therapists: { select: { therapistId: true } },
          },
        },
      },
    });

    if (!appointment) {
      return NextResponse.json({ error: 'Appointment not found.' }, { status: 404 });
    }
    const primaryItem = appointment.items[0];
    if (!primaryItem) {
      return NextResponse.json({ error: 'Appointment has no service item to assign.' }, { status: 400 });
    }
    if (primaryItem.therapists.length > 0) {
      return NextResponse.json(
        { error: 'This appointment already has an assigned specialist.' },
        { status: 409 },
      );
    }

    const location = appointment.spaLocation;
    const operatingMode = extractSpaOperatingMode(location?.deliveryFeeConfig);
    const mobileConfig = extractSpaMobileDispatchConfig(location?.deliveryFeeConfig);
    const { dispatch: meta } = parseAppointmentDispatchNotes(appointment.notes);
    const bufferMinutes =
      meta?.travelBufferMinutes ??
      (operatingMode === 'MOBILE_ONLY'
        ? resolveTravelBufferMinutes(location?.deliveryFeeConfig, null)
        : 0);

    const startMs = appointment.scheduledStart.getTime();
    const bufferEndMs = appointment.scheduledEnd.getTime() + bufferMinutes * 60_000;

    const dayStart = new Date(appointment.scheduledStart);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(appointment.scheduledStart);
    dayEnd.setHours(23, 59, 59, 999);

    const [therapists, dayAppointments] = await Promise.all([
      prisma.spaTherapist.findMany({
        where: {
          organizationId: authRes.ctx.organizationId,
          propertyId: authRes.ctx.propertyId,
          spaLocationId: appointment.spaLocationId,
          isActive: true,
        },
        select: {
          id: true,
          displayName: true,
          isActive: true,
          assignedZoneIds: true,
          serviceCountry: true,
          serviceState: true,
          consultantRatingAvg: true,
          qualifiedServices: { select: { serviceId: true } },
        },
      }),
      prisma.spaAppointment.findMany({
        where: {
          spaLocationId: appointment.spaLocationId,
          id: { not: appointment.id },
          scheduledStart: { gte: dayStart, lte: dayEnd },
          status: { notIn: ['CANCELLED', 'NO_SHOW'] },
        },
        select: {
          scheduledStart: true,
          scheduledEnd: true,
          items: { select: { therapists: { select: { therapistId: true } } } },
        },
      }),
    ]);

    const dailyLoad = new Map<string, number>();
    const busyTherapists = new Set<string>();
    for (const appt of dayAppointments) {
      const aStart = appt.scheduledStart.getTime();
      const aEnd = appt.scheduledEnd.getTime() + bufferMinutes * 60_000;
      const overlaps = startMs < aEnd && aStart < bufferEndMs;
      const assignedIds = new Set(
        appt.items.flatMap((it) => it.therapists.map((th) => th.therapistId)),
      );
      for (const tid of assignedIds) {
        dailyLoad.set(tid, (dailyLoad.get(tid) ?? 0) + 1);
        if (overlaps) busyTherapists.add(tid);
      }
    }

    const selection = selectBestMobileTherapists({
      candidates: therapists.map((t) => ({
        id: t.id,
        displayName: t.displayName,
        isActive: t.isActive,
        assignedZoneIds: t.assignedZoneIds,
        serviceCountry: t.serviceCountry,
        serviceState: t.serviceState,
        qualifiedServiceIds: t.qualifiedServices.map((q) => q.serviceId),
        dailyBookingCount: dailyLoad.get(t.id) ?? 0,
        ratingAvg: Number(t.consultantRatingAvg ?? 0),
        isFreeForWindow: !busyTherapists.has(t.id),
      })),
      serviceId: primaryItem.service.id,
      zoneTarget: { zoneId: meta?.zoneId ?? null },
      requiredCount: primaryItem.service.requiredTherapists || 1,
      strategy: mobileConfig.autoAssignStrategy,
    });

    if (selection.therapistIds.length === 0) {
      return NextResponse.json(
        {
          assigned: false,
          reason: selection.reason,
          message:
            selection.reason === 'NO_ZONE_MATCH'
              ? 'No active specialist is assigned to this booking zone.'
              : selection.reason === 'NO_QUALIFIED_SPECIALIST'
                ? 'No specialist in this zone is qualified for the booked service.'
                : 'All eligible specialists in this zone are booked during this window.',
        },
        { status: 409 },
      );
    }

    await prisma.$transaction(async (tx) => {
      for (const therapistId of selection.therapistIds) {
        await tx.spaAppointmentItemTherapist.create({
          data: {
            appointmentItemId: primaryItem.id,
            therapistId,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          requestId: crypto.randomUUID(),
          organizationId: authRes.ctx.organizationId,
          userId: authRes.ctx.userId,
          action: 'SPA_MOBILE_AUTO_ASSIGNED',
          resource: 'SpaAppointment',
          resourceId: appointment.id,
          newValue: {
            therapistIds: selection.therapistIds,
            strategy: selection.strategy,
            zoneId: meta?.zoneId ?? null,
          },
        },
      });
    });

    const assignedNames = therapists
      .filter((t) => selection.therapistIds.includes(t.id))
      .map((t) => t.displayName);

    return NextResponse.json({
      assigned: true,
      therapistIds: selection.therapistIds,
      assignedNames,
      strategy: selection.strategy,
      reason: selection.reason,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to auto-assign specialist');
  }
}
