import prisma, { Prisma } from '@hotel-pms/db';
import { deductSpaSessionConsumablesInTx } from '@/lib/spa/inventory-service';
import { accrueSpaSessionCommissionInTx } from '@/lib/spa/commission-service';
import { resolveDeliverySurcharge, type DeliveryFeeConfigMap } from '@/lib/spa/phase2-types';
import crypto from 'crypto';
import {
  buildSpaStepTimeline,
  extractTherapistDispatchZones,
  extractSpaMobileDispatchConfig,
  extractSpaOperatingMode,
  matchSpaDeliveryZone,
  resolveMobileTravelFee,
  resolveSpaVariantUnitPrice,
  resolveTravelBufferMinutes,
  selectSpaResourceRequirements,
  selectSpaStepsForSelection,
  type SpaStepTimelineEntry,
} from '@hotel-pms/types';
import {
  generateArrivalPin,
  hashArrivalPin,
  parseAppointmentDispatchNotes,
  serializeAppointmentDispatchNotes,
} from '@/lib/spa/mobile-dispatch';

export type BookingWindow = {
  startsAt: Date;
  bufferEndsAt: Date;
};

export function windowsOverlap(a: BookingWindow, b: BookingWindow): boolean {
  return a.startsAt.getTime() < b.bufferEndsAt.getTime() && a.bufferEndsAt.getTime() > b.startsAt.getTime();
}

