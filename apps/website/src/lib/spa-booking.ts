import prisma, { hasEntitlement } from "@hotel-pms/db";
import {
  resolveDisplaySpaName,
  selectSpaResourceRequirements,
  selectSpaStepsForSelection,
} from "@hotel-pms/types";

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

  const rawLocations = await prisma.spaLocation.findMany({
    where: {
      organizationId: property.organizationId,
      propertyId: property.id,
      isActive: true,
      allowOnlineBooking: true,
    },
    orderBy: [{ createdAt: "asc" }],
  });

  if (rawLocations.length === 0) return null;

  const locations = rawLocations.map((l) => ({
    ...l,
    name: resolveDisplaySpaName(l.name, property.name),
  }));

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
  resourceId?: string | null;
  resourceName?: string | null;
};

export type PublicBusyWindow = {
  therapistIds: string[];
  roomId?: string | null;
  resourceId?: string | null;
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
      resourceId?: string | null;
      therapists?: Array<{ therapistId: string }>;
      steps?: Array<{ therapistId?: string | null; scheduledStart: Date | string; scheduledEnd: Date | string; status?: string }>;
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
      const itemSteps = item.steps ?? [];
      const thIds = new Set<string>();
      if (item.therapistId) thIds.add(item.therapistId);
      for (const assign of item.therapists ?? []) {
        if (assign.therapistId) thIds.add(assign.therapistId);
      }
      if (itemSteps.length > 0) {
        // Room and station stay held for the full item time.
        windows.push({ therapistIds: [], roomId: item.roomId, resourceId: item.resourceId ?? null, start: st, end: en });
        const stepTherapistIds = new Set<string>();
        for (const step of itemSteps) {
          if (step.status === "SKIPPED") continue;
          const stepStart = new Date(step.scheduledStart).getTime();
          const stepEnd = new Date(step.scheduledEnd).getTime();
          if (Number.isNaN(stepStart) || Number.isNaN(stepEnd)) continue;
          if (step.therapistId) {
            windows.push({ therapistIds: [step.therapistId], start: stepStart, end: stepEnd });
            stepTherapistIds.add(step.therapistId);
          }
        }
        const list = stepTherapistIds.size > 0 ? Array.from(stepTherapistIds) : Array.from(thIds);
        for (const id of list) {
          load.set(id, (load.get(id) ?? 0) + 1);
        }
      } else {
        const list = Array.from(thIds);
        for (const id of list) {
          load.set(id, (load.get(id) ?? 0) + 1);
        }
        windows.push({ therapistIds: list, roomId: item.roomId, resourceId: item.resourceId ?? null, start: st, end: en });
      }
    }
  }
  return { windows, load };
}

