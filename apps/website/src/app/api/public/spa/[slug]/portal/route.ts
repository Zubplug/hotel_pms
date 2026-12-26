import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma, { SPA_LOYALTY_TIERS, resolveLoyaltyTier } from '@hotel-pms/db';
import { resolveDisplaySpaName } from '@hotel-pms/types';
import { buildAppointmentIcs, resolvePublicSpaTarget } from '@/lib/spa-booking';
import { readCustomerSessionFromRequest } from '@/lib/spa-customer-auth';
import { signConsultationRoomToken } from '@/lib/spa-consultation-auth';

const UpdateProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  phone: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
  preferences: z
    .object({
      massagePressure: z.enum(['LIGHT', 'MEDIUM', 'FIRM', 'DEEP']).optional(),
      favoriteScent: z.string().trim().max(80).optional(),
      allergies: z.string().trim().max(200).optional(),
      marketingOptIn: z.boolean().optional(),
    })
    .optional(),
});

async function resolveGuestScope(organizationId: string, propertyId: string, email: string) {
  const guests = await prisma.guest.findMany({
    where: {
      organizationId,
      propertyId,
      email: { equals: email, mode: 'insensitive' },
    },
    orderBy: [{ createdAt: 'asc' }],
  });
  const guestIds = guests.map((g) => g.id);
  const phones = Array.from(new Set(guests.map((g) => g.phone).filter((p): p is string => Boolean(p))));
  return { primaryGuest: guests[0] ?? null, guestIds, phones };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Spa portal not available' }, { status: 404 });
  }
  const { organization, property, location } = resolved;

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const { primaryGuest, guestIds, phones } = await resolveGuestScope(organization.id, property.id, session.email);
  const nowMs = Date.now();
  const twoHoursMs = 2 * 60 * 60_000;

  const guestOrAppointmentFilter = [
    ...(guestIds.length ? [{ guestId: { in: guestIds } }] : []),
    { customerEmail: { equals: session.email, mode: 'insensitive' as const } },
    ...(phones.length ? [{ customerPhone: { in: phones } }] : []),
  ];

  const guestOrCreditFilter = [
    ...(guestIds.length ? [{ guestId: { in: guestIds } }] : []),
    ...(phones.length ? [{ customerPhone: { in: phones } }] : []),
  ];

  const [appointments, memberships, packages, loyaltyProgram, loyaltyAccount, loyaltyTransactions, notifications] = await Promise.all([
    prisma.spaAppointment.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        OR: guestOrAppointmentFilter,
      },
      include: {
        spaLocation: { select: { name: true, code: true } },
        consultationRoom: {
          select: {
            id: true,
            status: true,
            channel: true,
            scheduledStart: true,
            scheduledEnd: true,
          },
        },
        items: {
          include: {
            service: { select: { id: true, name: true, durationMinutes: true, price: true, isConsultation: true } },
            therapist: { select: { id: true, displayName: true } },
            room: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ scheduledStart: 'desc' }],
      take: 30,
    }),
    guestOrCreditFilter.length > 0
      ? prisma.spaMembership.findMany({
          where: {
            organizationId: organization.id,
            propertyId: property.id,
            OR: guestOrCreditFilter,
          },
          include: {
            plan: { select: { name: true, code: true, billingCycle: true, discountPercent: true, description: true } },
          },
          orderBy: [{ endDate: 'desc' }],
          take: 20,
        })
      : Promise.resolve([]),
    guestOrCreditFilter.length > 0
      ? prisma.spaPackagePurchase.findMany({
          where: {
            organizationId: organization.id,
            propertyId: property.id,
            OR: guestOrCreditFilter,
          },
          include: {
            spaPackage: { select: { name: true, packageType: true, eligibleServiceId: true } },
          },
          orderBy: [{ createdAt: 'desc' }],
          take: 20,
        })
      : Promise.resolve([]),
    prisma.spaLoyaltyProgram.findUnique({ where: { propertyId: property.id } }),
    guestIds.length > 0
      ? prisma.spaLoyaltyAccount.findFirst({
          where: { organizationId: organization.id, propertyId: property.id, guestId: { in: guestIds } },
          orderBy: [{ pointsBalance: 'desc' }, { updatedAt: 'desc' }],
        })
      : Promise.resolve(null),
    guestIds.length > 0
      ? prisma.spaLoyaltyTransaction.findMany({
          where: { organizationId: organization.id, propertyId: property.id, guestId: { in: guestIds } },
          orderBy: [{ createdAt: 'desc' }],
          take: 25,
        })
      : Promise.resolve([]),
    prisma.notification.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        recipientType: 'guest',
        recipientEmail: { equals: session.email, mode: 'insensitive' },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 20,
      select: {
        id: true,
        subject: true,
        body: true,
        status: true,
        createdAt: true,
      },
    }),
  ]);

  const linkedOrderIds = Array.from(
    new Set(
      [
        ...appointments.map((a) => a.posOrderId),
        ...memberships.map((m) => m.posOrderId),
        ...packages.map((p) => p.posOrderId),
      ].filter((id): id is string => Boolean(id)),
    ),
  );

  // Also include retail/online orders whose BookingPaymentTransaction recorded customerEmail
  const gatewayTxs = await prisma.bookingPaymentTransaction.findMany({
    where: {
      organizationId: organization.id,
      propertyId: property.id,
      status: 'SUCCESS',
      metadata: { path: ['customerEmail'], equals: session.email },
    },
    orderBy: [{ createdAt: 'desc' }],
    take: 20,
    select: { metadata: true },
  });
  for (const tx of gatewayTxs) {
    const orderId = (tx.metadata as Record<string, any> | null)?.receipt?.orderId;
    if (typeof orderId === 'string') linkedOrderIds.push(orderId);
  }

  const uniqueOrderIds = Array.from(new Set(linkedOrderIds));
  const orders =
    uniqueOrderIds.length > 0
      ? await prisma.posOrder.findMany({
          where: { id: { in: uniqueOrderIds }, propertyId: property.id },
          include: {
            items: { select: { id: true, productName: true, quantity: true, unitPrice: true, total: true } },
            payments: { select: { method: true, amount: true, reference: true, status: true } },
          },
          orderBy: [{ createdAt: 'desc' }],
          take: 25,
        })
      : [];

  // Load post-visit ratings gracefully so portal remains available before migration rollout.
  const completedAppointmentIds = appointments
    .filter((a) => a.status.toUpperCase() === 'COMPLETED')
    .map((a) => a.id);
  const ratingsByAppointmentId = new Map<
    string,
    { id: string; rating: number; tags: string[]; review: string | null; createdAt: string }
  >();
  if (completedAppointmentIds.length > 0) {
    try {
      const ratings = await prisma.spaAppointmentRating.findMany({
        where: {
          organizationId: organization.id,
          propertyId: property.id,
          appointmentId: { in: completedAppointmentIds },
        },
        select: {
          id: true,
          appointmentId: true,
          rating: true,
          tags: true,
          review: true,
          createdAt: true,
        },
      });
      for (const r of ratings) {
        ratingsByAppointmentId.set(r.appointmentId, {
          id: r.id,
          rating: r.rating,
          tags: r.tags,
          review: r.review,
          createdAt: r.createdAt.toISOString(),
        });
      }
    } catch {
      // Table may not exist yet in environments awaiting migration.
    }
  }

  const nairaPerPoint = Number(loyaltyProgram?.nairaPerPoint ?? 10);
  const lifetimePts = loyaltyAccount?.lifetimePointsEarned ?? 0;
  const tierInfo = resolveLoyaltyTier(lifetimePts);
  const currentTierMeta = SPA_LOYALTY_TIERS.find((t) => t.name === tierInfo.name) ?? SPA_LOYALTY_TIERS[0];
  const nextTierMeta = tierInfo.nextTier
    ? SPA_LOYALTY_TIERS.find((t) => t.name === tierInfo.nextTier) ?? null
    : null;

  return NextResponse.json({
    authenticated: true,
    email: session.email,
    loyalty: {
      program: loyaltyProgram
        ? {
            isEnabled: loyaltyProgram.isEnabled,
            programName: loyaltyProgram.programName,
            earnCurrencyUnit: Number(loyaltyProgram.earnCurrencyUnit),
            earnPointsPerUnit: Number(loyaltyProgram.earnPointsPerUnit),
            nairaPerPoint,
            minRedeemPoints: loyaltyProgram.minRedeemPoints,
            maxRedeemPercentOfBill: loyaltyProgram.maxRedeemPercentOfBill,
            allowPartialRedemption: loyaltyProgram.allowPartialRedemption,
          }
        : null,
      account: {
        pointsBalance: loyaltyAccount?.pointsBalance ?? 0,
        lifetimePointsEarned: lifetimePts,
        lifetimePointsRedeemed: loyaltyAccount?.lifetimePointsRedeemed ?? 0,
        nairaValue: Number(((loyaltyAccount?.pointsBalance ?? 0) * nairaPerPoint).toFixed(2)),
        tierName: tierInfo.name,
        multiplier: tierInfo.multiplier,
        nextTier: tierInfo.nextTier,
        pointsToNextTier: tierInfo.pointsToNextTier,
        currentTierMinPoints: currentTierMeta.minLifetimePoints,
        nextTierMinPoints: nextTierMeta ? nextTierMeta.minLifetimePoints : null,
      },
      transactions: loyaltyTransactions.map((t) => ({
        id: t.id,
        type: t.type,
        points: t.points,
        nairaValue: Number(t.nairaValue),
        balanceAfter: t.balanceAfter,
        description: t.description,
        createdAt: t.createdAt.toISOString(),
      })),
    },
    guest: primaryGuest
      ? {
          id: primaryGuest.id,
          firstName: primaryGuest.firstName,
          lastName: primaryGuest.lastName,
          email: primaryGuest.email,
          phone: primaryGuest.phone,
          isVip: primaryGuest.isVip,
          vipLevel: primaryGuest.vipLevel,
          memberSince: primaryGuest.createdAt.toISOString(),
          notes: primaryGuest.notes,
          preferences: (primaryGuest.preferences as Record<string, unknown> | null) ?? {},
        }
      : null,
    appointments: appointments.map((a) => {
      const canCancel =
        ['BOOKED', 'CONFIRMED'].includes(a.status) && a.scheduledStart.getTime() > nowMs + twoHoursMs;
      const itemName = (i: (typeof a.items)[number]) => i.serviceNameSnapshot || i.service?.name || 'Treatment';
      const serviceSummary = a.items
        .map((i) => {
          const base = itemName(i);
          return i.variantNameSnapshot ? `${base} (${i.variantNameSnapshot})` : base;
        })
        .join(', ');
      const resolvedLocName = resolveDisplaySpaName(a.spaLocation?.name || location.name, property.name);
      return {
        id: a.id,
        appointmentNumber: a.appointmentNumber,
        locationName: resolvedLocName,
        customerName: a.customerName,
        status: a.status,
        isPaid: Boolean(a.posOrderId),
        scheduledStart: a.scheduledStart.toISOString(),
        scheduledEnd: a.scheduledEnd.toISOString(),
        canCancel,
        canReschedule: canCancel,
        rating: ratingsByAppointmentId.get(a.id) ?? null,
        consultationChannel: a.consultationChannel ?? a.consultationRoom?.channel ?? null,
        consultationRoom: a.consultationRoom
          ? {
              id: a.consultationRoom.id,
              status: a.consultationRoom.status,
              channel: a.consultationRoom.channel,
              scheduledStart: a.consultationRoom.scheduledStart.toISOString(),
              scheduledEnd: a.consultationRoom.scheduledEnd.toISOString(),
              accessToken: (() => {
                try {
                  return signConsultationRoomToken(a.consultationRoom.id);
                } catch {
                  return null;
                }
              })(),
            }
          : null,
        confirmationIcs: buildAppointmentIcs({
          id: a.id,
          appointmentNumber: a.appointmentNumber,
          spaName: resolvedLocName,
          serviceName: serviceSummary,
          customerName: a.customerName,
          startIso: a.scheduledStart.toISOString(),
          endIso: a.scheduledEnd.toISOString(),
        }),
        treatments: a.items.map((i) => ({
          spaServiceId: i.spaServiceId,
          name: itemName(i),
          variantName: i.variantNameSnapshot || null,
          department: i.departmentSnapshot || null,
          serviceType: i.serviceTypeSnapshot || null,
          isConsultation: Boolean(i.service?.isConsultation),
          therapistId: i.therapist?.id || null,
          therapist: i.therapist?.displayName || null,
          room: i.room?.name || null,
          price: Number(i.unitPrice ?? i.service?.price ?? 0),
        })),
      };
    }),
    memberships: memberships.map((m) => ({
      id: m.id,
      membershipNumber: m.membershipNumber,
      planName: m.planNameSnapshot || m.plan.name,
      planCode: m.planCodeSnapshot || m.plan.code || null,
      billingCycle: m.plan.billingCycle,
      discountPercent: Number(m.plan.discountPercent),
      status: m.status,
      remainingCycleCredits: m.remainingCycleCredits,
      totalCycleCredits: m.totalCycleCredits,
      startDate: m.startDate.toISOString(),
      endDate: m.endDate.toISOString(),
    })),
    packages: packages.map((p) => ({
      id: p.id,
      packageCode: p.packageCode,
      packageName: p.packageNameSnapshot || p.spaPackage.name,
      packageType: p.packageTypeSnapshot || p.spaPackage.packageType,
      eligibleServiceId: p.spaPackage.eligibleServiceId,
      status: p.status,
      remainingCredits: p.remainingCredits,
      totalCredits: p.totalCredits,
      expiresAt: p.expiresAt?.toISOString() ?? null,
    })),
    orders: orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      paymentStatus: o.paymentStatus,
      total: Number(o.total),
      createdAt: o.createdAt.toISOString(),
      items: o.items.map((it) => ({
        id: it.id,
        name: it.productName,
        quantity: Number(it.quantity),
        total: Number(it.total),
      })),
      payments: o.payments.map((p) => ({
        method: p.method,
        amount: Number(p.amount),
        reference: p.reference,
      })),
    })),
    notifications: notifications.map((n) => ({
      id: n.id,
      subject: n.subject,
      body: n.body,
      status: n.status,
      createdAt: n.createdAt.toISOString(),
    })),
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Spa portal not available' }, { status: 404 });
  }
  const { organization, property } = resolved;

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  if (!session) {
    return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  }

  let body: z.infer<typeof UpdateProfileSchema>;
  try {
    body = UpdateProfileSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid profile payload' },
      { status: 400 },
    );
  }

  const { primaryGuest } = await resolveGuestScope(organization.id, property.id, session.email);
  const mergedPrefs = {
    ...((primaryGuest?.preferences as Record<string, unknown> | null) ?? {}),
    ...(body.preferences ?? {}),
  };

  const saved = primaryGuest
    ? await prisma.guest.update({
        where: { id: primaryGuest.id },
        data: {
          firstName: body.firstName,
          lastName: body.lastName,
          phone: body.phone || null,
          notes: body.notes || null,
          preferences: mergedPrefs as any,
        },
      })
    : await prisma.guest.create({
        data: {
          organizationId: organization.id,
          propertyId: property.id,
          firstName: body.firstName,
          lastName: body.lastName,
          email: session.email,
          phone: body.phone || null,
          notes: body.notes || null,
          preferences: mergedPrefs as any,
        },
      });

  return NextResponse.json({
    guest: {
      id: saved.id,
      firstName: saved.firstName,
      lastName: saved.lastName,
      email: saved.email,
      phone: saved.phone,
      notes: saved.notes,
      preferences: saved.preferences,
    },
  });
}
