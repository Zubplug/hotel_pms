import prisma, { hasEntitlement } from "@hotel-pms/db";

export type OperatingHoursDay = {
  open: string;
  close: string;
  closed?: boolean;
};

export type OperatingHoursMap = Record<string, OperatingHoursDay>;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

export function windowsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && endA > startB;
}

function parseHmOnDate(dateStr: string, hm: string): number {
  const [hStr, mStr] = hm.split(":");
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return Number.NaN;
  d.setHours(Number(hStr || 0), Number(mStr || 0), 0, 0);
  return d.getTime();
}

export async function resolvePublicSpaTarget(slug: string, locationCode?: string | null) {
  const normalizedUpper = slug.toUpperCase();
  const property = await prisma.property.findFirst({
    where: {
      isActive: true,
      OR: [
        { bookingEngineConfig: { is: { publicSlug: slug } } },
        { organization: { slug } },
        { code: normalizedUpper },
      ],
    },
    include: {
      organization: {
        select: { id: true, name: true, slug: true, logoUrl: true, primaryColor: true },
      },
      bookingSite: {
        select: { siteName: true, logoUrl: true, primaryColor: true },
      },
    },
  });

  if (!property) return null;

  const bookingEntitled = await checkOnlineBookingEntitlement(property.organizationId, property.id);
  if (!bookingEntitled) return null;

  const locations = await prisma.spaLocation.findMany({
    where: {
      organizationId: property.organizationId,
      propertyId: property.id,
      isActive: true,
      allowOnlineBooking: true,
    },
    orderBy: [{ createdAt: "asc" }],
  });

  if (locations.length === 0) return null;

  const location = locationCode
    ? locations.find((l) => l.code.toUpperCase() === locationCode.toUpperCase() || l.id === locationCode) || locations[0]
    : locations[0];

  return {
    property,
    organization: property.organization,
    location,
    locations,
  };
}

async function checkOnlineBookingEntitlement(organizationId: string, propertyId: string): Promise<boolean> {
  const candidateCodes = [
    "MODULE_SPA_ONLINE_BOOKING",
    "ADDON_HOTEL_SPA_PRO",
    "ADDON_HOTEL_SPA_BUSINESS",
    "ADDON_HOTEL_SPA_ENTERPRISE",
  ];
  for (const productCode of candidateCodes) {
    if (await hasEntitlement(prisma, { organizationId, productCode, propertyId })) {
      return true;
    }
  }
  return false;
}

export const SPA_DELIVERY_MODES = [
  "IN_SPA",
  "HOTEL_ROOM",
  "HOME_SERVICE",
  "OFFICE_SERVICE",
] as const;

export type SpaDeliveryMode = (typeof SPA_DELIVERY_MODES)[number];

export const SPA_DELIVERY_MODE_LABELS: Record<SpaDeliveryMode, string> = {
  IN_SPA: "In-Spa Sanctuary",
  HOTEL_ROOM: "Hotel Room / In-Suite",
  HOME_SERVICE: "Home Service",
  OFFICE_SERVICE: "Office / Corporate Callout",
};

export function resolvePublicDeliverySurcharge(params: {
  deliveryMode?: string | null;
  locationFeeConfig?: unknown;
  serviceSurcharges?: unknown;
}): number {
  const mode = (params.deliveryMode || "IN_SPA") as SpaDeliveryMode;
  if (mode === "IN_SPA") return 0;
  const svcMap =
    params.serviceSurcharges && typeof params.serviceSurcharges === "object"
      ? (params.serviceSurcharges as Record<string, unknown>)
      : null;
  if (svcMap && svcMap[mode] !== undefined && svcMap[mode] !== null && svcMap[mode] !== "") {
    const val = Number(svcMap[mode]);
    if (Number.isFinite(val) && val >= 0) return Number(val.toFixed(2));
  }
  const locMap =
    params.locationFeeConfig && typeof params.locationFeeConfig === "object"
      ? (params.locationFeeConfig as Record<string, unknown>)
      : null;
  if (locMap && locMap[mode] !== undefined && locMap[mode] !== null && locMap[mode] !== "") {
    const val = Number(locMap[mode]);
    if (Number.isFinite(val) && val >= 0) return Number(val.toFixed(2));
  }
  return 0;
}

