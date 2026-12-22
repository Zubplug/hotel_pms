import prisma, { Prisma } from '@hotel-pms/db';
import { deductSpaSessionConsumablesInTx } from '@/lib/spa/inventory-service';
import { accrueSpaSessionCommissionInTx } from '@/lib/spa/commission-service';
import { resolveDeliverySurcharge, type DeliveryFeeConfigMap } from '@/lib/spa/phase2-types';

export type BookingWindow = {
  startsAt: Date;
  bufferEndsAt: Date;
};

export function windowsOverlap(a: BookingWindow, b: BookingWindow): boolean {
  return a.startsAt.getTime() < b.bufferEndsAt.getTime() && a.bufferEndsAt.getTime() > b.startsAt.getTime();
}

export class SpaBookingConflictError extends Error {
  constructor(
    public readonly resourceType: 'THERAPIST' | 'ROOM' | 'EQUIPMENT',
    public readonly resourceId: string,
    message: string,
  ) {
    super(message);
    this.name = 'SpaBookingConflictError';
  }
}

export type CreateAppointmentInput = {
  id?: string;
  organizationId: string;
  propertyId: string;
  spaLocationId: string;
  source?: 'WALK_IN' | 'PHONE' | 'FRONT_DESK' | 'ONLINE';
  customerType?: 'HOTEL_GUEST' | 'EXTERNAL';
  deliveryMode?: 'IN_SPA' | 'HOTEL_ROOM' | 'HOME_SERVICE' | 'OFFICE_SERVICE';
  deliveryAddress?: string | null;
  deliveryFee?: number | null;
  guestId?: string | null;
  reservationId?: string | null;
  roomNumber?: string | null;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  scheduledStart: Date;
  notes?: string | null;
  operationId?: string | null;
  deviceId?: string | null;
  createdBy?: string | null;
  items: Array<{
    id?: string;
    sessionId?: string;
    spaServiceId: string;
    therapistId?: string | null;
    therapistIds?: string[] | null;
    roomId?: string | null;
    equipmentId?: string | null;
  }>;
};

