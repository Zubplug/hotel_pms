import prisma from '@hotel-pms/db';
import type { TherapistAuthContext } from './therapist-auth';

export type TherapistAppointmentFilter =
  | 'all'
  | 'today'
  | 'upcoming'
  | 'waiting'
  | 'checked_in'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type TherapistScheduleItem = {
  id: string;
  appointmentId: string;
  appointmentNumber: string;
  appointmentStatus: string;
  itemStatus: string;
  sessionId: string | null;
  sessionStatus: string | null;
  sessionStartedAt: string | null;
  sessionPausedAt: string | null;
  sessionTotalPausedSeconds: number;
  sessionCompletedAt: string | null;
  customerName: string;
  customerType: string;
  customerPhone: string | null;
  roomNumberSnapshot: string | null;
  deliveryMode: string;
  serviceName: string;
  serviceCategory: string | null;
  variantName: string | null;
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  bufferMinutes: number;
  roomName: string | null;
  notes: string | null;
  cancelReason: string | null;
  source: string;
  hasConsentSigned: boolean;
  isConsultation: boolean;
};

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function startOfWeek(date: Date): Date {
  const d = startOfDay(date);
  const diff = (d.getDay() + 6) % 7; // Monday start
  d.setDate(d.getDate() - diff);
  return d;
}

function startOfMonth(date: Date): Date {
  const d = startOfDay(date);
  d.setDate(1);
  return d;
}

function therapistItemFilter(therapistId: string) {
  return {
    OR: [{ therapistId }, { therapists: { some: { therapistId } } }],
  };
}

function mapItemToSchedule(row: any): TherapistScheduleItem {
  const app = row.appointment;
  const serviceName =
    row.serviceNameSnapshot || row.service?.name || 'Spa Treatment';
  const variantName = row.variantNameSnapshot || row.variant?.name || null;
  const consents = Array.isArray(app?.consents) ? app.consents : [];
  return {
    id: row.id,
    appointmentId: row.appointmentId,
    appointmentNumber: app?.appointmentNumber ?? '',
    appointmentStatus: app?.status ?? row.status,
    itemStatus: row.status,
    sessionId: row.session?.id ?? null,
    sessionStatus: row.session?.status ?? null,
    sessionStartedAt: row.session?.startedAt ? new Date(row.session.startedAt).toISOString() : null,
    sessionPausedAt: row.session?.pausedAt ? new Date(row.session.pausedAt).toISOString() : null,
    sessionTotalPausedSeconds: Number(row.session?.totalPausedSeconds ?? 0),
    sessionCompletedAt: row.session?.completedAt ? new Date(row.session.completedAt).toISOString() : null,
    customerName: app?.customerName ?? 'Guest',
    customerType: app?.customerType ?? 'EXTERNAL',
    customerPhone: app?.customerPhone ?? null,
    roomNumberSnapshot: app?.roomNumberSnapshot ?? null,
    deliveryMode: app?.deliveryMode ?? 'IN_SPA',
    serviceName,
    serviceCategory: row.service?.category?.name ?? row.departmentSnapshot ?? null,
    variantName,
    scheduledStart: new Date(row.scheduledStart).toISOString(),
    scheduledEnd: new Date(row.scheduledEnd).toISOString(),
    durationMinutes: Number(row.durationMinutes ?? 0),
    bufferMinutes: Number(row.bufferMinutes ?? 0),
    roomName: row.room?.name ?? null,
    notes: app?.notes ?? null,
    cancelReason: app?.cancelReason ?? null,
    source: app?.source ?? 'WALK_IN',
    hasConsentSigned: consents.some((c: any) => Boolean(c.signedAt)),
    isConsultation: Boolean(app?.consultationChannel),
  };
}

const ITEM_INCLUDE = {
  appointment: {
    select: {
      id: true,
      appointmentNumber: true,
      status: true,
      source: true,
      customerType: true,
      customerName: true,
      customerPhone: true,
      roomNumberSnapshot: true,
      deliveryMode: true,
      notes: true,
      cancelReason: true,
      consultationChannel: true,
      consents: { select: { id: true, signedAt: true } },
    },
  },
  service: {
    select: {
      id: true,
      name: true,
      category: { select: { name: true } },
    },
  },
  variant: { select: { name: true } },
  room: { select: { id: true, name: true } },
  session: {
    select: {
      id: true,
      status: true,
      startedAt: true,
      pausedAt: true,
      totalPausedSeconds: true,
      completedAt: true,
    },
  },
} as const;