export class SpaBookingConflictError extends Error {
  constructor(
    public readonly resourceType: 'THERAPIST' | 'ROOM' | 'EQUIPMENT' | 'RESOURCE',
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
  source?: 'WALK_IN' | 'PHONE' | 'FRONT_DESK' | 'ONLINE' | string;
  customerType?: 'HOTEL_GUEST' | 'EXTERNAL';
  deliveryMode?: 'IN_SPA' | 'HOTEL_ROOM' | 'HOME_SERVICE' | 'OFFICE_SERVICE';
  deliveryAddress?: string | null;
  deliveryZoneId?: string | null;
  landmark?: string | null;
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
  intakes?: Array<{
    appointmentItemId?: string | null;
    fieldKey: string;
    label: string;
    value?: string | null;
  }>;
  consents?: Array<{
    appointmentItemId?: string | null;
    templateId?: string | null;
    title: string;
    body: string;
    version?: string | null;
    signedName?: string | null;
  }>;
  items: Array<{
    id?: string;
    sessionId?: string;
    spaServiceId: string;
    variantId?: string | null;
    addonIds?: string[] | null;
    therapistId?: string | null;
    therapistIds?: string[] | null;
    roomId?: string | null;
    resourceId?: string | null;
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

    const [variants, addonLinks, resourceRequirements, serviceSteps] = await Promise.all([
      tx.spaServiceVariant.findMany({
        where: { spaServiceId: { in: serviceIds }, spaLocationId: location.id, isActive: true },
      }),
      tx.spaServiceAddonLink.findMany({
        where: { spaServiceId: { in: serviceIds }, addon: { isActive: true } },
        include: { addon: true },
      }),
      tx.spaServiceResourceRequirement.findMany({
        where: { spaServiceId: { in: serviceIds }, spaLocationId: location.id },
      }),
      tx.spaServiceStep.findMany({
        where: { spaServiceId: { in: serviceIds }, spaLocationId: location.id, isActive: true },
        orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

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
    } else {
      if (resolvedGuestId) {
        const guestExists = await tx.guest.findFirst({
          where: { id: resolvedGuestId, deletedAt: null },
          select: { id: true },
        });
        if (!guestExists) {
          resolvedGuestId = null;
        }
      }
      if (!resolvedGuestId) {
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
    }

    let cursorStart = new Date(input.scheduledStart);
    const deliveryMode = (input.deliveryMode || 'IN_SPA').toUpperCase() as
      | 'IN_SPA'
      | 'HOTEL_ROOM'
      | 'HOME_SERVICE'
      | 'OFFICE_SERVICE';
    const deliveryAddress = input.deliveryAddress?.trim() || null;
    const landmark = input.landmark?.trim() || null;
    const operatingMode = extractSpaOperatingMode(location.deliveryFeeConfig);
    const isMobileOnly = operatingMode === 'MOBILE_ONLY';
    const mobileDispatchConfig = extractSpaMobileDispatchConfig(location.deliveryFeeConfig);

    if (isMobileOnly && deliveryMode === 'IN_SPA') {
      throw new Error('This Mobile Spa only supports off-site dispatch (Home Service, Office Service, or Hotel Room).');
    }
    if ((deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE') && !deliveryAddress) {
      throw new Error('Delivery address is required for Home Service and Office Service appointments');
    }
    if (isMobileOnly) {
      if (!resolvedCustomerPhone?.trim()) {
        throw new Error('Customer phone number is required for Mobile Spa bookings.');
      }
      if (!deliveryAddress) {
        throw new Error('Customer address is required for Mobile Spa bookings.');
      }
      if (!landmark) {
        throw new Error('A landmark is required for Mobile Spa bookings so therapists can locate the client.');
      }
    }

    const configuredZones = extractTherapistDispatchZones(location.deliveryFeeConfig);
    const activeZones = configuredZones.filter((z) => z.isActive !== false);
    const zoneMatch =
      deliveryMode !== 'IN_SPA' && deliveryAddress && activeZones.length > 0
        ? matchSpaDeliveryZone(activeZones, deliveryAddress, input.deliveryZoneId)
        : { zone: null, matches: [], autoMatched: false };

    if (isMobileOnly && mobileDispatchConfig.coverageMode === 'ZONES' && activeZones.length > 0 && !zoneMatch.zone) {
      throw new Error('This address is outside the configured Mobile Spa service coverage zones.');
    }

    const travelBufferMinutes =
      isMobileOnly || (deliveryMode !== 'IN_SPA' && zoneMatch.zone)
        ? resolveTravelBufferMinutes(location.deliveryFeeConfig, zoneMatch.zone)
        : 0;

    const firstService = serviceMap.get(input.items[0].spaServiceId);
    const baseDeliverySurcharge = resolveDeliverySurcharge({
      deliveryMode,
      serviceSurcharges: (firstService?.deliverySurcharges as DeliveryFeeConfigMap | null) ?? null,
      locationFeeConfig: (location.deliveryFeeConfig as DeliveryFeeConfigMap | null) ?? null,
    });
    const computedDeliveryFee =
      input.deliveryFee !== undefined && input.deliveryFee !== null
        ? Math.max(0, Number(input.deliveryFee))
        : isMobileOnly
          ? resolveMobileTravelFee({
              config: location.deliveryFeeConfig,
              zone: zoneMatch.zone,
              baseSurcharge: baseDeliverySurcharge,
            })
          : baseDeliverySurcharge + (zoneMatch.zone ? Number(zoneMatch.zone.deliveryFee || 0) : 0);

    const preparedItems: Array<{
      id?: string;
      sessionId?: string;
      spaServiceId: string;
      therapistId: string | null;
      therapistIds: string[];
      roomId: string | null;
      resourceId: string | null;
      equipmentId: string | null;
      equipmentFee: Prisma.Decimal;
      scheduledStart: Date;
      scheduledEnd: Date;
      bufferEndsAt: Date;
      durationMinutes: number;
      bufferMinutes: number;
      unitPrice: Prisma.Decimal;
      taxRate: Prisma.Decimal;
      variantId: string | null;
      serviceName: string;
      serviceCode: string;
      department: string;
      serviceType: string;
      variantName: string | null;
      variantCode: string | null;
      addonsSnapshot: Array<{ id: string; name: string; code: string; durationMinutes: number; price: number }>;
      serviceBasePrice: Prisma.Decimal;
      addonsTotal: Prisma.Decimal;
      taxTreatment: string;
      hasExplicitSteps: boolean;
      steps: SpaStepTimelineEntry[];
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

      const selectedVariant = item.variantId
        ? variants.find((v) => v.id === item.variantId && v.spaServiceId === service.id)
        : variants.find((v) => v.spaServiceId === service.id && v.isDefault) ?? null;
      if (item.variantId && !selectedVariant) {
        throw new Error(`Selected variant is inactive or does not belong to ${service.name}`);
      }

      const allowedLinks = addonLinks.filter(
        (link) =>
          link.spaServiceId === service.id &&
          (link.variantId === null || link.variantId === selectedVariant?.id),
      );
      const requestedAddonIds = Array.from(new Set((item.addonIds ?? []).filter((id): id is string => Boolean(id))));
      const selectedAddons = requestedAddonIds.map((addonId) => {
        const link = allowedLinks.find((l) => l.addonId === addonId);
        if (!link) {
          throw new Error(`Selected add-on is not available for ${service.name}`);
        }
        return link.addon;
      });
      const addonsTotal = selectedAddons.reduce((sum, addon) => sum + Number(addon.price), 0);
      const addonDurationMinutes = selectedAddons.reduce((sum, addon) => sum + Number(addon.durationMinutes || 0), 0);
      const addonBufferMinutes = selectedAddons.reduce((sum, addon) => sum + Number(addon.bufferMinutes || 0), 0);

      const selectedSteps = selectSpaStepsForSelection(
        serviceSteps.filter((step) => step.spaServiceId === service.id),
        { variantId: selectedVariant?.id ?? null },
      );
      const explicitStepMinutes = selectedSteps.reduce(
        (sum, step) => sum + Math.max(0, Number(step.durationMinutes || 0)),
        0,
      );
      const hasExplicitSteps = explicitStepMinutes > 0;
      const baseDurationMinutes = hasExplicitSteps
        ? explicitStepMinutes
        : (selectedVariant?.durationMinutes ?? service.durationMinutes);
      const totalDurationMinutes = baseDurationMinutes + addonDurationMinutes;
      const itemStart = new Date(cursorStart);
      const itemEnd = new Date(itemStart.getTime() + totalDurationMinutes * 60_000);
      const bufferMinutes =
        (selectedVariant?.bufferMinutes ?? service.bufferMinutes ?? location.defaultTurnaroundMinutes) + addonBufferMinutes;
      const bufferEndsAt = new Date(itemEnd.getTime() + bufferMinutes * 60_000);
      const stepTimeline = hasExplicitSteps
        ? buildSpaStepTimeline({
            steps: selectedSteps,
            variantId: selectedVariant?.id ?? null,
            start: itemStart,
            fallbackName: service.name,
            fallbackDurationMinutes: totalDurationMinutes,
          })
        : buildSpaStepTimeline({
            steps: [],
            start: itemStart,
            fallbackName: service.name,
            fallbackDurationMinutes: totalDurationMinutes,
          });
      const therapistStepWindows = hasExplicitSteps
        ? stepTimeline.filter((step) => step.holdsTherapist)
        : [];

      const basePrice = new Prisma.Decimal(
        resolveSpaVariantUnitPrice(Number(service.price), selectedVariant ? Number(selectedVariant.price) : null),
      );
      const addonsTotalDecimal = new Prisma.Decimal(addonsTotal);
      const finalUnitPrice = basePrice.plus(addonsTotalDecimal);
      const effectiveTaxRate = new Prisma.Decimal(selectedVariant?.taxRate ?? service.taxRate);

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

        if (hasExplicitSteps) {
          for (let wIdx = 0; wIdx < therapistStepWindows.length; wIdx += 1) {
            const win = therapistStepWindows[wIdx];
            const winStart = new Date(win.scheduledStart);
            const winEnd = new Date(win.scheduledEnd);
            const winBufferEnd = wIdx === therapistStepWindows.length - 1 ? bufferEndsAt : winEnd;
            const therapistOverlap = await tx.spaResourceBooking.findFirst({
              where: {
                spaLocationId: location.id,
                therapistId: therapist.id,
                status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] },
                startsAt: { lt: winBufferEnd },
                bufferEndsAt: { gt: winStart },
              },
              select: { id: true },
            });
            if (therapistOverlap) {
              throw new SpaBookingConflictError(
                'THERAPIST',
                therapist.id,
                `${therapist.displayName} is already booked during the ${win.name} step`,
              );
            }
          }
        } else {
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
      }

      const primaryTherapistId = assignedTherapistIds[0] ?? null;
      const isOffSiteDelivery = deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE';
      let effectiveRoomId = isOffSiteDelivery ? null : (item.roomId ?? null);
      let effectiveResourceId: string | null = null;
      type ResourceRow = { id: string; name: string; status: string; legacyRoomId: string | null; kind: string };
      let chosenResource: ResourceRow | null = null;
      const selectedRequirements = isOffSiteDelivery
        ? []
        : selectSpaResourceRequirements(
            resourceRequirements.filter((req) => req.spaServiceId === service.id),
            { variantId: selectedVariant?.id ?? null, addonIds: requestedAddonIds },
          );

      if (!isOffSiteDelivery && (item.resourceId || selectedRequirements.length > 0)) {
        if (item.resourceId) {
          chosenResource = await tx.spaResource.findFirst({
            where: { id: item.resourceId, spaLocationId: location.id, isActive: true },
            select: { id: true, name: true, status: true, legacyRoomId: true, kind: true },
          });
          if (!chosenResource) throw new Error('Selected station or resource is inactive or does not belong to this Spa');
          if (selectedRequirements.length > 0) {
            const matchesRequirement = selectedRequirements.some((req) =>
              req.resourceId ? req.resourceId === chosenResource!.id : req.resourceKind === chosenResource!.kind,
            );
            if (!matchesRequirement) {
              const requiredKinds = Array.from(new Set(selectedRequirements.map((req) => req.resourceKind))).join(', ');
              throw new Error(`${service.name} needs a station of this kind: ${requiredKinds}`);
            }
          }
        } else {
          // Auto-pick a free station of the required kind. No fallback to another kind unless allowFallback is true.
          const chosenIds = new Set<string>();
          for (const req of selectedRequirements) {
            const needed = Math.max(1, Number(req.quantity ?? 1));
            const kindPool = await tx.spaResource.findMany({
              where: {
                spaLocationId: location.id,
                isActive: true,
                status: { not: 'MAINTENANCE' },
                ...(req.resourceId ? { id: req.resourceId } : req.allowFallback ? {} : { kind: req.resourceKind }),
              },
              orderBy: [{ name: 'asc' }],
              select: { id: true, name: true, status: true, legacyRoomId: true, kind: true },
            });
            const free: ResourceRow[] = [];
            for (const candidate of kindPool) {
              if (chosenIds.has(candidate.id)) continue;
              const busy = await tx.spaResourceBooking.findFirst({
                where: {
                  spaLocationId: location.id,
                  resourceId: candidate.id,
                  status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] },
                  startsAt: { lt: bufferEndsAt },
                  bufferEndsAt: { gt: itemStart },
                },
                select: { id: true },
              });
              if (!busy) free.push(candidate);
              if (free.length >= needed) break;
            }
            if (free.length < needed) {
              throw new SpaBookingConflictError(
                'RESOURCE',
                req.resourceId ?? req.resourceKind,
                `No free ${req.resourceKind.toLowerCase().replace(/_/g, ' ')} is available for ${service.name} during this slot`,
              );
            }
            chosenIds.add(free[0].id);
            if (!chosenResource) chosenResource = free[0];
          }
        }

        if (chosenResource) {
          if (chosenResource.status === 'MAINTENANCE') {
            throw new SpaBookingConflictError('ROOM', chosenResource.id, `${chosenResource.name} is currently under maintenance`);
          }
          if (item.resourceId) {
            const resourceOverlap = await tx.spaResourceBooking.findFirst({
              where: {
                spaLocationId: location.id,
                resourceId: chosenResource.id,
                status: { in: ['HELD', 'CONFIRMED', 'IN_USE'] },
                startsAt: { lt: bufferEndsAt },
                bufferEndsAt: { gt: itemStart },
              },
              select: { id: true },
            });
            if (resourceOverlap) {
              throw new SpaBookingConflictError(
                'RESOURCE',
                chosenResource.id,
                `${chosenResource.name} is already allocated (including turnaround time) during this slot`,
              );
            }
          }
          effectiveResourceId = chosenResource.id;
          if (!effectiveRoomId && chosenResource.legacyRoomId) {
            effectiveRoomId = chosenResource.legacyRoomId;
          }
        }
      }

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
        resourceId: effectiveResourceId,
        equipmentId: item.equipmentId ?? null,
        equipmentFee,
        scheduledStart: itemStart,
        scheduledEnd: itemEnd,
        bufferEndsAt,
        durationMinutes: totalDurationMinutes,
        bufferMinutes,
        unitPrice: finalUnitPrice,
        taxRate: effectiveTaxRate,
        variantId: selectedVariant?.id ?? null,
        serviceName: service.name,
        serviceCode: service.code,
        department: service.department || 'SPA',
        serviceType: service.serviceType || service.treatmentType || 'OTHER',
        variantName: selectedVariant?.name ?? null,
        variantCode: selectedVariant?.code ?? null,
        addonsSnapshot: selectedAddons.map((addon) => ({
          id: addon.id,
          name: addon.name,
          code: addon.code,
          durationMinutes: addon.durationMinutes,
          price: Number(addon.price),
        })),
        serviceBasePrice: basePrice,
        addonsTotal: addonsTotalDecimal,
        taxTreatment: service.taxTreatment,
        hasExplicitSteps,
        steps: stepTimeline,
      });

      cursorStart = itemEnd;
    }

    const overallStart = preparedItems[0].scheduledStart;
    const overallEnd = preparedItems[preparedItems.length - 1].scheduledEnd;
    const appointmentId = input.id || crypto.randomUUID();
    const shouldAttachDispatch = isMobileOnly || (deliveryMode !== 'IN_SPA' && Boolean(zoneMatch.zone));
    const generatedArrivalPin =
      shouldAttachDispatch && mobileDispatchConfig.requireArrivalPin ? generateArrivalPin() : null;
    const persistedNotes = shouldAttachDispatch
      ? serializeAppointmentDispatchNotes(input.notes, {
          stage: 'SCHEDULED',
          zoneId: zoneMatch.zone?.id ?? null,
          zoneName: zoneMatch.zone?.name ?? null,
          landmark,
          travelBufferMinutes,
          enRouteAt: null,
          enRouteBy: null,
          arrivedAt: null,
          arrivedBy: null,
          requireArrivalPin: Boolean(mobileDispatchConfig.requireArrivalPin),
          pinHash: generatedArrivalPin ? hashArrivalPin(generatedArrivalPin, appointmentId) : null,
          pinVerifiedAt: null,
          pinVerifiedBy: null,
          emergencyDispatchContact: mobileDispatchConfig.emergencyDispatchContact ?? null,
        })
      : input.notes?.trim() || null;

    const appointment = await tx.spaAppointment.create({
      data: {
        id: appointmentId,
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
        notes: persistedNotes,
        operationId: input.operationId ?? null,
        deviceId: input.deviceId ?? null,
        createdBy: input.createdBy ?? null,
        catalogueSnapshotVersion: 1,
        serviceSummarySnapshot: preparedItems.map((prep) => ({
          spaServiceId: prep.spaServiceId,
          serviceName: prep.serviceName,
          serviceCode: prep.serviceCode,
          department: prep.department,
          serviceType: prep.serviceType,
          variantId: prep.variantId,
          variantName: prep.variantName,
          variantCode: prep.variantCode,
          addons: prep.addonsSnapshot,
          durationMinutes: prep.durationMinutes,
          bufferMinutes: prep.bufferMinutes,
          serviceBasePrice: Number(prep.serviceBasePrice),
          addonsTotal: Number(prep.addonsTotal),
          unitPrice: Number(prep.unitPrice),
          taxRate: Number(prep.taxRate),
          taxTreatment: prep.taxTreatment,
        })) as Prisma.InputJsonValue,
      },
    });

    if (input.intakes && input.intakes.length > 0) {
      await tx.spaAppointmentIntake.createMany({
        data: input.intakes.map((row) => ({
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          appointmentId: appointment.id,
          appointmentItemId: row.appointmentItemId ?? null,
          fieldKey: row.fieldKey,
          labelSnapshot: row.label,
          value: row.value ?? null,
          capturedBy: input.createdBy ?? null,
        })),
      });
    }
    if (input.consents && input.consents.length > 0) {
      await tx.spaAppointmentConsent.createMany({
        data: input.consents.map((row) => ({
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          appointmentId: appointment.id,
          appointmentItemId: row.appointmentItemId ?? null,
          templateId: row.templateId ?? null,
          titleSnapshot: row.title,
          bodySnapshot: row.body,
          version: row.version || '1.0',
          signedName: row.signedName?.trim() || null,
          signedAt: row.signedName?.trim() ? new Date() : null,
          capturedBy: input.createdBy ?? null,
        })),
      });
    }

    for (const prep of preparedItems) {
      const appItem = await tx.spaAppointmentItem.create({
        data: {
          ...(prep.id ? { id: prep.id } : {}),
          appointmentId: appointment.id,
          spaServiceId: prep.spaServiceId,
          variantId: prep.variantId,
          resourceId: prep.resourceId,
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
          serviceNameSnapshot: prep.serviceName,
          serviceCodeSnapshot: prep.serviceCode,
          departmentSnapshot: prep.department,
          serviceTypeSnapshot: prep.serviceType,
          variantNameSnapshot: prep.variantName,
          variantCodeSnapshot: prep.variantCode,
          addonsSnapshot: prep.addonsSnapshot as unknown as Prisma.InputJsonValue,
          serviceBasePrice: prep.serviceBasePrice,
          addonsTotal: prep.addonsTotal,
          taxTreatmentSnapshot: prep.taxTreatment,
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

      if (prep.steps.length > 0) {
        await tx.spaAppointmentItemStep.createMany({
          data: prep.steps.map((step) => ({
            appointmentItemId: appItem.id,
            sequence: step.sequence,
            nameSnapshot: step.name,
            durationMinutes: step.durationMinutes,
            scheduledStart: new Date(step.scheduledStart),
            scheduledEnd: new Date(step.scheduledEnd),
            status: 'PENDING',
            therapistId: step.holdsTherapist ? prep.therapistId : null,
            resourceId: step.holdsResource ? prep.resourceId : null,
          })),
        });
      }

      if (prep.hasExplicitSteps) {
        // Therapist is booked only for steps that hold a therapist. The station stays held for the full item time.
        const holdingSteps = prep.steps.filter((step) => step.holdsTherapist);
        for (let idx = 0; idx < prep.therapistIds.length; idx += 1) {
          for (let sIdx = 0; sIdx < holdingSteps.length; sIdx += 1) {
            const step = holdingSteps[sIdx];
            await tx.spaResourceBooking.create({
              data: {
                organizationId: input.organizationId,
                propertyId: input.propertyId,
                spaLocationId: location.id,
                appointmentId: appointment.id,
                appointmentItemId: appItem.id,
                therapistId: prep.therapistIds[idx],
                roomId: null,
                resourceId: null,
                equipmentId: null,
                startsAt: new Date(step.scheduledStart),
                endsAt: new Date(step.scheduledEnd),
                bufferEndsAt: sIdx === holdingSteps.length - 1 ? prep.bufferEndsAt : new Date(step.scheduledEnd),
                status: 'CONFIRMED',
              },
            });
          }
        }
        if (prep.roomId || prep.resourceId || prep.equipmentId) {
          await tx.spaResourceBooking.create({
            data: {
              organizationId: input.organizationId,
              propertyId: input.propertyId,
              spaLocationId: location.id,
              appointmentId: appointment.id,
              appointmentItemId: appItem.id,
              therapistId: null,
              roomId: prep.roomId,
              resourceId: prep.resourceId,
              equipmentId: prep.equipmentId,
              startsAt: prep.scheduledStart,
              endsAt: prep.scheduledEnd,
              bufferEndsAt: prep.bufferEndsAt,
              status: 'CONFIRMED',
            },
          });
        }
      } else if (prep.therapistIds.length > 0) {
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
              resourceId: idx === 0 ? prep.resourceId : null,
              equipmentId: idx === 0 ? prep.equipmentId : null,
              startsAt: prep.scheduledStart,
              endsAt: prep.scheduledEnd,
              bufferEndsAt: prep.bufferEndsAt,
              status: 'CONFIRMED',
            },
          });
        }
      } else if (prep.roomId || prep.resourceId || prep.equipmentId) {
        await tx.spaResourceBooking.create({
          data: {
            organizationId: input.organizationId,
            propertyId: input.propertyId,
            spaLocationId: location.id,
            appointmentId: appointment.id,
            appointmentItemId: appItem.id,
            therapistId: null,
            roomId: prep.roomId,
            resourceId: prep.resourceId,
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
            resource: true,
            equipment: true,
            steps: { orderBy: { sequence: 'asc' } },
            session: true,
          },
        },
        intakes: { orderBy: { createdAt: 'asc' } },
        consents: { orderBy: { createdAt: 'asc' } },
      },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export type SpaPaymentClearance = {
  cleared: boolean;
  reason: 'PAID' | 'ROOM_FOLIO' | 'UNPAID';
  posOrderId: string | null;
  folioId: string | null;
};

/**
 * Single source of truth for Option A — Strict Prepaid clearance:
 *   1. Linked PosOrder with paymentStatus === 'PAID'
 *   2. Linked PosOrder attached to an OPEN Folio (hotel-integrated Spa only)
 *   3. Linked hotel Reservation with an OPEN ROOM Folio (hotel-integrated Spa only)
 */
export async function resolveSpaAppointmentPaymentClearanceInTx(
  tx: Prisma.TransactionClient,
  appointment: {
    id: string;
    organizationId: string;
    propertyId: string;
    posOrderId: string | null;
    reservationId: string | null;
  },
): Promise<SpaPaymentClearance> {
  if (appointment.posOrderId) {
    const order = await tx.posOrder.findFirst({
      where: {
        id: appointment.posOrderId,
        propertyId: appointment.propertyId,
      },
      select: {
        id: true,
        paymentStatus: true,
        status: true,
        folioId: true,
      },
    });
    if (order) {
      if (order.status !== 'VOIDED' && order.status !== 'CANCELLED') {
        if (order.paymentStatus === 'PAID') {
          return { cleared: true, reason: 'PAID', posOrderId: order.id, folioId: order.folioId ?? null };
        }
        if (order.folioId) {
          const folio = await tx.folio.findFirst({
            where: { id: order.folioId, propertyId: appointment.propertyId, status: 'OPEN' },
            select: { id: true },
          });
          if (folio) {
            return { cleared: true, reason: 'ROOM_FOLIO', posOrderId: order.id, folioId: folio.id };
          }
        }
      }
    }
  }

  if (appointment.reservationId) {
    const roomFolio = await tx.folio.findFirst({
      where: {
        propertyId: appointment.propertyId,
        reservationId: appointment.reservationId,
        status: 'OPEN',
        type: 'ROOM',
      },
      select: { id: true },
    });
    if (roomFolio) {
      return { cleared: true, reason: 'ROOM_FOLIO', posOrderId: appointment.posOrderId ?? null, folioId: roomFolio.id };
    }
  }

  return {
    cleared: false,
    reason: 'UNPAID',
    posOrderId: appointment.posOrderId ?? null,
    folioId: null,
  };
}

export class SpaPaymentRequiredError extends Error {
  public readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'SpaPaymentRequiredError';
  }
}

export async function updateSpaAppointmentStatus(params: {
  appointmentId: string;
  organizationId: string;
  action: 'CONFIRM' | 'CHECK_IN' | 'CANCEL' | 'NO_SHOW';
  reason?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.spaAppointment.findFirst({
      where: { id: params.appointmentId, organizationId: params.organizationId },
      include: { items: true },
    });
    if (!existing) throw new Error('Appointment not found');

    const now = new Date();
    if (params.action === 'CONFIRM') {
      if (existing.status !== 'PENDING') {
        throw new Error(`Only pending appointments can be confirmed (current: ${existing.status})`);
      }
      await tx.spaAppointment.update({
        where: { id: existing.id },
        data: { status: 'CONFIRMED' },
      });
      await tx.spaAppointmentItem.updateMany({
        where: { appointmentId: existing.id, status: 'PENDING' },
        data: { status: 'CONFIRMED' },
      });
    } else if (params.action === 'CHECK_IN') {
      if (!['PENDING', 'CONFIRMED'].includes(existing.status)) {
        throw new Error(`Cannot check in an appointment in ${existing.status} state`);
      }
      // Option A — Strict Prepaid: payment or open hotel Room Folio required before check-in.
      const clearance = await resolveSpaAppointmentPaymentClearanceInTx(tx, {
        id: existing.id,
        organizationId: existing.organizationId,
        propertyId: existing.propertyId,
        posOrderId: existing.posOrderId,
        reservationId: existing.reservationId,
      });
      if (!clearance.cleared) {
        throw new SpaPaymentRequiredError(
          'Payment or an open hotel Room Folio is required before check-in. Collect payment in Spa POS first.',
        );
      }
      const activeItems = existing.items.filter((i) => i.status !== 'CANCELLED');
      if (activeItems.some((i) => !i.therapistId)) {
        throw new Error('Please assign a therapist to all treatments before checking in this customer.');
      }
      await tx.spaAppointment.update({
        where: { id: existing.id },
        data: { status: 'CHECKED_IN', checkedInAt: now },
      });
      await tx.spaAppointmentItem.updateMany({
        where: { appointmentId: existing.id, status: { in: ['PENDING', 'CONFIRMED'] } },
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
  action: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE' | 'STEP_COMPLETE';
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
            steps: { orderBy: { sequence: 'asc' } },
            appointment: {
              select: {
                id: true,
                status: true,
                propertyId: true,
                appointmentNumber: true,
                customerName: true,
                posOrderId: true,
                reservationId: true,
                deliveryMode: true,
                deliveryFee: true,
                notes: true,
              },
            },
          },
        },
        spaLocation: { select: { warehouseId: true, deliveryFeeConfig: true } },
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
      const parentApp = session.appointmentItem?.appointment;
      if (parentApp) {
        const locationMode = extractSpaOperatingMode(session.spaLocation?.deliveryFeeConfig);
        if (locationMode === 'MOBILE_ONLY') {
          const { dispatch } = parseAppointmentDispatchNotes(parentApp.notes);
          if (!dispatch || dispatch.stage !== 'ARRIVED') {
            throw new Error(
              'Mobile dispatch requires marking En Route and Arrived at the client location before starting treatment.',
            );
          }
          if (dispatch.requireArrivalPin && !dispatch.pinVerifiedAt) {
            throw new Error(
              'Arrival PIN must be verified with the customer before starting this mobile treatment.',
            );
          }
        }
        // Option A — Strict Prepaid: even prepaid online bookings stay locked
        // until Reception checks the guest in.
        if (!['CHECKED_IN', 'IN_PROGRESS'].includes(parentApp.status)) {
          throw new SpaPaymentRequiredError(
            `Reception must check in ${parentApp.customerName} before treatment can start (current status: ${parentApp.status}).`,
          );
        }
        const clearance = await resolveSpaAppointmentPaymentClearanceInTx(tx, {
          id: parentApp.id,
          organizationId: session.organizationId,
          propertyId: parentApp.propertyId,
          posOrderId: parentApp.posOrderId,
          reservationId: parentApp.reservationId,
        });
        if (!clearance.cleared) {
          throw new SpaPaymentRequiredError(
            'Payment or an open hotel Room Folio is required before starting treatment. Reception must collect payment in Spa POS first.',
          );
        }
        if (!session.therapistId && !session.appointmentItem?.therapistId) {
          throw new Error('Please assign a therapist before starting this treatment.');
        }
      }
      if (session.therapistId) {
        const activeConflict = await tx.spaTreatmentSession.findFirst({
          where: {
            organizationId: session.organizationId,
            propertyId: session.propertyId,
            therapistId: session.therapistId,
            status: 'IN_PROGRESS',
            id: { not: session.id },
          },
          select: { id: true },
        });
        if (activeConflict) {
          throw new Error(
            'A treatment session is already in progress for this practitioner. Pause or complete it before starting another.',
          );
        }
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
      const firstPendingStep = session.appointmentItem.steps.find((step) => step.status === 'PENDING');
      if (firstPendingStep) {
        await tx.spaAppointmentItemStep.update({
          where: { id: firstPendingStep.id },
          data: { status: 'IN_PROGRESS' },
        });
      }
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
    } else if (params.action === 'STEP_COMPLETE') {
      if (session.status !== 'IN_PROGRESS') {
        throw new Error(`Cannot complete a step in ${session.status} state`);
      }
      const currentStep =
        session.appointmentItem.steps.find((step) => step.status === 'IN_PROGRESS') ??
        session.appointmentItem.steps.find((step) => step.status === 'PENDING');
      if (currentStep) {
        await tx.spaAppointmentItemStep.update({
          where: { id: currentStep.id },
          data: { status: 'COMPLETED' },
        });
        const nextStep = session.appointmentItem.steps.find(
          (step) => step.sequence > currentStep.sequence && step.status === 'PENDING',
        );
        if (nextStep) {
          await tx.spaAppointmentItemStep.update({
            where: { id: nextStep.id },
            data: { status: 'IN_PROGRESS' },
          });
        }
      }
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
      await tx.spaAppointmentItemStep.updateMany({
        where: { appointmentItemId: session.appointmentItemId, status: { in: ['PENDING', 'IN_PROGRESS'] } },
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
        const checkoutStaff = await tx.userRole.findMany({
          where: {
            role: {
              organizationId: session.organizationId,
              name: { in: ['SPA_RECEPTIONIST', 'SPA_FRONT_DESK', 'SPA_CASHIER', 'SPA_MANAGER'] },
            },
            OR: [{ propertyId: session.appointmentItem.appointment.propertyId }, { propertyId: null }],
          },
          select: { userId: true },
          distinct: ['userId'],
        });
        if (checkoutStaff.length > 0) {
          await tx.notification.createMany({
            data: checkoutStaff.map((u) => ({
              organizationId: session.organizationId,
              propertyId: session.appointmentItem.appointment.propertyId,
              recipientType: 'staff',
              recipientId: u.userId,
              channel: 'in_app',
              subject: `Treatment Complete — ${session.appointmentItem.appointment.appointmentNumber}`,
              body: `${session.appointmentItem.appointment.customerName}'s treatment is complete and ready for checkout.`,
              status: 'sent',
              sentAt: now,
              priority: 'P2',
              category: 'OPERATIONS',
              action: '/spa-desk',
            })),
          });
        }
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
        const appt = session.appointmentItem.appointment;
        const mobileConfig = extractSpaMobileDispatchConfig(session.spaLocation?.deliveryFeeConfig);
        const mobileDeliveryFee =
          appt.deliveryMode && appt.deliveryMode !== 'IN_SPA'
            ? Number(appt.deliveryFee ?? 0)
            : 0;
        await accrueSpaSessionCommissionInTx(tx, {
          sessionId: session.id,
          organizationId: session.organizationId,
          propertyId: appt.propertyId,
          spaLocationId: session.spaLocationId,
          therapistId: session.therapistId,
          practitioners: assignedPractitioners,
          spaServiceId: session.appointmentItem.spaServiceId,
          variantId: session.appointmentItem.variantId ?? null,
          variantName: session.appointmentItem.variantNameSnapshot ?? null,
          serviceName: session.appointmentItem.serviceNameSnapshot ?? null,
          department: session.appointmentItem.departmentSnapshot ?? null,
          serviceType: session.appointmentItem.serviceTypeSnapshot ?? null,
          appointmentItemId: session.appointmentItemId,
          servicePrice: Number(session.appointmentItem.unitPrice ?? session.appointmentItem.service.price ?? 0),
          deliveryFee: mobileDeliveryFee,
          travelFeePassThroughPercent: mobileConfig.travelFeePassThroughPercent,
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
        appointmentItem: { include: { service: true, appointment: true, steps: { orderBy: { sequence: 'asc' } } } },
        therapist: true,
        room: true,
      },
    });
  });
}
