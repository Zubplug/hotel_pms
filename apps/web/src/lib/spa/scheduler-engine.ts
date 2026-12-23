import type {
  SlotSuggestion,
  SpaAppointmentItemLite,
  SpaAppointmentLite,
  SpaResourceLite,
  SpaRoomLite,
  SpaServiceLite,
  SpaTherapistLite,
} from './phase2-types';
import { selectSpaResourceRequirements, selectSpaStepsForSelection } from '@hotel-pms/types';

export type OperatingHoursDay = {
  open: string;
  close: string;
  closed?: boolean;
};

export type OperatingHoursMap = Record<string, OperatingHoursDay>;

export type RankedSlotSuggestion = SlotSuggestion & {
  endIso: string;
  score: number;
  matchReasons: string[];
  roomStatus: string;
  therapistLoadToday: number;
  therapistIds?: string[];
  therapistNames?: string[];
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

export function windowsOverlapMs(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && endA > startB;
}

function parseHmOnDate(dateStr: string, hm: string): number {
  const [hStr, mStr] = hm.split(':');
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return Number.NaN;
  d.setHours(Number(hStr || 0), Number(mStr || 0), 0, 0);
  return d.getTime();
}

export function resolveOperatingWindowForDate(
  dateStr: string,
  operatingHours?: OperatingHoursMap | null,
): { startMs: number; endMs: number } | null {
  const probe = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(probe.getTime())) return null;
  const weekday = WEEKDAYS[probe.getDay()];
  const dayCfg = operatingHours?.[weekday];
  if (dayCfg?.closed) return null;

  const openHm = dayCfg?.open || '09:00';
  const closeHm = dayCfg?.close || '21:00';
  const startMs = parseHmOnDate(dateStr, openHm);
  const endMs = parseHmOnDate(dateStr, closeHm);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return null;
  }
  return { startMs, endMs };
}

/**
 * Intelligent multi-factor slot recommender:
 * - Respects location operatingHours & closed days
 * - Checks therapist qualification, specialties, walk-in flag & workload balance
 * - Enforces conflict-free windows including treatment buffer & location turnaround
 * - Checks room type & prefers immediately AVAILABLE rooms for near-term bookings
 */