function generateAppointmentNumber(start: Date): string {
  const y = start.getUTCFullYear();
  const m = String(start.getUTCMonth() + 1).padStart(2, '0');
  const d = String(start.getUTCDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `SPA-${y}${m}${d}-${rand}`;
}

export async function createSpaAppointment(input: CreateAppointmentInput) {
  if (!input.items.length) {
    throw new Error('At least one treatment is required');
  }

  if (input.operationId) {
    const existing = await prisma.spaAppointment.findUnique({
      where: { operationId: input.operationId },
      include: {
        items: {
          include: {
            service: true,
            therapist: true,
            room: true,
            session: true,
          },
        },
      },
    });
    if (existing) return existing;
  }

  return prisma.$transaction(async (tx) => {
    // Serialize bookings at the SpaLocation level to prevent concurrent double-booking.
    await tx.$queryRaw`SELECT id FROM "SpaLocation" WHERE id = ${input.spaLocationId}::uuid FOR UPDATE`;

    const location = await tx.spaLocation.findFirst({
      where: {
        id: input.spaLocationId,
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        isActive: true,
      },
      include: { property: { select: { propertyType: true } } },
    });
    if (!location) {
      throw new Error('Active Spa location not found for this property');
    }

    const serviceIds = Array.from(new Set(input.items.map((item) => item.spaServiceId)));
    const services = await tx.spaService.findMany({
      where: { id: { in: serviceIds }, spaLocationId: location.id, isActive: true },
    });
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    let resolvedGuestId = input.guestId ?? null;
    let resolvedReservationId: string | null = null;
    let resolvedRoomId: string | null = null;
    let resolvedFolioId: string | null = null;
    let resolvedCustomerName = input.customerName.trim();
    let resolvedCustomerPhone = input.customerPhone?.trim() || null;
    let resolvedCustomerEmail = input.customerEmail?.trim() || null;
    let resolvedRoomNumberSnapshot = input.roomNumber?.trim() || null;
    let customerType: 'HOTEL_GUEST' | 'EXTERNAL' = input.customerType ?? 'EXTERNAL';

    if (customerType === 'HOTEL_GUEST') {
      if (location.property.propertyType === 'STANDALONE_SPA') {
        throw new Error('Room charging and hotel guest lookup are disabled on Standalone Spa accounts');
      }
      const reservation = await tx.reservation.findFirst({
        where: {
          propertyId: input.propertyId,
          status: 'CHECKED_IN',
          ...(input.reservationId
            ? { id: input.reservationId }
            : resolvedRoomNumberSnapshot
              ? { reservationRooms: { some: { room: { number: resolvedRoomNumberSnapshot } } } }
              : {}),
        },
        include: {
          primaryGuest: true,
          reservationRooms: { include: { room: { select: { id: true, number: true } } }, take: 1 },
          folios: { where: { status: 'OPEN', type: 'ROOM' }, take: 1 },
        },
      });
      if (!reservation) {
        throw new Error('No checked-in hotel reservation found for the selected room');
      }
      resolvedReservationId = reservation.id;
      resolvedGuestId = reservation.primaryGuestId;
      resolvedRoomId = reservation.reservationRooms[0]?.room?.id ?? null;
      resolvedRoomNumberSnapshot = reservation.reservationRooms[0]?.room?.number ?? resolvedRoomNumberSnapshot;
      resolvedFolioId = reservation.folios[0]?.id ?? null;
      resolvedCustomerName = `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim();
      resolvedCustomerPhone = reservation.primaryGuest.phone ?? resolvedCustomerPhone;
      resolvedCustomerEmail = reservation.primaryGuest.email ?? resolvedCustomerEmail;
    } else if (!resolvedGuestId) {
      const nameParts = resolvedCustomerName.split(/\s+/);
      const firstName = nameParts[0] || resolvedCustomerName;
      const lastName = nameParts.slice(1).join(' ') || 'Guest';

      const existingGuest = resolvedCustomerPhone || resolvedCustomerEmail
        ? await tx.guest.findFirst({
            where: {
              propertyId: input.propertyId,
              deletedAt: null,
              OR: [
                ...(resolvedCustomerPhone ? [{ phone: resolvedCustomerPhone }] : []),
                ...(resolvedCustomerEmail ? [{ email: resolvedCustomerEmail }] : []),
              ],
            },
            select: { id: true },
          })
        : null;

      if (existingGuest) {
        resolvedGuestId = existingGuest.id;
      } else {
        const guest = await tx.guest.create({
          data: {
            organizationId: input.organizationId,
            propertyId: input.propertyId,
            firstName,
            lastName,
            phone: resolvedCustomerPhone,
            email: resolvedCustomerEmail,
          },
          select: { id: true },
        });
        resolvedGuestId = guest.id;
      }
    }

    let cursorStart = new Date(input.scheduledStart);
    const deliveryMode = (input.deliveryMode || 'IN_SPA').toUpperCase() as
      | 'IN_SPA'
      | 'HOTEL_ROOM'
      | 'HOME_SERVICE'
      | 'OFFICE_SERVICE';
    const deliveryAddress = input.deliveryAddress?.trim() || null;
    if ((deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE') && !deliveryAddress) {
      throw new Error('Delivery address is required for Home Service and Office Service appointments');
    }

    const firstService = serviceMap.get(input.items[0].spaServiceId);
    const computedDeliveryFee =
      input.deliveryFee !== undefined && input.deliveryFee !== null
        ? Math.max(0, Number(input.deliveryFee))
        : resolveDeliverySurcharge({
            deliveryMode,
            serviceSurcharges: (firstService?.deliverySurcharges as DeliveryFeeConfigMap | null) ?? null,
            locationFeeConfig: (location.deliveryFeeConfig as DeliveryFeeConfigMap | null) ?? null,
          });

    const preparedItems: Array<{
      id?: string;
      sessionId?: string;
      spaServiceId: string;
      therapistId: string | null;
      therapistIds: string[];
      roomId: string | null;
      equipmentId: string | null;
      equipmentFee: Prisma.Decimal;
      scheduledStart: Date;
      scheduledEnd: Date;
      bufferEndsAt: Date;
      durationMinutes: number;
      bufferMinutes: number;
      unitPrice: Prisma.Decimal;
      taxRate: Prisma.Decimal;
    }> = [];

    for (const item of input.items) {
      const service = serviceMap.get(item.spaServiceId);
      if (!service) {
        throw new Error(`Treatment service ${item.spaServiceId} is inactive or missing`);
      }

      const supportedModes = service.supportedDeliveryModes?.length
        ? service.supportedDeliveryModes
        : ['IN_SPA'];
      if (!supportedModes.includes(deliveryMode)) {
        throw new Error(`${service.name} does not support ${deliveryMode.replace('_', ' ')} delivery mode`);
      }

      const itemStart = new Date(cursorStart);
      const itemEnd = new Date(itemStart.getTime() + service.durationMinutes * 60_000);
      const bufferMinutes = service.bufferMinutes ?? location.defaultTurnaroundMinutes;
      const bufferEndsAt = new Date(itemEnd.getTime() + bufferMinutes * 60_000);

      const assignedTherapistIds = Array.from(
        new Set(
          [
            ...(item.therapistIds ?? []),
            ...(item.therapistId ? [item.therapistId] : []),
          ].filter((id): id is string => Boolean(id && id.trim())),
        ),
      );
      const requiredCount = Math.max(1, Number(service.requiredTherapists ?? 1));
      if (assignedTherapistIds.length > 0 && assignedTherapistIds.length < requiredCount) {
        throw new Error(`${service.name} requires ${requiredCount} therapists/practitioners`);
      }

      for (const tid of assignedTherapistIds) {
        const therapist = await tx.spaTherapist.findFirst({
          where: { id: tid, spaLocationId: location.id, isActive: true },
          select: { id: true, displayName: true },
        });
        if (!therapist) throw new Error('Selected therapist is inactive or does not belong to this Spa');

        const therapistOverlap = await tx.spaResourceBooking.findFirst({
          where: {
            spaLocationId: location.id,
            therapistId: therapist.id,
            status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] },
            startsAt: { lt: bufferEndsAt },
            bufferEndsAt: { gt: itemStart },
          },
          select: { id: true, startsAt: true, endsAt: true },
        });
        if (therapistOverlap) {
          throw new SpaBookingConflictError(
            'THERAPIST',
            therapist.id,
            `${therapist.displayName} is already booked during this time window`,
          );
        }
      }

      const primaryTherapistId = assignedTherapistIds[0] ?? null;
      const effectiveRoomId = deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE' ? null : (item.roomId ?? null);

      if (effectiveRoomId) {
        const room = await tx.spaRoom.findFirst({
          where: { id: effectiveRoomId, spaLocationId: location.id, isActive: true },
          select: { id: true, name: true, status: true },
        });
        if (!room) throw new Error('Selected treatment room is inactive or does not belong to this Spa');
        if (room.status === 'MAINTENANCE') {
          throw new SpaBookingConflictError('ROOM', room.id, `${room.name} is currently under maintenance`);
        }

        const roomOverlap = await tx.spaResourceBooking.findFirst({
          where: {
            spaLocationId: location.id,
            roomId: room.id,
            status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] },
            startsAt: { lt: bufferEndsAt },
            bufferEndsAt: { gt: itemStart },
          },
          select: { id: true },
        });
        if (roomOverlap) {
          throw new SpaBookingConflictError(
            'ROOM',
            room.id,
            `${room.name} is already allocated (including turnaround time) during this slot`,
          );
        }
      }

      let equipmentFee = new Prisma.Decimal(0);
      if (item.equipmentId) {
        const eq = await tx.spaEquipment.findFirst({
          where: { id: item.equipmentId, spaLocationId: location.id, isActive: true },
          select: { id: true, name: true, status: true, quantity: true, extraFee: true },
        });
        if (!eq) throw new Error('Selected equipment is inactive or does not belong to this Spa');
        if (eq.status === 'MAINTENANCE' || eq.status === 'RETIRED') {
          throw new SpaBookingConflictError('EQUIPMENT', eq.id, `${eq.name} is currently unavailable (${eq.status})`);
        }
        const eqOverlapCount = await tx.spaResourceBooking.count({
          where: {
            spaLocationId: location.id,
            equipmentId: eq.id,
            status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] },
            startsAt: { lt: bufferEndsAt },
            bufferEndsAt: { gt: itemStart },
          },
        });
        if (eqOverlapCount >= Math.max(1, eq.quantity || 1)) {
          throw new SpaBookingConflictError(
            'EQUIPMENT',
            eq.id,
            `All ${eq.quantity || 1} unit(s) of ${eq.name} are already allocated for this time window`,
          );
        }
        equipmentFee = new Prisma.Decimal(Number(eq.extraFee ?? 0));
      }

      preparedItems.push({
        id: item.id,
        sessionId: item.sessionId,
        spaServiceId: service.id,
        therapistId: primaryTherapistId,
        therapistIds: assignedTherapistIds,
        roomId: effectiveRoomId,
        equipmentId: item.equipmentId ?? null,
        equipmentFee,
        scheduledStart: itemStart,
        scheduledEnd: itemEnd,
        bufferEndsAt,
        durationMinutes: service.durationMinutes,
        bufferMinutes,
        unitPrice: service.price,
        taxRate: service.taxRate,
      });

      cursorStart = itemEnd;
    }

    const overallStart = preparedItems[0].scheduledStart;
    const overallEnd = preparedItems[preparedItems.length - 1].scheduledEnd;

    const appointment = await tx.spaAppointment.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        spaLocationId: location.id,
        appointmentNumber: generateAppointmentNumber(overallStart),
        source: input.source ?? 'WALK_IN',
        customerType,
        deliveryMode,
        deliveryAddress,
        deliveryFee: computedDeliveryFee,
        guestId: resolvedGuestId,
        reservationId: resolvedReservationId,
        roomId: resolvedRoomId,
        folioId: resolvedFolioId,
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        customerEmail: resolvedCustomerEmail,
        roomNumberSnapshot: resolvedRoomNumberSnapshot,
        scheduledStart: overallStart,
        scheduledEnd: overallEnd,
        status: 'CONFIRMED',
        notes: input.notes?.trim() || null,
        operationId: input.operationId ?? null,
        deviceId: input.deviceId ?? null,
        createdBy: input.createdBy ?? null,
      },
    });

    for (const prep of preparedItems) {
      const appItem = await tx.spaAppointmentItem.create({
        data: {
          ...(prep.id ? { id: prep.id } : {}),
          appointmentId: appointment.id,
          spaServiceId: prep.spaServiceId,
          therapistId: prep.therapistId,
          roomId: prep.roomId,
          equipmentId: prep.equipmentId,
          scheduledStart: prep.scheduledStart,
          scheduledEnd: prep.scheduledEnd,
          durationMinutes: prep.durationMinutes,
          bufferMinutes: prep.bufferMinutes,
          unitPrice: prep.unitPrice,
          equipmentFee: prep.equipmentFee,
          taxRate: prep.taxRate,
          status: 'CONFIRMED',
        },
      });

      if (prep.therapistIds.length > 0) {
        const share = Number((1 / prep.therapistIds.length).toFixed(4));
        for (let idx = 0; idx < prep.therapistIds.length; idx += 1) {
          const tid = prep.therapistIds[idx];
          await tx.spaAppointmentItemTherapist.create({
            data: {
              appointmentItemId: appItem.id,
              therapistId: tid,
              role: idx === 0 ? 'PRIMARY' : 'CO_THERAPIST',
              commissionShare: share,
            },
          });
        }
      }

      const svc = await tx.spaService.findUnique({ where: { id: prep.spaServiceId }, select: { isConsultation: true, consultationChannels: true } });
      const isConsultation = svc?.isConsultation === true;

      if (!isConsultation) {
        await tx.spaTreatmentSession.create({
          data: {
            ...(prep.sessionId ? { id: prep.sessionId } : {}),
            appointmentItemId: appItem.id,
            organizationId: input.organizationId,
            propertyId: input.propertyId,
            spaLocationId: location.id,
            therapistId: prep.therapistId,
            roomId: prep.roomId,
            status: 'READY',
          },
        });
      } else {
        const consultantId = prep.therapistId || prep.therapistIds?.[0];
        if (consultantId) {
          const channel = (svc?.consultationChannels && svc.consultationChannels.length > 0) ? svc.consultationChannels[0] : 'CHAT';
          await tx.spaConsultationRoom.create({
            data: {
              organizationId: input.organizationId,
              propertyId: input.propertyId,
              spaLocationId: location.id,
              appointmentId: appointment.id,
              appointmentItemId: appItem.id,
              consultantId,
              channel,
              status: 'SCHEDULED',
              scheduledStart: prep.scheduledStart,
              scheduledEnd: prep.scheduledEnd,
            },
          });
        }
      }

      if (prep.therapistIds.length > 0) {
        for (let idx = 0; idx < prep.therapistIds.length; idx += 1) {
          await tx.spaResourceBooking.create({
            data: {
              organizationId: input.organizationId,
              propertyId: input.propertyId,
              spaLocationId: location.id,
              appointmentId: appointment.id,
              appointmentItemId: appItem.id,
              therapistId: prep.therapistIds[idx],
              roomId: idx === 0 ? prep.roomId : null,
              equipmentId: idx === 0 ? prep.equipmentId : null,
              startsAt: prep.scheduledStart,
              endsAt: prep.scheduledEnd,
              bufferEndsAt: prep.bufferEndsAt,
              status: 'CONFIRMED',
            },
          });
        }
      } else if (prep.roomId || prep.equipmentId) {
        await tx.spaResourceBooking.create({
          data: {
            organizationId: input.organizationId,
            propertyId: input.propertyId,
            spaLocationId: location.id,
            appointmentId: appointment.id,
            appointmentItemId: appItem.id,
            therapistId: null,
            roomId: prep.roomId,
            equipmentId: prep.equipmentId,
            startsAt: prep.scheduledStart,
            endsAt: prep.scheduledEnd,
            bufferEndsAt: prep.bufferEndsAt,
            status: 'CONFIRMED',
          },
        });
      }
    }

    return tx.spaAppointment.findUniqueOrThrow({
      where: { id: appointment.id },
      include: {
        items: {
          include: {
            service: true,
            therapist: true,
            therapists: { include: { therapist: true }, orderBy: { role: 'asc' } },
            room: true,
            equipment: true,
            session: true,
          },
        },
      },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function updateSpaAppointmentStatus(params: {
  appointmentId: string;
  organizationId: string;
  action: 'CHECK_IN' | 'CANCEL' | 'NO_SHOW';
  reason?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.spaAppointment.findFirst({
      where: { id: params.appointmentId, organizationId: params.organizationId },
      include: { items: true },
    });
    if (!existing) throw new Error('Appointment not found');

    const now = new Date();
    if (params.action === 'CHECK_IN') {
      if (!['PENDING', 'CONFIRMED'].includes(existing.status)) {
        throw new Error(`Cannot check in an appointment in ${existing.status} state`);
      }
      await tx.spaAppointment.update({
        where: { id: existing.id },
        data: { status: 'CHECKED_IN', checkedInAt: now },
      });
      await tx.spaAppointmentItem.updateMany({
        where: { appointmentId: existing.id, status: 'CONFIRMED' },
        data: { status: 'CHECKED_IN' },
      });
      await tx.spaResourceBooking.updateMany({
        where: { appointmentId: existing.id, status: { in: ['HELD', 'CONFIRMED'] } },
        data: { status: 'IN_USE' },
      });
      const roomIds = Array.from(new Set(existing.items.map((i) => i.roomId).filter(Boolean) as string[]));
      if (roomIds.length) {
        await tx.spaRoom.updateMany({
          where: { id: { in: roomIds }, status: { in: ['AVAILABLE', 'CLEANING'] } },
          data: { status: 'OCCUPIED' },
        });
      }
    } else {
      if (['COMPLETED', 'CANCELLED'].includes(existing.status)) {
        throw new Error(`Cannot mark ${params.action} on a ${existing.status} appointment`);
      }
      const nextStatus = params.action === 'NO_SHOW' ? 'NO_SHOW' : 'CANCELLED';
      await tx.spaAppointment.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          cancelledAt: now,
          cancelReason: params.reason?.trim() || nextStatus,
        },
      });
      await tx.spaAppointmentItem.updateMany({
        where: { appointmentId: existing.id },
        data: { status: 'CANCELLED' },
      });
      await tx.spaTreatmentSession.updateMany({
        where: { appointmentItem: { appointmentId: existing.id }, status: { in: ['READY', 'PAUSED'] } },
        data: { status: 'ABORTED' },
      });
      await tx.spaResourceBooking.updateMany({
        where: { appointmentId: existing.id, status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] } },
        data: { status: 'CANCELLED' },
      });
    }

    return tx.spaAppointment.findUniqueOrThrow({
      where: { id: existing.id },
      include: {
        items: { include: { service: true, therapist: true, room: true, session: true } },
      },
    });
  });
}

export async function transitionSpaTreatmentSession(params: {
  sessionId: string;
  organizationId: string;
  action: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE';
  therapistNotes?: string | null;
  recommendedProductNote?: string | null;
  operationId?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const session = await tx.spaTreatmentSession.findFirst({
      where: { id: params.sessionId, organizationId: params.organizationId },
      include: {
        appointmentItem: {
          include: {
            service: { select: { id: true, allowPause: true, price: true, taxRate: true, taxTreatment: true } },
            therapists: { select: { therapistId: true, commissionShare: true } },
            appointment: { select: { id: true, status: true, propertyId: true } },
          },
        },
        spaLocation: { select: { warehouseId: true } },
      },
    });
    if (!session) throw new Error('Treatment session not found');

    const now = new Date();
    let nextStatus = session.status;
    let startedAt = session.startedAt;
    let pausedAt = session.pausedAt;
    let totalPausedSeconds = session.totalPausedSeconds;
    let completedAt = session.completedAt;

    let consumablesDeductedAt = session.consumablesDeductedAt;
    let consumableCostTotal = Number(session.consumableCostTotal ?? 0);
    let commissionCalculatedAt = session.commissionCalculatedAt;

    if (params.action === 'START') {
      if (session.status !== 'READY') {
        throw new Error(`Cannot start session in ${session.status} state`);
      }
      nextStatus = 'IN_PROGRESS';
      startedAt = session.startedAt ?? now;
      if (session.roomId) {
        await tx.spaRoom.updateMany({
          where: { id: session.roomId },
          data: { status: 'OCCUPIED' },
        });
      }
      await tx.spaResourceBooking.updateMany({
        where: { appointmentItemId: session.appointmentItemId, status: { in: ['HELD', 'CONFIRMED'] } },
        data: { status: 'IN_USE' },
      });
      await tx.spaAppointmentItem.update({
        where: { id: session.appointmentItemId },
        data: { status: 'IN_PROGRESS' },
      });
      await tx.spaAppointment.update({
        where: { id: session.appointmentItem.appointmentId },
        data: { status: 'IN_PROGRESS', checkedInAt: session.appointmentItem.appointment.status === 'CONFIRMED' ? now : undefined },
      });
    } else if (params.action === 'PAUSE') {
      if (!session.appointmentItem.service.allowPause) {
        throw new Error('Pausing is disabled for this treatment');
      }
      if (session.status !== 'IN_PROGRESS') {
        throw new Error(`Cannot pause session in ${session.status} state`);
      }
      nextStatus = 'PAUSED';
      pausedAt = now;
      await tx.spaAppointmentItem.update({
        where: { id: session.appointmentItemId },
        data: { status: 'PAUSED' },
      });
    } else if (params.action === 'RESUME') {
      if (session.status !== 'PAUSED') {
        throw new Error(`Cannot resume session in ${session.status} state`);
      }
      const deltaSeconds = session.pausedAt
        ? Math.max(0, Math.round((now.getTime() - session.pausedAt.getTime()) / 1000))
        : 0;
      totalPausedSeconds += deltaSeconds;
      pausedAt = null;
      nextStatus = 'IN_PROGRESS';
      await tx.spaAppointmentItem.update({
        where: { id: session.appointmentItemId },
        data: { status: 'IN_PROGRESS' },
      });
    } else if (params.action === 'COMPLETE') {
      if (!['IN_PROGRESS', 'PAUSED'].includes(session.status)) {
        throw new Error(`Cannot complete session in ${session.status} state`);
      }
      if (session.status === 'PAUSED' && session.pausedAt) {
        totalPausedSeconds += Math.max(0, Math.round((now.getTime() - session.pausedAt.getTime()) / 1000));
        pausedAt = null;
      }
      nextStatus = 'COMPLETED';
      completedAt = now;

      await tx.spaAppointmentItem.update({
        where: { id: session.appointmentItemId },
        data: { status: 'COMPLETED' },
      });
      await tx.spaResourceBooking.updateMany({
        where: { appointmentItemId: session.appointmentItemId, status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] } },
        data: { status: 'RELEASED' },
      });
      if (session.roomId) {
        await tx.spaRoom.updateMany({
          where: { id: session.roomId },
          data: { status: 'CLEANING' },
        });
      }

      const remainingOpen = await tx.spaAppointmentItem.count({
        where: {
          appointmentId: session.appointmentItem.appointmentId,
          status: { notIn: ['COMPLETED', 'CANCELLED'] },
        },
      });
      if (remainingOpen === 0) {
        await tx.spaAppointment.update({
          where: { id: session.appointmentItem.appointmentId },
          data: { status: 'COMPLETED', completedAt: now },
        });
      }

      const deducted = await deductSpaSessionConsumablesInTx(tx, {
        sessionId: session.id,
        spaServiceId: session.appointmentItem.spaServiceId,
        propertyId: session.appointmentItem.appointment.propertyId,
        warehouseId: session.spaLocation?.warehouseId ?? null,
      });
      if (deducted.deductedCount > 0 || !consumablesDeductedAt) {
        consumablesDeductedAt = now;
        consumableCostTotal = deducted.totalCost;
      }

      const assignedPractitioners =
        session.appointmentItem.therapists && session.appointmentItem.therapists.length > 0
          ? session.appointmentItem.therapists.map((t) => ({
              therapistId: t.therapistId,
              commissionShare: Number(t.commissionShare ?? 1),
            }))
          : session.therapistId
            ? [{ therapistId: session.therapistId, commissionShare: 1 }]
            : [];

      if (!commissionCalculatedAt && assignedPractitioners.length > 0) {
        await accrueSpaSessionCommissionInTx(tx, {
          sessionId: session.id,
          organizationId: session.organizationId,
          propertyId: session.appointmentItem.appointment.propertyId,
          spaLocationId: session.spaLocationId,
          therapistId: session.therapistId,
          practitioners: assignedPractitioners,
          spaServiceId: session.appointmentItem.spaServiceId,
          servicePrice: Number(session.appointmentItem.unitPrice ?? session.appointmentItem.service.price ?? 0),
          taxRate: Number(session.appointmentItem.taxRate ?? session.appointmentItem.service.taxRate ?? 0),
          taxTreatment: session.appointmentItem.service.taxTreatment,
        });
        commissionCalculatedAt = now;
      }
    }

    return tx.spaTreatmentSession.update({
      where: { id: session.id },
      data: {
        status: nextStatus,
        startedAt,
        pausedAt,
        totalPausedSeconds,
        completedAt,
        consumablesDeductedAt,
        consumableCostTotal,
        commissionCalculatedAt,
        ...(params.therapistNotes !== undefined ? { therapistNotes: params.therapistNotes } : {}),
        ...(params.recommendedProductNote !== undefined ? { recommendedProductNote: params.recommendedProductNote } : {}),
        ...(params.operationId ? { operationId: params.operationId } : {}),
      },
      include: {
        appointmentItem: { include: { service: true, appointment: true } },
        therapist: true,
        room: true,
      },
    });
  });
}