export async function getTherapistDashboardData(ctx: TherapistAuthContext) {
  const now = new Date();
  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);
  const weekStart = startOfWeek(now);
  const monthStart = startOfMonth(now);
  const upcomingEnd = endOfDay(new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000));

  const notifications = await prisma.notification.findMany({
    where: {
      organizationId: ctx.organizationId,
      recipientType: 'staff',
      recipientId: ctx.userId,
      OR: [{ propertyId: ctx.propertyId }, { propertyId: null }],
    },
    orderBy: { createdAt: 'desc' },
    take: 8,
    select: {
      id: true,
      subject: true,
      body: true,
      priority: true,
      category: true,
      readAt: true,
      action: true,
      createdAt: true,
    },
  });

  if (!ctx.therapistId) {
    return {
      linked: false,
      kpis: {
        todayAppointments: 0,
        upcomingTreatments: 0,
        completedToday: 0,
        activeSessions: 0,
        pendingTreatments: 0,
        cancelledOrNoShow: 0,
        todayTreatmentMinutes: 0,
        weekCompletedCount: 0,
        weekTreatmentMinutes: 0,
        monthCompletedCount: 0,
        monthTreatmentMinutes: 0,
      },
      nextAppointment: null,
      activeSession: null,
      todaySchedule: [] as TherapistScheduleItem[],
      upcomingAppointments: [] as TherapistScheduleItem[],
      notifications: notifications.map((n) => ({
        ...n,
        createdAt: n.createdAt.toISOString(),
        readAt: n.readAt ? n.readAt.toISOString() : null,
      })),
    };
  }

  const baseAppWhere = {
    organizationId: ctx.organizationId,
    propertyId: ctx.propertyId,
  };
  const ownerWhere = therapistItemFilter(ctx.therapistId);

  const [todayItemsRaw, upcomingItemsRaw, activeSessionRaw, weekItemsRaw, monthItemsRaw] =
    await Promise.all([
      prisma.spaAppointmentItem.findMany({
        where: {
          ...ownerWhere,
          appointment: baseAppWhere,
          scheduledStart: { gte: todayStart, lte: todayEnd },
        },
        include: ITEM_INCLUDE,
        orderBy: { scheduledStart: 'asc' },
      }),
      prisma.spaAppointmentItem.findMany({
        where: {
          ...ownerWhere,
          appointment: {
            ...baseAppWhere,
            status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
          },
          scheduledStart: { gt: now, lte: upcomingEnd },
        },
        include: ITEM_INCLUDE,
        orderBy: { scheduledStart: 'asc' },
        take: 10,
      }),
      prisma.spaAppointmentItem.findFirst({
        where: {
          ...ownerWhere,
          appointment: baseAppWhere,
          session: { status: { in: ['IN_PROGRESS', 'PAUSED'] } },
        },
        include: ITEM_INCLUDE,
        orderBy: { scheduledStart: 'asc' },
      }),
      prisma.spaAppointmentItem.findMany({
        where: {
          ...ownerWhere,
          appointment: { ...baseAppWhere, status: 'COMPLETED' },
          scheduledStart: { gte: weekStart, lte: todayEnd },
        },
        select: { durationMinutes: true },
      }),
      prisma.spaAppointmentItem.findMany({
        where: {
          ...ownerWhere,
          appointment: { ...baseAppWhere, status: 'COMPLETED' },
          scheduledStart: { gte: monthStart, lte: todayEnd },
        },
        select: { durationMinutes: true },
      }),
    ]);

  const todaySchedule = todayItemsRaw.map(mapItemToSchedule);
  const upcomingAppointments = upcomingItemsRaw.map(mapItemToSchedule);
  const activeSession = activeSessionRaw ? mapItemToSchedule(activeSessionRaw) : null;

  const cancelledOrNoShow = todaySchedule.filter((i) =>
    ['CANCELLED', 'NO_SHOW'].includes(i.appointmentStatus) || i.itemStatus === 'CANCELLED',
  ).length;
  const completedToday = todaySchedule.filter(
    (i) => i.sessionStatus === 'COMPLETED' || i.itemStatus === 'COMPLETED' || i.appointmentStatus === 'COMPLETED',
  ).length;
  const activeSessions = todaySchedule.filter(
    (i) => i.sessionStatus === 'IN_PROGRESS' || i.sessionStatus === 'PAUSED',
  ).length + (activeSession && !todaySchedule.some((i) => i.id === activeSession.id) ? 1 : 0);
  const pendingTreatments = todaySchedule.filter(
    (i) =>
      !['CANCELLED', 'NO_SHOW', 'COMPLETED'].includes(i.appointmentStatus) &&
      i.sessionStatus !== 'COMPLETED',
  ).length;
  const todayTreatmentMinutes = todaySchedule
    .filter((i) => !['CANCELLED', 'NO_SHOW'].includes(i.appointmentStatus))
    .reduce((sum, i) => sum + i.durationMinutes, 0);

  const nextAppointment =
    todaySchedule.find(
      (i) =>
        ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(i.appointmentStatus) &&
        i.sessionStatus !== 'COMPLETED' &&
        new Date(i.scheduledEnd).getTime() >= now.getTime(),
    ) ??
    upcomingAppointments[0] ??
    null;

  return {
    linked: true,
    kpis: {
      todayAppointments: todaySchedule.length,
      upcomingTreatments: upcomingAppointments.length,
      completedToday,
      activeSessions,
      pendingTreatments,
      cancelledOrNoShow,
      todayTreatmentMinutes,
      weekCompletedCount: weekItemsRaw.length,
      weekTreatmentMinutes: weekItemsRaw.reduce((sum, r) => sum + Number(r.durationMinutes ?? 0), 0),
      monthCompletedCount: monthItemsRaw.length,
      monthTreatmentMinutes: monthItemsRaw.reduce((sum, r) => sum + Number(r.durationMinutes ?? 0), 0),
    },
    nextAppointment,
    activeSession,
    todaySchedule,
    upcomingAppointments: upcomingAppointments.slice(0, 6),
    notifications: notifications.map((n) => ({
      ...n,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt ? n.readAt.toISOString() : null,
    })),
  };
}