export async function computePublicSpaSlots(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId: string;
  serviceId: string;
  variantId?: string | null;
  addonIds?: string[] | null;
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

  const [service, variant, therapists, rooms, resources, resourceRequirements, appointments] = await Promise.all([
    prisma.spaService.findFirst({
      where: {
        id: params.serviceId,
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        isActive: true,
      },
      include: {
        steps: { where: { isActive: true }, orderBy: [{ sequence: "asc" }] },
      },
    }),
    params.variantId
      ? prisma.spaServiceVariant.findFirst({
          where: {
            id: params.variantId,
            spaServiceId: params.serviceId,
            organizationId: params.organizationId,
            propertyId: params.propertyId,
            spaLocationId: params.spaLocationId,
            isActive: true,
          },
        })
      : Promise.resolve(null),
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
    prisma.spaResource.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        isActive: true,
        status: { not: "MAINTENANCE" },
      },
      orderBy: [{ name: "asc" }],
    }),
    prisma.spaServiceResourceRequirement.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: params.spaLocationId,
        spaServiceId: params.serviceId,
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
      include: {
        items: {
          include: {
            therapists: { select: { therapistId: true } },
            steps: { orderBy: { sequence: "asc" } },
          },
        },
      },
    }),
  ]);

  if (!service) return [];
  if (params.variantId && !variant) return [];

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
  const selectedRequirements = needsRoom
    ? selectSpaResourceRequirements(resourceRequirements, {
        variantId: variant?.id ?? params.variantId ?? null,
        addonIds: params.addonIds ?? [],
      })
    : [];
  const hasResourceRequirements = selectedRequirements.length > 0;

  if (
    qualifiedPool.length < requiredTherapists ||
    (needsRoom && usableRooms.length === 0 && resources.length === 0) ||
    (hasResourceRequirements && resources.length === 0)
  ) {
    return [];
  }

  const serviceSteps = selectSpaStepsForSelection(service.steps ?? [], {
    variantId: variant?.id ?? params.variantId ?? null,
  });
  const explicitStepMinutes = serviceSteps.reduce(
    (sum, step) => sum + Math.max(0, Number(step.durationMinutes || 0)),
    0,
  );
  const hasExplicitSteps = explicitStepMinutes > 0;
  const durationMs = (hasExplicitSteps ? explicitStepMinutes : (variant?.durationMinutes ?? service.durationMinutes ?? 60)) * 60_000;
  const turnaround = Math.max(variant?.bufferMinutes ?? service.bufferMinutes ?? 0, params.defaultTurnaroundMinutes ?? 15);
  const bufferMs = turnaround * 60_000;
  const nowMs = Date.now() + 15 * 60_000;

  const buildTherapistWindowsForStart = (slotStartMs: number): Array<{ start: number; end: number }> => {
    if (!hasExplicitSteps) {
      return [{ start: slotStartMs, end: slotStartMs + durationMs + bufferMs }];
    }
    let cursor = slotStartMs;
    const windows: Array<{ start: number; end: number }> = [];
    for (const step of serviceSteps) {
      const stepMs = Math.max(1, Number(step.durationMinutes || 0)) * 60_000;
      if (step.holdsTherapist !== false) {
        windows.push({ start: cursor, end: cursor + stepMs });
      }
      cursor += stepMs;
    }
    if (windows.length > 0) windows[windows.length - 1].end += bufferMs;
    return windows;
  };

  const { windows: occupied, load } = buildPublicBusyWindows(appointments, turnaround);

  const slots: PublicSlotSuggestion[] = [];
  const limit = params.limit ?? 14;
  const targetWeekday = probe.getDay();

  for (let startMs = openMs; startMs + durationMs <= closeMs && slots.length < limit; startMs += 30 * 60_000) {
    if (startMs < nowMs) continue;
    const endTreatmentMs = startMs + durationMs;
    const endWithBufferMs = endTreatmentMs + bufferMs;

    let freeRoom: (typeof usableRooms)[number] | null = null;
    let pickedResources: typeof resources = [];
    if (needsRoom) {
      if (hasResourceRequirements) {
        let allFound = true;
        for (const req of selectedRequirements) {
          const needed = Math.max(1, Number(req.quantity ?? 1));
          let candidates = resources.filter((r) => {
            if (req.resourceId) return r.id === req.resourceId;
            if (req.allowFallback) return true;
            return r.kind === req.resourceKind;
          });
          if (req.resourceId && candidates.length === 0 && req.allowFallback) {
            candidates = resources.filter((r) => r.kind === req.resourceKind);
          }
          const free = candidates.filter(
            (r) =>
              !pickedResources.some((p) => p.id === r.id) &&
              !occupied.some((w) => w.resourceId === r.id && windowsOverlap(startMs, endWithBufferMs, w.start, w.end)),
          );
          if (free.length < needed) {
            allFound = false;
            break;
          }
          pickedResources.push(free[0]);
        }
        if (!allFound) continue;
        const legacyRoomId = pickedResources[0]?.legacyRoomId ?? null;
        freeRoom = legacyRoomId ? usableRooms.find((r) => r.id === legacyRoomId) ?? null : null;
      } else {
        freeRoom = usableRooms.find(
          (r) => !occupied.some((w) => w.roomId === r.id && windowsOverlap(startMs, endWithBufferMs, w.start, w.end)),
        ) ?? null;
        if (!freeRoom) continue;
      }
    }

    const slotTherapistWindows = buildTherapistWindowsForStart(startMs);
    const windowChecks = slotTherapistWindows.length > 0 ? slotTherapistWindows : [{ start: startMs, end: endWithBufferMs }];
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
          (w) =>
            w.therapistIds.includes(th.id) &&
            windowChecks.some((win) => windowsOverlap(win.start, win.end, w.start, w.end)),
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
      roomId: freeRoom?.id ?? pickedResources[0]?.legacyRoomId ?? null,
      roomName: freeRoom?.name ?? pickedResources[0]?.name ?? SPA_DELIVERY_MODE_LABELS[deliveryMode],
      resourceId: pickedResources[0]?.id ?? null,
      resourceName: pickedResources[0]?.name ?? null,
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
    variantId?: string | null;
    addonIds?: string[] | null;
    requiresRoomType?: string | null;
    requiredTherapists: number;
    defaultTurnaroundMinutes: number;
    serviceBufferMinutes?: number | null;
    deliveryMode: SpaDeliveryMode;
    isConsultation?: boolean;
    preferredTherapistId?: string | null;
    preferredTherapistIds?: string[] | null;
    preferredRoomId?: string | null;
    preferredResourceId?: string | null;
    start: Date;
    bufferEnd: Date;
    strictPreferred?: boolean;
    excludeAppointmentId?: string | null;
    zoneTarget?: {
      zoneId?: string | null;
      country?: string | null;
      state?: string | null;
    } | null;
    autoAssign?: boolean;
    autoAssignStrategy?: "LEAST_BUSY" | "HIGHEST_RATED";
    allowUnassignedMobileFallback?: boolean;
  },
): Promise<{
  therapistIds: string[];
  chosenRoomId: string | null;
  chosenResourceId: string | null;
}> {
  const dayStart = new Date(params.start.getTime() - 24 * 60 * 60_000);
  const dayEnd = new Date(params.start.getTime() + 24 * 60 * 60_000);
  const turnaround = Math.max(params.serviceBufferMinutes ?? 0, params.defaultTurnaroundMinutes);

  const overlapping = await tx.spaAppointment.findMany({
    where: {
      spaLocationId: params.spaLocationId,
      scheduledStart: { gte: dayStart, lte: dayEnd },
      status: { notIn: ["CANCELLED", "NO_SHOW"] },
      ...(params.excludeAppointmentId ? { id: { not: params.excludeAppointmentId } } : {}),
    },
    include: {
      items: {
        include: {
          therapists: { select: { therapistId: true } },
          steps: { orderBy: { sequence: "asc" } },
        },
      },
    },
  });

  const { windows: busyWindows, load } = buildPublicBusyWindows(overlapping, turnaround);
  const startMs = params.start.getTime();
  const bufEndMs = params.bufferEnd.getTime();
  const needed = Math.max(1, params.requiredTherapists || 1);

  const serviceSteps = await tx.spaServiceStep.findMany({
    where: { spaServiceId: params.serviceId, spaLocationId: params.spaLocationId, isActive: true },
    orderBy: [{ sequence: "asc" }],
  });
  const selectedSteps = selectSpaStepsForSelection(serviceSteps, { variantId: params.variantId ?? null });
  const hasExplicitSteps = selectedSteps.some((step) => Number(step.durationMinutes || 0) > 0);
  const therapistWindows: Array<{ start: number; end: number }> = [];
  if (hasExplicitSteps) {
    let cursor = startMs;
    for (const step of selectedSteps) {
      const stepMs = Math.max(1, Number(step.durationMinutes || 0)) * 60_000;
      if (step.holdsTherapist !== false) {
        therapistWindows.push({ start: cursor, end: cursor + stepMs });
      }
      cursor += stepMs;
    }
    if (therapistWindows.length > 0) {
      therapistWindows[therapistWindows.length - 1].end = Math.max(
        therapistWindows[therapistWindows.length - 1].end,
        bufEndMs,
      );
    }
  }
  if (therapistWindows.length === 0) {
    therapistWindows.push({ start: startMs, end: bufEndMs });
  }

  const allTherapists = await tx.spaTherapist.findMany({
    where: { spaLocationId: params.spaLocationId, isActive: true },
    include: { qualifiedServices: { select: { serviceId: true } } },
  });

  const matchesZone = (t: any): boolean => {
    const target = params.zoneTarget;
    if (!target || (!target.zoneId && !target.country && !target.state)) return true;
    const assigned = Array.isArray(t.assignedZoneIds)
      ? t.assignedZoneIds.filter((z: unknown) => typeof z === "string" && z.trim().length > 0)
      : [];
    if (assigned.length > 0) {
      if (!target.zoneId) return false;
      return assigned.includes(target.zoneId);
    }
    if (t.serviceCountry && target.country) {
      if (String(t.serviceCountry).trim().toLowerCase() !== String(target.country).trim().toLowerCase()) {
        return false;
      }
    }
    if (t.serviceState && target.state) {
      if (String(t.serviceState).trim().toLowerCase() !== String(target.state).trim().toLowerCase()) {
        return false;
      }
    }
    return true;
  };

  const isTherapistFree = (tid: string) =>
    !busyWindows.some(
      (w) =>
        w.therapistIds.includes(tid) &&
        therapistWindows.some((win) => windowsOverlap(win.start, win.end, w.start, w.end)),
    );

  const pickedIds: string[] = [];
  const requestedIds = Array.from(
    new Set([...(params.preferredTherapistIds ?? []), ...(params.preferredTherapistId ? [params.preferredTherapistId] : [])]),
  );

  for (const tid of requestedIds) {
    if (!tid) continue;
    const candidate = allTherapists.find((t: any) => t.id === tid);
    if (candidate && !matchesZone(candidate)) {
      if (params.strictPreferred && !params.allowUnassignedMobileFallback) {
        throw new Error("Selected specialist does not cover your selected zone");
      }
      continue;
    }
    if (!isTherapistFree(tid)) {
      if (params.strictPreferred) throw new Error("Selected therapist is no longer free at that time");
      continue;
    }
    pickedIds.push(tid);
  }

  const shouldAutoAssign = params.autoAssign !== false;
  if (shouldAutoAssign && pickedIds.length < needed) {
    const strategy = params.autoAssignStrategy ?? "LEAST_BUSY";
    const qualified = allTherapists
      .filter(
        (t: any) =>
          !pickedIds.includes(t.id) &&
          matchesZone(t) &&
          (t.qualifiedServices.length === 0 || t.qualifiedServices.some((q: any) => q.serviceId === params.serviceId)) &&
          isTherapistFree(t.id),
      )
      .sort((a: any, b: any) => {
        const loadDiff = (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0);
        const ratingDiff = Number(b.consultantRatingAvg ?? 0) - Number(a.consultantRatingAvg ?? 0);
        if (strategy === "HIGHEST_RATED") {
          return ratingDiff !== 0 ? ratingDiff : loadDiff;
        }
        return loadDiff !== 0 ? loadDiff : ratingDiff;
      });

    for (const q of qualified) {
      if (pickedIds.length >= needed) break;
      pickedIds.push(q.id);
    }
  }

  if (params.strictPreferred && pickedIds.length < needed && !params.allowUnassignedMobileFallback) {
    throw new Error(
      needed > 1
        ? `Only ${pickedIds.length} of ${needed} required therapists are available for this slot`
        : "No qualified therapist is available for this slot",
    );
  }

  let chosenRoomId: string | null = null;
  let chosenResourceId: string | null = null;
  if (!params.isConsultation && params.deliveryMode === "IN_SPA") {
    const requirements = await tx.spaServiceResourceRequirement.findMany({
      where: { spaLocationId: params.spaLocationId, spaServiceId: params.serviceId },
    });
    const selectedRequirements = selectSpaResourceRequirements(requirements, {
      variantId: params.variantId ?? null,
      addonIds: params.addonIds ?? [],
    });

    if (selectedRequirements.length > 0) {
      const resources = await tx.spaResource.findMany({
        where: { spaLocationId: params.spaLocationId, isActive: true, status: { not: "MAINTENANCE" } },
        orderBy: [{ name: "asc" }],
      });
      const isResourceFree = (resourceId: string) =>
        !busyWindows.some(
          (w: any) => w.resourceId === resourceId && windowsOverlap(startMs, bufEndMs, w.start, w.end),
        );
      const chosenIds = new Set<string>();
      for (const req of selectedRequirements) {
        const needed = Math.max(1, Number(req.quantity ?? 1));
        let candidates = resources.filter((r: any) => {
          if (req.resourceId) return r.id === req.resourceId;
          if (req.allowFallback) return true;
          return r.kind === req.resourceKind;
        });
        if (req.resourceId && candidates.length === 0 && req.allowFallback) {
          candidates = resources.filter((r: any) => r.kind === req.resourceKind);
        }
        const free = candidates.filter((r: any) => !chosenIds.has(r.id) && isResourceFree(r.id));
        if (free.length < needed) {
          throw new Error(
            `No free ${String(req.resourceKind).toLowerCase().replace(/_/g, " ")} is available for this slot`,
          );
        }
        chosenIds.add(free[0].id);
        if (!chosenResourceId) chosenResourceId = free[0].id;
      }
      if (params.preferredResourceId && !chosenIds.has(params.preferredResourceId)) {
        if (params.strictPreferred) {
          throw new Error("Selected station is no longer available for this slot");
        }
      }
      const primaryResource = resources.find((r: any) => r.id === chosenResourceId) ?? null;
      if (primaryResource?.legacyRoomId) {
        chosenRoomId = primaryResource.legacyRoomId;
      }
    } else {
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
  }

  return { therapistIds: pickedIds, chosenRoomId, chosenResourceId };
}