export function recommendIntelligentSlots(params: {
  dateStr: string;
  service: SpaServiceLite;
  variantId?: string | null;
  addonIds?: string[] | null;
  therapists: SpaTherapistLite[];
  rooms: SpaRoomLite[];
  resources?: SpaResourceLite[];
  appointments: SpaAppointmentLite[];
  operatingHours?: OperatingHoursMap | null;
  defaultTurnaroundMinutes?: number;
  preferredTherapistId?: string | null;
  preferredTimeHm?: string | null;
  deliveryMode?: string | null;
  isConsultation?: boolean;
  bookingSource?: 'WALK_IN' | 'PHONE' | 'FRONT_DESK' | 'ONLINE' | string;
  limit?: number;
  nowMs?: number;
}): RankedSlotSuggestion[] {
  const {
    dateStr,
    service,
    therapists,
    rooms,
    appointments,
    operatingHours,
    defaultTurnaroundMinutes = 15,
    preferredTherapistId,
    preferredTimeHm,
    deliveryMode = 'IN_SPA',
    isConsultation: isConsultationParam,
    bookingSource,
    limit = 8,
    nowMs = Date.now(),
  } = params;

  const window = resolveOperatingWindowForDate(dateStr, operatingHours);
  if (!window) return [];

  const isOffSite = Boolean(deliveryMode && deliveryMode !== 'IN_SPA');
  const isConsultation = isConsultationParam === true || (service as { isConsultation?: boolean }).isConsultation === true;
  const requiredTherapists = Math.max(1, Number(service.requiredTherapists ?? 1));

  let allActiveTherapists = therapists.filter((t) => t.isActive !== false);
  if (bookingSource === 'WALK_IN') {
    const walkInReady = allActiveTherapists.filter((t) => (t as { acceptingWalkIns?: boolean }).acceptingWalkIns !== false);
    if (walkInReady.length > 0) allActiveTherapists = walkInReady;
  }

  const allQualified = allActiveTherapists.filter(
    (t) => !t.services || t.services.length === 0 || t.services.some((s) => s.spaServiceId === service.id),
  );
  const fullPool = allQualified.length > 0 ? allQualified : allActiveTherapists;

  let therapistPool = fullPool;
  if (preferredTherapistId) {
    const pref = fullPool.filter((t) => t.id === preferredTherapistId);
    if (pref.length > 0) therapistPool = pref;
  }

  const activeRooms = rooms.filter((r) => r.isActive !== false && r.status !== 'MAINTENANCE');
  const matchingRooms = service.requiresRoomType
    ? activeRooms.filter((r) => !r.roomType || r.roomType === service.requiresRoomType)
    : activeRooms;
  const roomPool = matchingRooms.length > 0 ? matchingRooms : activeRooms;
  const activeResources = (params.resources ?? []).filter(
    (r) => r.isActive !== false && r.status !== 'MAINTENANCE',
  );

  if (
    therapistPool.length === 0 ||
    fullPool.length < requiredTherapists ||
    (!isOffSite && !isConsultation && roomPool.length === 0 && activeResources.length === 0)
  ) {
    return [];
  }

  const serviceAny = service as SpaServiceLite & {
    variants?: Array<{ id: string; isDefault?: boolean; durationMinutes?: number | null; bufferMinutes?: number | null; isActive?: boolean }>;
    addonLinks?: Array<{ addon?: { id: string; durationMinutes?: number | null; bufferMinutes?: number | null; isActive?: boolean } | null }>;
  };
  const activeVariants = (serviceAny.variants ?? []).filter((v) => v.isActive !== false);
  const selectedVariant = params.variantId
    ? activeVariants.find((v) => v.id === params.variantId)
    : activeVariants.find((v) => v.isDefault) ?? activeVariants[0];
  const selectedAddonIds = new Set(params.addonIds ?? []);
  const selectedAddons = (serviceAny.addonLinks ?? [])
    .map((link) => link.addon)
    .filter((addon) => Boolean(addon && addon.isActive !== false && selectedAddonIds.has(addon.id)))
    .map(
      (addon) =>
        addon as { id: string; durationMinutes?: number | null; bufferMinutes?: number | null; isActive?: boolean },
    );
  const addonDurationMinutes = selectedAddons.reduce((sum, addon) => sum + Number(addon.durationMinutes ?? 0), 0);
  const addonBufferMinutes = selectedAddons.reduce((sum, addon) => sum + Number(addon.bufferMinutes ?? 0), 0);
  const serviceSteps = selectSpaStepsForSelection((service as SpaServiceLite & { steps?: Array<{ sequence?: number; name: string; durationMinutes: number; holdsTherapist?: boolean; holdsResource?: boolean; variantId?: string | null; isActive?: boolean }> }).steps ?? [], {
    variantId: selectedVariant?.id ?? params.variantId ?? null,
  });
  const explicitStepMinutes = serviceSteps.reduce(
    (sum, step) => sum + Math.max(0, Number(step.durationMinutes || 0)),
    0,
  );
  const hasExplicitSteps = explicitStepMinutes > 0;
  const effectiveDurationMinutes = hasExplicitSteps
    ? explicitStepMinutes + addonDurationMinutes
    : Number(selectedVariant?.durationMinutes ?? service.durationMinutes ?? 60) + addonDurationMinutes;
  const durationMs = Math.max(1, effectiveDurationMinutes) * 60_000;
  const bufferMinutes = Math.max(
    Number(selectedVariant?.bufferMinutes ?? service.bufferMinutes ?? 0) + addonBufferMinutes,
    defaultTurnaroundMinutes,
  );
  const bufferMs = bufferMinutes * 60_000;

  const selectedRequirements = isOffSite || isConsultation
    ? []
    : selectSpaResourceRequirements(service.resourceRequirements ?? [], {
        variantId: selectedVariant?.id ?? params.variantId ?? null,
        addonIds: Array.from(selectedAddonIds),
      });
  const hasResourceRequirements = selectedRequirements.length > 0;

  const findFreeResourcesForSlot = (startMs: number, endWithBufferMs: number, isNearTerm: boolean) => {
    const picked: SpaResourceLite[] = [];
    for (const req of selectedRequirements) {
      const needed = Math.max(1, Number(req.quantity ?? 1));
      const kindPool = activeResources.filter((r) => r.kind === req.resourceKind);
      let candidates = req.resourceId ? kindPool.filter((r) => r.id === req.resourceId) : kindPool;
      if (req.resourceId && candidates.length === 0 && req.allowFallback) candidates = kindPool;
      if (candidates.length === 0 && req.allowFallback) candidates = activeResources;
      const free = candidates.filter(
        (r) =>
          !picked.some((p) => p.id === r.id) &&
          (!isNearTerm || r.status !== 'OCCUPIED') &&
          !occupiedWindows.some(
            (w) => w.resourceId === r.id && windowsOverlapMs(startMs, endWithBufferMs, w.start, w.end),
          ),
      );
      if (free.length < needed) return null;
      picked.push(...free.slice(0, needed));
    }
    return picked;
  };

  const occupiedWindows: Array<{ therapistId?: string | null; roomId?: string | null; resourceId?: string | null; start: number; end: number }> = [];
  const therapistLoad = new Map<string, number>();

  for (const app of appointments) {
    if (app.status === 'CANCELLED' || app.status === 'NO_SHOW') continue;
    for (const item of app.items ?? []) {
      if (item.status === 'CANCELLED') continue;
      const st = new Date(item.scheduledStart).getTime();
      const itemBuffer = Math.max(item.bufferMinutes ?? 0, defaultTurnaroundMinutes);
      const en = new Date(item.scheduledEnd).getTime() + itemBuffer * 60_000;
      if (Number.isNaN(st) || Number.isNaN(en)) continue;
      const itemSteps = item.steps ?? [];
      const assignedIds = Array.from(
        new Set(
          [
            item.therapistId,
            ...(item.therapists?.map((t) => t.therapistId) ?? []),
          ].filter((id): id is string => Boolean(id)),
        ),
      );
      if (itemSteps.length > 0) {
        // Room and station stay held for the full item time. The therapist stays held only for active step windows.
        if (item.roomId || item.resourceId) {
          occupiedWindows.push({ therapistId: null, roomId: item.roomId, resourceId: item.resourceId ?? null, start: st, end: en });
        }
        const stepTids = new Set<string>();
        for (const step of itemSteps) {
          const stepStart = new Date(step.scheduledStart).getTime();
          const stepEnd = new Date(step.scheduledEnd).getTime();
          if (Number.isNaN(stepStart) || Number.isNaN(stepEnd)) continue;
          if (step.therapistId) {
            occupiedWindows.push({ therapistId: step.therapistId, roomId: null, resourceId: null, start: stepStart, end: stepEnd });
            stepTids.add(step.therapistId);
          }
        }
        const loadTids = stepTids.size > 0 ? Array.from(stepTids) : assignedIds;
        for (const tid of loadTids) {
          therapistLoad.set(tid, (therapistLoad.get(tid) ?? 0) + 1);
        }
      } else if (assignedIds.length === 0) {
        occupiedWindows.push({ therapistId: null, roomId: item.roomId, resourceId: item.resourceId ?? null, start: st, end: en });
      } else {
        for (const tid of assignedIds) {
          occupiedWindows.push({ therapistId: tid, roomId: item.roomId, resourceId: item.resourceId ?? null, start: st, end: en });
          therapistLoad.set(tid, (therapistLoad.get(tid) ?? 0) + 1);
        }
      }
    }
  }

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
    if (windows.length > 0) {
      windows[windows.length - 1].end += addonDurationMinutes * 60_000 + bufferMs;
    }
    return windows;
  };

  const preferredMs = preferredTimeHm ? parseHmOnDate(dateStr, preferredTimeHm) : Number.NaN;
  const treatmentTypeUpper = (service.treatmentType || '').toUpperCase();
  const targetWeekday = new Date(`${dateStr}T12:00:00`).getDay();

  const therapistShiftById = new Map<string, { startMs: number; endMs: number } | null>();
  for (const th of fullPool) {
    const dayShift = th.schedules?.find((s) => s.dayOfWeek === targetWeekday);
    if (!dayShift) continue;
    if (!dayShift.isWorking) {
      therapistShiftById.set(th.id, null);
      continue;
    }
    const shStart = parseHmOnDate(dateStr, dayShift.startTime || '09:00');
    const shEnd = parseHmOnDate(dateStr, dayShift.endTime || '18:00');
    if (Number.isNaN(shStart) || Number.isNaN(shEnd) || shEnd <= shStart) {
      therapistShiftById.set(th.id, null);
    } else {
      therapistShiftById.set(th.id, { startMs: shStart, endMs: shEnd });
    }
  }

  const candidates: RankedSlotSuggestion[] = [];
  for (let startMs = window.startMs; startMs + durationMs <= window.endMs; startMs += 30 * 60_000) {
    if (startMs < nowMs - 10 * 60_000) continue;
    const endTreatmentMs = startMs + durationMs;
    const endWithBufferMs = endTreatmentMs + bufferMs;
    const isNearTerm = startMs - nowMs <= 45 * 60_000;

    // Pick the single best therapist+room pairing for this time slot so suggestions cover varied times cleanly.
    let bestForSlot: RankedSlotSuggestion | null = null;

    const slotTherapistWindows = buildTherapistWindowsForStart(startMs);
    const isTherapistFreeForSlot = (th: SpaTherapistLite) => {
      if (therapistShiftById.has(th.id)) {
        const shift = therapistShiftById.get(th.id);
        if (!shift || startMs < shift.startMs || endTreatmentMs > shift.endMs) {
          return false;
        }
      }
      const onLeave = (th.leaves ?? []).some((lv) => {
        if (lv.status && lv.status !== 'APPROVED') return false;
        const lvStart = new Date(lv.startsAt).getTime();
        const lvEnd = new Date(lv.endsAt).getTime();
        return !Number.isNaN(lvStart) && !Number.isNaN(lvEnd) && windowsOverlapMs(startMs, endWithBufferMs, lvStart, lvEnd);
      });
      if (onLeave) return false;

      const windowsToCheck = slotTherapistWindows.length > 0 ? slotTherapistWindows : [{ start: startMs, end: endWithBufferMs }];
      return !occupiedWindows.some(
        (w) =>
          w.therapistId === th.id &&
          windowsToCheck.some((win) => windowsOverlapMs(win.start, win.end, w.start, w.end)),
      );
    };

    for (const therapist of therapistPool) {
      if (!isTherapistFreeForSlot(therapist)) continue;

      const coTherapists =
        requiredTherapists > 1
          ? fullPool
              .filter((t) => t.id !== therapist.id && isTherapistFreeForSlot(t))
              .sort((a, b) => (therapistLoad.get(a.id) ?? 0) - (therapistLoad.get(b.id) ?? 0))
              .slice(0, requiredTherapists - 1)
          : [];

      if (1 + coTherapists.length < requiredTherapists) continue;

      let freeRoom: SpaRoomLite | null = null;
      let pickedResources: SpaResourceLite[] = [];
      if (!isOffSite && !isConsultation) {
        if (hasResourceRequirements) {
          const matchedResources = findFreeResourcesForSlot(startMs, endWithBufferMs, isNearTerm);
          if (!matchedResources) continue;
          pickedResources = matchedResources;
          const legacyRoomId = matchedResources[0]?.legacyRoomId ?? null;
          freeRoom = legacyRoomId ? rooms.find((r) => r.id === legacyRoomId) ?? null : null;
        } else {
          const sortedRooms = [...roomPool].sort((a, b) => {
            const scoreA = a.status === 'AVAILABLE' ? 2 : a.status === 'CLEANING' ? 1 : 0;
            const scoreB = b.status === 'AVAILABLE' ? 2 : b.status === 'CLEANING' ? 1 : 0;
            return scoreB - scoreA;
          });

          freeRoom =
            sortedRooms.find(
              (r) =>
                (!isNearTerm || r.status !== 'OCCUPIED') &&
                !occupiedWindows.some((w) => w.roomId === r.id && windowsOverlapMs(startMs, endWithBufferMs, w.start, w.end)),
            ) ?? null;
          if (!freeRoom) continue;
        }
      }

      const loadToday = therapistLoad.get(therapist.id) ?? 0;
      const reasons: string[] = [];
      let score = 50;

      if (preferredTherapistId && therapist.id === preferredTherapistId) {
        score += 30;
        reasons.push('Preferred Therapist');
      }
      const hasExplicitSkill = Boolean(therapist.services?.some((s) => s.spaServiceId === service.id));
      const hasSpecialty = Boolean(
        treatmentTypeUpper &&
          therapist.specialties?.some((sp) => sp.toUpperCase().includes(treatmentTypeUpper.replace('_', ' '))),
      );
      if (hasExplicitSkill || hasSpecialty) {
        score += 15;
        reasons.push('Qualified Match');
      }

      const loadBonus = Math.max(0, 20 - loadToday * 4);
      score += loadBonus;
      if (loadToday <= 1) reasons.push('Balanced Workload');

      if (pickedResources.length > 0) {
        score += 10;
        reasons.push('Station Ready');
      } else if (freeRoom?.status === 'AVAILABLE') {
        score += 10;
        reasons.push('Room Ready');
      } else if (isOffSite) {
        score += 10;
        reasons.push('Off-Site Dispatch Ready');
      }

      if (requiredTherapists > 1) {
        reasons.push(`${requiredTherapists} Practitioners Matched`);
      }

      if (!Number.isNaN(preferredMs)) {
        const diffMins = Math.abs(startMs - preferredMs) / 60_000;
        if (diffMins <= 30) {
          score += 15;
          reasons.push('Matches Target Time');
        } else if (diffMins <= 90) {
          score += 6;
        }
      }

      const startDate = new Date(startMs);
      const endDate = new Date(endTreatmentMs);
      const allAssigned = [therapist, ...coTherapists];
      const candidate: RankedSlotSuggestion = {
        startIso: startDate.toISOString(),
        endIso: endDate.toISOString(),
        label: startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        therapistId: therapist.id,
        therapistName: allAssigned.map((t) => t.displayName).join(' + '),
        therapistIds: allAssigned.map((t) => t.id),
        therapistNames: allAssigned.map((t) => t.displayName),
        roomId: freeRoom?.id ?? pickedResources[0]?.legacyRoomId ?? '',
        roomName:
          freeRoom?.name ??
          pickedResources[0]?.name ??
          (deliveryMode === 'HOTEL_ROOM' ? 'Hotel Room Dispatch' : deliveryMode === 'OFFICE_SERVICE' ? 'Office Callout' : 'Home Service Dispatch'),
        resourceId: pickedResources[0]?.id ?? null,
        resourceName: pickedResources[0]?.name ?? null,
        roomStatus: freeRoom?.status ?? 'OFF_SITE',
        therapistLoadToday: loadToday,
        score,
        matchReasons: reasons.length > 0 ? reasons : ['Turnaround Verified'],
      };

      if (!bestForSlot || candidate.score > bestForSlot.score) {
        bestForSlot = candidate;
      }
    }

    if (bestForSlot) {
      candidates.push(bestForSlot);
    }
  }

  return candidates
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return new Date(a.startIso).getTime() - new Date(b.startIso).getTime();
    })
    .slice(0, limit);
}

