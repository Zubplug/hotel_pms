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

export type PublicSlotSuggestion = {
  startIso: string;
  endIso: string;
  label: string;
  therapistId: string;
  therapistName: string;
  roomId: string;
  roomName: string;
};

export async function computePublicSpaSlots(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId: string;
  serviceId: string;
  dateStr: string;
  preferredTherapistId?: string | null;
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
      include: { items: true },
    }),
  ]);

  if (!service) return [];

  let therapistPool = therapists.filter(
    (t) => t.qualifiedServices.length === 0 || t.qualifiedServices.some((q) => q.serviceId === service.id),
  );
  if (params.preferredTherapistId) {
    const pref = therapistPool.filter((t) => t.id === params.preferredTherapistId);
    if (pref.length > 0) therapistPool = pref;
  }
  const roomPool = service.requiresRoomType
    ? rooms.filter((r) => !r.roomType || r.roomType === service.requiresRoomType)
    : rooms;
  const usableRooms = roomPool.length > 0 ? roomPool : rooms;

  if (therapistPool.length === 0 || usableRooms.length === 0) return [];

  const durationMs = (service.durationMinutes || 60) * 60_000;
  const turnaround = Math.max(service.bufferMinutes ?? 0, params.defaultTurnaroundMinutes ?? 15);
  const bufferMs = turnaround * 60_000;
  const nowMs = Date.now() + 15 * 60_000; // Minimum 15m lead time for online bookings

  const occupied: Array<{ therapistId?: string | null; roomId?: string | null; start: number; end: number }> = [];
  const load = new Map<string, number>();

  for (const app of appointments) {
    for (const item of app.items) {
      if (item.status === "CANCELLED") continue;
      const st = item.scheduledStart.getTime();
      const en = item.scheduledEnd.getTime() + Math.max(item.bufferMinutes ?? 0, turnaround) * 60_000;
      occupied.push({ therapistId: item.therapistId, roomId: item.roomId, start: st, end: en });
      if (item.therapistId) load.set(item.therapistId, (load.get(item.therapistId) ?? 0) + 1);
    }
  }

  const slots: PublicSlotSuggestion[] = [];
  const limit = params.limit ?? 14;
  const targetWeekday = probe.getDay();

  for (let startMs = openMs; startMs + durationMs <= closeMs && slots.length < limit; startMs += 30 * 60_000) {
    if (startMs < nowMs) continue;
    const endTreatmentMs = startMs + durationMs;
    const endWithBufferMs = endTreatmentMs + bufferMs;

    const sortedTherapists = [...therapistPool].sort(
      (a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0),
    );

    for (const th of sortedTherapists) {
      const dayShift = th.schedules.find((s) => s.dayOfWeek === targetWeekday);
      if (dayShift) {
        if (!dayShift.isWorking) continue;
        const shStart = parseHmOnDate(params.dateStr, dayShift.startTime || "09:00");
        const shEnd = parseHmOnDate(params.dateStr, dayShift.endTime || "18:00");
        if (Number.isNaN(shStart) || Number.isNaN(shEnd) || startMs < shStart || endTreatmentMs > shEnd) {
          continue;
        }
      }
      const onLeave = th.leaves.some((lv) =>
        windowsOverlap(startMs, endWithBufferMs, lv.startsAt.getTime(), lv.endsAt.getTime()),
      );
      if (onLeave) continue;

      if (occupied.some((w) => w.therapistId === th.id && windowsOverlap(startMs, endWithBufferMs, w.start, w.end))) {
        continue;
      }
      const freeRoom = usableRooms.find(
        (r) => !occupied.some((w) => w.roomId === r.id && windowsOverlap(startMs, endWithBufferMs, w.start, w.end)),
      );
      if (!freeRoom) continue;

      const sDate = new Date(startMs);
      slots.push({
        startIso: sDate.toISOString(),
        endIso: new Date(endTreatmentMs).toISOString(),
        label: sDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        therapistId: th.id,
        therapistName: th.displayName,
        roomId: freeRoom.id,
        roomName: freeRoom.name,
      });
      break;
    }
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