export type PublicSlotSuggestion = {
  startIso: string;
  endIso: string;
  label: string;
  therapistId: string;
  therapistIds: string[];
  therapistName: string;
  therapistNames: string[];
  roomId: string | null;
  roomName: string;
};

export type PublicBusyWindow = {
  therapistIds: string[];
  roomId?: string | null;
  start: number;
  end: number;
};

export function buildPublicBusyWindows(
  appointments: Array<{
    items: Array<{
      status: string;
      scheduledStart: Date;
      scheduledEnd: Date;
      bufferMinutes?: number | null;
      therapistId?: string | null;
      roomId?: string | null;
      therapists?: Array<{ therapistId: string }>;
    }>;
  }>,
  defaultTurnaroundMinutes: number,
): { windows: PublicBusyWindow[]; load: Map<string, number> } {
  const windows: PublicBusyWindow[] = [];
  const load = new Map<string, number>();

  for (const app of appointments) {
    for (const item of app.items) {
      if (item.status === "CANCELLED") continue;
      const st = item.scheduledStart.getTime();
      const en = item.scheduledEnd.getTime() + Math.max(item.bufferMinutes ?? 0, defaultTurnaroundMinutes) * 60_000;
      const thIds = new Set<string>();
      if (item.therapistId) thIds.add(item.therapistId);
      for (const assign of item.therapists ?? []) {
        if (assign.therapistId) thIds.add(assign.therapistId);
      }
      const list = Array.from(thIds);
      for (const id of list) {
        load.set(id, (load.get(id) ?? 0) + 1);
      }
      windows.push({ therapistIds: list, roomId: item.roomId, start: st, end: en });
    }
  }
  return { windows, load };
}