export type CommandCenterSessionRow = {
  appointment: SpaAppointmentLite;
  item: SpaAppointmentItemLite;
  delayMinutes?: number;
};

export type CommandCenterState = {
  counts: {
    appointmentsToday: number;
    waitingGuests: number;
    activeTreatments: number;
    delayedAppointments: number;
    completedAwaitingCheckout: number;
    availableTherapists: number;
    workingTherapists: number;
    availableRooms: number;
    occupiedRooms: number;
    cleaningRooms: number;
    roomUtilizationPct: number;
  };
  delayedQueue: CommandCenterSessionRow[];
  waitingQueue: CommandCenterSessionRow[];
  activeSessions: CommandCenterSessionRow[];
  upcomingQueue: SpaAppointmentLite[];
  awaitingCheckout: SpaAppointmentLite[];
  therapistStatuses: Array<{
    id: string;
    displayName: string;
    specialties: string[];
    status: 'IN_SESSION' | 'AVAILABLE';
    bookingsToday: number;
    currentService?: string | null;
  }>;
};

/**
 * Pure operational board aggregator for the Spa Manager Command Center.
 */
export function computeCommandCenterState(params: {
  appointments: SpaAppointmentLite[];
  therapists: SpaTherapistLite[];
  rooms: SpaRoomLite[];
  nowMs?: number;
}): CommandCenterState {
  const { appointments, therapists, rooms, nowMs = Date.now() } = params;

  const delayedQueue: CommandCenterSessionRow[] = [];
  const waitingQueue: CommandCenterSessionRow[] = [];
  const activeSessions: CommandCenterSessionRow[] = [];
  const upcomingQueue: SpaAppointmentLite[] = [];
  const awaitingCheckout: SpaAppointmentLite[] = [];

  const busyTherapistMap = new Map<string, string>();
  const therapistBookingCounts = new Map<string, number>();
  let nonCancelledApps = 0;

  for (const app of appointments) {
    if (app.status === 'CANCELLED' || app.status === 'NO_SHOW') continue;
    nonCancelledApps += 1;

    const startMs = new Date(app.scheduledStart).getTime();
    const delayMins = !Number.isNaN(startMs) ? Math.floor((nowMs - startMs) / 60_000) : 0;

    if (app.status === 'COMPLETED' && !app.posOrderId) {
      awaitingCheckout.push(app);
    }

    if ((app.status === 'BOOKED' || app.status === 'CONFIRMED') && !Number.isNaN(startMs) && startMs >= nowMs) {
      upcomingQueue.push(app);
    }

    for (const item of app.items ?? []) {
      if (item.status === 'CANCELLED') continue;
      if (item.therapistId) {
        therapistBookingCounts.set(item.therapistId, (therapistBookingCounts.get(item.therapistId) ?? 0) + 1);
      }

      const sessStatus = item.session?.status || item.status;
      if (sessStatus === 'IN_PROGRESS' || sessStatus === 'PAUSED') {
        activeSessions.push({ appointment: app, item });
        if (item.therapistId) {
          busyTherapistMap.set(item.therapistId, item.service?.name || 'Active Treatment');
        }
      } else if (app.status === 'CHECKED_IN' && sessStatus === 'READY') {
        waitingQueue.push({ appointment: app, item, delayMinutes: Math.max(0, delayMins) });
      } else if ((app.status === 'BOOKED' || app.status === 'CONFIRMED') && delayMins >= 5) {
        delayedQueue.push({ appointment: app, item, delayMinutes: delayMins });
      }
    }
  }

  upcomingQueue.sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime());

  const activeTherapists = therapists.filter((t) => t.isActive !== false);
  const therapistStatuses = activeTherapists.map((t) => {
    const currentService = busyTherapistMap.get(t.id) ?? null;
    return {
      id: t.id,
      displayName: t.displayName,
      specialties: t.specialties ?? [],
      status: currentService ? ('IN_SESSION' as const) : ('AVAILABLE' as const),
      bookingsToday: therapistBookingCounts.get(t.id) ?? 0,
      currentService,
    };
  });

  const activeRooms = rooms.filter((r) => r.isActive !== false);
  const availableRooms = activeRooms.filter((r) => r.status === 'AVAILABLE').length;
  const occupiedRooms = activeRooms.filter((r) => r.status === 'OCCUPIED').length;
  const cleaningRooms = activeRooms.filter((r) => r.status === 'CLEANING').length;
  const roomUtilizationPct =
    activeRooms.length > 0 ? Math.round((occupiedRooms / activeRooms.length) * 100) : 0;

  return {
    counts: {
      appointmentsToday: nonCancelledApps,
      waitingGuests: waitingQueue.length,
      activeTreatments: activeSessions.length,
      delayedAppointments: delayedQueue.length,
      completedAwaitingCheckout: awaitingCheckout.length,
      availableTherapists: therapistStatuses.filter((t) => t.status === 'AVAILABLE').length,
      workingTherapists: therapistStatuses.filter((t) => t.status === 'IN_SESSION').length,
      availableRooms,
      occupiedRooms,
      cleaningRooms,
      roomUtilizationPct,
    },
    delayedQueue,
    waitingQueue,
    activeSessions,
    upcomingQueue,
    awaitingCheckout,
    therapistStatuses,
  };
}