export async function getTherapistScheduleData(
  ctx: TherapistAuthContext,
  range: { from: Date; to: Date },
) {
  if (!ctx.therapistId) {
    return {
      linked: false,
      items: [] as TherapistScheduleItem[],
      workingHours: [],
      leaves: [],
    };
  }

  const [itemsRaw, workingHours, leaves] = await Promise.all([
    prisma.spaAppointmentItem.findMany({
      where: {
        ...therapistItemFilter(ctx.therapistId),
        appointment: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
        },
        scheduledStart: { lte: range.to },
        scheduledEnd: { gte: range.from },
      },
      include: ITEM_INCLUDE,
      orderBy: { scheduledStart: 'asc' },
    }),
    prisma.spaTherapistSchedule.findMany({
      where: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        therapistId: ctx.therapistId,
      },
      orderBy: { dayOfWeek: 'asc' },
      select: {
        id: true,
        dayOfWeek: true,
        startTime: true,
        endTime: true,
        isWorking: true,
      },
    }),
    prisma.spaTherapistLeave.findMany({
      where: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        therapistId: ctx.therapistId,
        startsAt: { lte: range.to },
        endsAt: { gte: range.from },
        status: { not: 'CANCELLED' },
      },
      orderBy: { startsAt: 'asc' },
      select: {
        id: true,
        leaveType: true,
        startsAt: true,
        endsAt: true,
        reason: true,
        status: true,
      },
    }),
  ]);

  return {
    linked: true,
    items: itemsRaw.map(mapItemToSchedule),
    workingHours,
    leaves: leaves.map((l) => ({
      ...l,
      startsAt: l.startsAt.toISOString(),
      endsAt: l.endsAt.toISOString(),
    })),
  };
}