export async function computePublicSpaSlots(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId: string;
  serviceId: string;
  dateStr: string;
  preferredTherapistId?: string | null;
  deliveryMode?: string | null;
  isConsultation?: boolean;
  operatingHours?: OperatingHoursMap | null;
  defaultTurnaroundMinutes?: number;
  limit?: number;
}): Promise<PublicSlotSuggestion[]> {
  const probe = new Date(`${params.dateStr}T12:00:00`);
  if (Number.isNaN(probe.getTime())) return [];
  const weekday = WEEKDAYS[probe.getDay()];
  const dayCfg = params.operatingHours?.[weekday];
  if (dayCfg?.closed) return [];

  const openMs = parseHmOnDate(params.dateStr, dayCfg?.open || "09:00");
  const closeMs = parseHmOnDate(params.dateStr, dayCfg?.close || "21:00");
  if (Number.isNaN(openMs) || Number.isNaN(closeMs) || closeMs <= openMs) return [];

  const dayStart = new Date(`${params.dateStr}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + 48 * 60 * 60_000);

  const [service, therapists, rooms, appointments] = await Promise.all([
    prisma.spaService.findFirst({
      where: {
        id: params.serviceId,
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        isActive: true,
      },
    }),
    prisma.spaTherapist.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        isActive: true,
      },
      include: {
        qualifiedServices: { select: { serviceId: true } },
        schedules: true,
        leaves: { where: { status: "APPROVED" } },
      },
    }),
    prisma.spaRoom.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        isActive: true,
        status: { not: "MAINTENANCE" },
      },
    }),
    prisma.spaAppointment.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        scheduledStart: { gte: dayStart, lte: dayEnd },
        status: { notIn: ["CANCELLED", "NO_SHOW"] },
      },
      include: { items: { include: { therapists: { select: { therapistId: true } } } } },
    }),
  ]);

  if (!service) return [];

  const deliveryMode = ((params.deliveryMode || "IN_SPA") as SpaDeliveryMode);
  const supported = Array.isArray(service.supportedDeliveryModes) && service.supportedDeliveryModes.length > 0
    ? service.supportedDeliveryModes
    : ["IN_SPA"];
  if (!supported.includes(deliveryMode)) return [];

  const requiredTherapists = Math.max(1, service.requiredTherapists || 1);
  const isConsultation = params.isConsultation === true || service.isConsultation === true;
  const needsRoom = !isConsultation && deliveryMode === "IN_SPA";

  const qualifiedPool = therapists.filter(
    (t) => t.qualifiedServices.length === 0 || t.qualifiedServices.some((q) => q.serviceId === service.id),
  );
  const roomPool = service.requiresRoomType
    ? rooms.filter((r) => !r.roomType || r.roomType === service.requiresRoomType)
    : rooms;
  const usableRooms = roomPool.length > 0 ? roomPool : rooms;

  if (qualifiedPool.length < requiredTherapists || (needsRoom && usableRooms.length === 0)) return [];

  const durationMs = (service.durationMinutes || 60) * 60_000;
  const turnaround = Math.max(service.bufferMinutes ?? 0, params.defaultTurnaroundMinutes ?? 15);
  const bufferMs = turnaround * 60_000;
  const nowMs = Date.now() + 15 * 60_000;

  const { windows: occupied, load } = buildPublicBusyWindows(appointments, turnaround);

  const slots: PublicSlotSuggestion[] = [];
  const limit = params.limit ?? 14;
  const targetWeekday = probe.getDay();

  for (let startMs = openMs; startMs + durationMs <= closeMs && slots.length < limit; startMs += 30 * 60_000) {
    if (startMs < nowMs) continue;
    const endTreatmentMs = startMs + durationMs;
    const endWithBufferMs = endTreatmentMs + bufferMs;

    const freeRoom = needsRoom
      ? usableRooms.find(
          (r) => !occupied.some((w) => w.roomId === r.id && windowsOverlap(startMs, endWithBufferMs, w.start, w.end)),
        )
      : null;
    if (needsRoom && !freeRoom) continue;

    const availableTherapists = qualifiedPool
      .filter((th) => {
        const dayShift = th.schedules.find((s) => s.dayOfWeek === targetWeekday);
        if (dayShift) {
          if (!dayShift.isWorking) return false;
          const shStart = parseHmOnDate(params.dateStr, dayShift.startTime || "09:00");
          const shEnd = parseHmOnDate(params.dateStr, dayShift.endTime || "18:00");
          if (Number.isNaN(shStart) || Number.isNaN(shEnd) || startMs < shStart || endTreatmentMs > shEnd) {
            return false;
          }
        }
        const onLeave = th.leaves.some((lv) =>
          windowsOverlap(startMs, endWithBufferMs, lv.startsAt.getTime(), lv.endsAt.getTime()),
        );
        if (onLeave) return false;
        return !occupied.some(
          (w) => w.therapistIds.includes(th.id) && windowsOverlap(startMs, endWithBufferMs, w.start, w.end),
        );
      })
      .sort((a, b) => {
        if (params.preferredTherapistId) {
          if (a.id === params.preferredTherapistId) return -1;
          if (b.id === params.preferredTherapistId) return 1;
        }
        return (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0);
      });

    if (params.preferredTherapistId && !availableTherapists.some((t) => t.id === params.preferredTherapistId)) {
      continue;
    }
    if (availableTherapists.length < requiredTherapists) continue;

    const picked = availableTherapists.slice(0, requiredTherapists);
    const sDate = new Date(startMs);
    slots.push({
      startIso: sDate.toISOString(),
      endIso: new Date(endTreatmentMs).toISOString(),
      label: sDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      therapistId: picked[0].id,
      therapistIds: picked.map((t) => t.id),
      therapistName: picked.map((t) => t.displayName).join(" + "),
      therapistNames: picked.map((t) => t.displayName),
      roomId: freeRoom?.id ?? null,
      roomName: freeRoom?.name ?? SPA_DELIVERY_MODE_LABELS[deliveryMode],
    });
  }

  return slots;
}

export function buildAppointmentIcs(params: {
  id: string;
  appointmentNumber: string;
  spaName: string;
  serviceName: string;
  customerName: string;
  startIso: string;
  endIso: string;
}): string {
  const fmt = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//LodgeCore Spa//Online Booking//EN",
    "BEGIN:VEVENT",
    `UID:${params.id}@lodgecore`,
    `DTSTAMP:${fmt(new Date().toISOString())}`,
    `DTSTART:${fmt(params.startIso)}`,
    `DTEND:${fmt(params.endIso)}`,
    `SUMMARY:${params.spaName} — ${params.serviceName}`,
    `DESCRIPTION:Booking Ref ${params.appointmentNumber} for ${params.customerName}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export async function allocateOnlineAppointmentResourcesInTx(
  tx: any,
  params: {
    spaLocationId: string;
    serviceId: string;
    requiresRoomType?: string | null;
    requiredTherapists: number;
    defaultTurnaroundMinutes: number;
    serviceBufferMinutes?: number | null;
    deliveryMode: SpaDeliveryMode;
    isConsultation?: boolean;
    preferredTherapistId?: string | null;
    preferredTherapistIds?: string[] | null;
    preferredRoomId?: string | null;
    start: Date;
    bufferEnd: Date;
    strictPreferred?: boolean;
  },
): Promise<{
  therapistIds: string[];
  chosenRoomId: string | null;
}> {
  const dayStart = new Date(params.start.getTime() - 24 * 60 * 60_000);
  const dayEnd = new Date(params.start.getTime() + 24 * 60 * 60_000);
  const turnaround = Math.max(params.serviceBufferMinutes ?? 0, params.defaultTurnaroundMinutes);

  const overlapping = await tx.spaAppointment.findMany({
    where: {
      spaLocationId: params.spaLocationId,
      scheduledStart: { gte: dayStart, lte: dayEnd },
      status: { notIn: ["CANCELLED", "NO_SHOW"] },
    },
    include: { items: { include: { therapists: { select: { therapistId: true } } } } },
  });

  const { windows: busyWindows, load } = buildPublicBusyWindows(overlapping, turnaround);
  const startMs = params.start.getTime();
  const bufEndMs = params.bufferEnd.getTime();
  const needed = Math.max(1, params.requiredTherapists || 1);

  const allTherapists = await tx.spaTherapist.findMany({
    where: { spaLocationId: params.spaLocationId, isActive: true },
    include: { qualifiedServices: { select: { serviceId: true } } },
  });

  const isTherapistFree = (tid: string) =>
    !busyWindows.some((w) => w.therapistIds.includes(tid) && windowsOverlap(startMs, bufEndMs, w.start, w.end));

  const pickedIds: string[] = [];
  const requestedIds = Array.from(
    new Set([...(params.preferredTherapistIds ?? []), ...(params.preferredTherapistId ? [params.preferredTherapistId] : [])]),
  );

  for (const tid of requestedIds) {
    if (!tid) continue;
    if (!isTherapistFree(tid)) {
      if (params.strictPreferred) throw new Error("Selected therapist is no longer free at that time");
      continue;
    }
    pickedIds.push(tid);
  }

  if (pickedIds.length < needed) {
    const qualified = allTherapists
      .filter(
        (t: any) =>
          !pickedIds.includes(t.id) &&
          (t.qualifiedServices.length === 0 || t.qualifiedServices.some((q: any) => q.serviceId === params.serviceId)) &&
          isTherapistFree(t.id),
      )
      .sort((a: any, b: any) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0));

    for (const q of qualified) {
      if (pickedIds.length >= needed) break;
      pickedIds.push(q.id);
    }
  }

  if (params.strictPreferred && pickedIds.length < needed) {
    throw new Error(
      needed > 1
        ? `Only ${pickedIds.length} of ${needed} required therapists are available for this slot`
        : "No qualified therapist is available for this slot",
    );
  }

  let chosenRoomId: string | null = null;
  if (!params.isConsultation && params.deliveryMode === "IN_SPA") {
    if (params.preferredRoomId) {
      const rmBusy = busyWindows.some(
        (w) => w.roomId === params.preferredRoomId && windowsOverlap(startMs, bufEndMs, w.start, w.end),
      );
      if (!rmBusy) {
        chosenRoomId = params.preferredRoomId;
      } else if (params.strictPreferred) {
        throw new Error("Selected treatment room is no longer available");
      }
    }
    if (!chosenRoomId) {
      const rooms = await tx.spaRoom.findMany({
        where: { spaLocationId: params.spaLocationId, isActive: true, status: { not: "MAINTENANCE" } },
      });
      const matchingRooms = params.requiresRoomType
        ? rooms.filter((r: any) => !r.roomType || r.roomType === params.requiresRoomType)
        : rooms;
      const pool = matchingRooms.length > 0 ? matchingRooms : rooms;
      const freeRoom = pool.find(
        (r: any) => !busyWindows.some((w) => w.roomId === r.id && windowsOverlap(startMs, bufEndMs, w.start, w.end)),
      );
      if (!freeRoom && params.strictPreferred) {
        throw new Error("No treatment room is available for this slot");
      }
      chosenRoomId = freeRoom?.id ?? null;
    }
  }

  return { therapistIds: pickedIds, chosenRoomId };
}