export async function getTherapistAppointments(
  ctx: TherapistAuthContext,
  options: {
    filter?: TherapistAppointmentFilter;
    search?: string | null;
    date?: string | null;
    limit?: number;
  },
) {
  if (!ctx.therapistId) {
    return { linked: false, items: [] as TherapistScheduleItem[], counts: {} as Record<string, number> };
  }

  const now = new Date();
  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);
  const filter = options.filter ?? 'all';
  const search = options.search?.trim() || '';

  const where: any = {
    ...therapistItemFilter(ctx.therapistId),
    appointment: {
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
    },
  };

  if (options.date && /^\d{4}-\d{2}-\d{2}$/.test(options.date)) {
    const parsed = new Date(`${options.date}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      where.scheduledStart = { gte: startOfDay(parsed), lte: endOfDay(parsed) };
    }
  } else if (filter === 'today') {
    where.scheduledStart = { gte: todayStart, lte: todayEnd };
  } else if (filter === 'upcoming') {
    where.scheduledStart = { gt: now };
    where.appointment.status = { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] };
  } else if (filter === 'waiting') {
    where.appointment.status = { in: ['PENDING', 'CONFIRMED'] };
  } else if (filter === 'checked_in') {
    where.appointment.status = 'CHECKED_IN';
  } else if (filter === 'in_progress') {
    where.OR = [
      { status: { in: ['IN_PROGRESS', 'PAUSED'] } },
      { session: { status: { in: ['IN_PROGRESS', 'PAUSED'] } } },
    ];
    where.AND = [therapistItemFilter(ctx.therapistId)];
    delete where.OR;
    where.AND = [
      therapistItemFilter(ctx.therapistId),
      {
        OR: [
          { status: { in: ['IN_PROGRESS', 'PAUSED'] } },
          { session: { status: { in: ['IN_PROGRESS', 'PAUSED'] } } },
        ],
      },
    ];
    delete (where as any).therapistId;
    delete (where as any).therapists;
  } else if (filter === 'completed') {
    where.appointment.status = 'COMPLETED';
  } else if (filter === 'cancelled') {
    where.appointment.status = 'CANCELLED';
  } else if (filter === 'no_show') {
    where.appointment.status = 'NO_SHOW';
  }

  if (search) {
    const existingAnd = Array.isArray(where.AND) ? where.AND : [];
    where.AND = [
      ...existingAnd,
      {
        OR: [
          { appointment: { customerName: { contains: search, mode: 'insensitive' } } },
          { appointment: { appointmentNumber: { contains: search, mode: 'insensitive' } } },
          { serviceNameSnapshot: { contains: search, mode: 'insensitive' } },
          { service: { name: { contains: search, mode: 'insensitive' } } },
        ],
      },
    ];
  }

  const [itemsRaw, countsRaw] = await Promise.all([
    prisma.spaAppointmentItem.findMany({
      where,
      include: ITEM_INCLUDE,
      orderBy: [{ scheduledStart: filter === 'completed' || filter === 'cancelled' || filter === 'no_show' ? 'desc' : 'asc' }],
      take: Math.min(Math.max(options.limit ?? 100, 1), 200),
    }),
    prisma.spaAppointmentItem.findMany({
      where: {
        ...therapistItemFilter(ctx.therapistId),
        appointment: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
        },
      },
      select: {
        status: true,
        scheduledStart: true,
        appointment: { select: { status: true } },
        session: { select: { status: true } },
      },
      take: 500,
    }),
  ]);

  const counts: Record<string, number> = {
    all: countsRaw.length,
    today: 0,
    upcoming: 0,
    waiting: 0,
    checked_in: 0,
    in_progress: 0,
    completed: 0,
    cancelled: 0,
    no_show: 0,
  };
  for (const r of countsRaw) {
    const appStatus = r.appointment?.status ?? r.status;
    const startMs = new Date(r.scheduledStart).getTime();
    if (startMs >= todayStart.getTime() && startMs <= todayEnd.getTime()) counts.today += 1;
    if (startMs > now.getTime() && ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(appStatus)) counts.upcoming += 1;
    if (['PENDING', 'CONFIRMED'].includes(appStatus)) counts.waiting += 1;
    if (appStatus === 'CHECKED_IN') counts.checked_in += 1;
    if (['IN_PROGRESS', 'PAUSED'].includes(r.session?.status ?? r.status)) counts.in_progress += 1;
    if (appStatus === 'COMPLETED') counts.completed += 1;
    if (appStatus === 'CANCELLED') counts.cancelled += 1;
    if (appStatus === 'NO_SHOW') counts.no_show += 1;
  }

  return {
    linked: true,
    items: itemsRaw.map(mapItemToSchedule),
    counts,
  };
}

export async function getTherapistAppointmentDetail(
  ctx: TherapistAuthContext,
  appointmentId: string,
) {
  if (!ctx.therapistId) {
    return null;
  }

  const appointment = await prisma.spaAppointment.findFirst({
    where: {
      id: appointmentId,
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      items: {
        some: therapistItemFilter(ctx.therapistId),
      },
    },
    include: {
      spaLocation: { select: { id: true, name: true } },
      guest: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          vipLevel: true,
          preferences: true,
          notes: true,
        },
      },
      items: {
        where: therapistItemFilter(ctx.therapistId),
        include: {
          service: {
            select: {
              id: true,
              name: true,
              description: true,
              category: { select: { name: true } },
              allowPause: true,
            },
          },
          variant: { select: { name: true } },
          room: { select: { id: true, name: true } },
          session: {
            select: {
              id: true,
              status: true,
              startedAt: true,
              pausedAt: true,
              totalPausedSeconds: true,
              completedAt: true,
              therapistNotes: true,
              recommendedProductNote: true,
            },
          },
          steps: {
            orderBy: { sequence: 'asc' },
            select: { id: true, sequence: true, nameSnapshot: true, status: true, durationMinutes: true },
          },
        },
        orderBy: { scheduledStart: 'asc' },
      },
      intakes: {
        orderBy: { capturedAt: 'asc' },
        select: {
          id: true,
          fieldKey: true,
          labelSnapshot: true,
          value: true,
          capturedAt: true,
        },
      },
      consents: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          titleSnapshot: true,
          version: true,
          signedName: true,
          signedAt: true,
        },
      },
    },
  });

  if (!appointment) return null;

  // Separate allergies/contraindications and practitioner event logs cleanly from ordinary intake answers
  const allergiesAndContraindications = appointment.intakes.filter((i) =>
    /allerg|contra|medical|sensitiv|pregnan|skin_condition/i.test(`${i.fieldKey} ${i.labelSnapshot}`),
  );
  const practitionerLogEntries = appointment.intakes.filter((i) =>
    i.fieldKey.startsWith('therapist_action:'),
  );
  const intakeAnswers = appointment.intakes.filter(
    (i) => !i.fieldKey.startsWith('therapist_action:'),
  );

  return {
    id: appointment.id,
    appointmentNumber: appointment.appointmentNumber,
    status: appointment.status,
    source: appointment.source,
    deliveryMode: appointment.deliveryMode,
    deliveryAddress: appointment.deliveryAddress,
    roomNumberSnapshot: appointment.roomNumberSnapshot,
    scheduledStart: appointment.scheduledStart.toISOString(),
    scheduledEnd: appointment.scheduledEnd.toISOString(),
    checkedInAt: appointment.checkedInAt ? appointment.checkedInAt.toISOString() : null,
    completedAt: appointment.completedAt ? appointment.completedAt.toISOString() : null,
    cancelledAt: appointment.cancelledAt ? appointment.cancelledAt.toISOString() : null,
    cancelReason: appointment.cancelReason,
    notes: appointment.notes,
    locationName: appointment.spaLocation?.name ?? null,
    isConsultation: Boolean(appointment.consultationChannel),
    consultationChannel: appointment.consultationChannel,
    customer: {
      name: appointment.customerName,
      type: appointment.customerType,
      phone: appointment.customerPhone,
      email: appointment.customerEmail,
      vipLevel: appointment.guest?.vipLevel ?? null,
      preferences: appointment.guest?.preferences ?? null,
      guestNotes: appointment.guest?.notes ?? null,
    },
    items: appointment.items.map((item) => ({
      id: item.id,
      status: item.status,
      serviceName: item.serviceNameSnapshot || item.service?.name || 'Spa Treatment',
      serviceDescription: item.service?.description ?? null,
      serviceCategory: item.service?.category?.name ?? item.departmentSnapshot ?? null,
      variantName: item.variantNameSnapshot || item.variant?.name || null,
      scheduledStart: item.scheduledStart.toISOString(),
      scheduledEnd: item.scheduledEnd.toISOString(),
      durationMinutes: item.durationMinutes,
      bufferMinutes: item.bufferMinutes,
      roomName: item.room?.name ?? null,
      consultationNotes: item.consultationNotes,
      session: item.session
        ? {
            id: item.session.id,
            status: item.session.status,
            startedAt: item.session.startedAt ? item.session.startedAt.toISOString() : null,
            pausedAt: item.session.pausedAt ? item.session.pausedAt.toISOString() : null,
            totalPausedSeconds: item.session.totalPausedSeconds,
            completedAt: item.session.completedAt ? item.session.completedAt.toISOString() : null,
            therapistNotes: item.session.therapistNotes,
            recommendedProductNote: item.session.recommendedProductNote,
          }
        : null,
      steps: item.steps.map((s) => ({
        id: s.id,
        sequence: s.sequence,
        name: s.nameSnapshot,
        status: s.status,
        durationMinutes: s.durationMinutes,
      })),
    })),
    allergiesAndContraindications: allergiesAndContraindications.map((i) => ({
      id: i.id,
      label: i.labelSnapshot,
      value: i.value,
      capturedAt: i.capturedAt.toISOString(),
    })),
    intakes: intakeAnswers.map((i) => ({
      id: i.id,
      fieldKey: i.fieldKey,
      label: i.labelSnapshot,
      value: i.value,
      capturedAt: i.capturedAt.toISOString(),
    })),
    consents: appointment.consents.map((c) => ({
      id: c.id,
      title: c.titleSnapshot,
      version: c.version,
      signedName: c.signedName,
      signedAt: c.signedAt ? c.signedAt.toISOString() : null,
    })),
    history: practitionerLogEntries.map((i) => ({
      id: i.id,
      action: i.labelSnapshot,
      detail: i.value,
      recordedAt: i.capturedAt.toISOString(),
    })),
  };
}
