import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';

const createCustomerSchema = z.object({
  propertyId: z.string().uuid().optional(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80).default('Guest'),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  dateOfBirth: z.string().trim().max(32).nullable().optional().or(z.literal('')),
  notes: z.string().trim().max(400).nullable().optional(),
});

function parseDob(raw?: string | null): Date | null {
  const value = (raw || '').trim();
  if (!value) return null;
  const parsed = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const query = (request.nextUrl.searchParams.get('q') || '').trim();

  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;
  if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  const operatingMode = await getSpaOperatingMode(ctx.propertyId);

  const customers = await prisma.guest.findMany({
    where: {
      propertyId: ctx.propertyId,
      deletedAt: null,
      ...(query
        ? {
            OR: [
              { firstName: { contains: query, mode: 'insensitive' } },
              { lastName: { contains: query, mode: 'insensitive' } },
              { phone: { contains: query, mode: 'insensitive' } },
              { email: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      dateOfBirth: true,
      isVip: true,
      vipLevel: true,
      notes: true,
      _count: { select: { spaAppointments: true } },
      spaLoyaltyAccounts: {
        where: { propertyId: ctx.propertyId },
        select: { pointsBalance: true, lifetimePointsEarned: true, tierName: true },
        take: 1,
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 120,
  });

  const checkedInStays =
    operatingMode === 'HOTEL_INTEGRATED'
      ? await prisma.reservation.findMany({
          where: {
            propertyId: ctx.propertyId,
            status: 'CHECKED_IN',
            ...(query
              ? {
                  OR: [
                    { reservationRooms: { some: { room: { number: { contains: query, mode: 'insensitive' } } } } },
                    { primaryGuest: { firstName: { contains: query, mode: 'insensitive' } } },
                    { primaryGuest: { lastName: { contains: query, mode: 'insensitive' } } },
                  ],
                }
              : {}),
          },
          include: {
            primaryGuest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, dateOfBirth: true } },
            reservationRooms: { include: { room: { select: { id: true, number: true } } }, take: 1 },
            folios: { where: { status: 'OPEN', type: 'ROOM' }, select: { id: true, folioNumber: true }, take: 1 },
          },
          take: 25,
        })
      : [];

  return NextResponse.json({
    operatingMode,
    customers: customers.map((c) => ({
      ...c,
      dateOfBirth: c.dateOfBirth ? c.dateOfBirth.toISOString().slice(0, 10) : null,
    })),
    inHouseGuests: checkedInStays.map((stay) => ({
      reservationId: stay.id,
      guestId: stay.primaryGuestId,
      customerName: `${stay.primaryGuest.firstName} ${stay.primaryGuest.lastName}`.trim(),
      customerPhone: stay.primaryGuest.phone,
      customerEmail: stay.primaryGuest.email,
      dateOfBirth: stay.primaryGuest.dateOfBirth ? stay.primaryGuest.dateOfBirth.toISOString().slice(0, 10) : null,
      roomId: stay.reservationRooms[0]?.room?.id ?? null,
      roomNumber: stay.reservationRooms[0]?.room?.number ?? null,
      folioId: stay.folios[0]?.id ?? null,
      folioNumber: stay.folios[0]?.folioNumber ?? null,
    })),
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createCustomerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid customer payload' }, { status: 400 });
    }

    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      permission: { resource: 'spa.appointments', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const customer = await prisma.guest.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        phone: parsed.data.phone || null,
        email: parsed.data.email || null,
        dateOfBirth: parseDob(parsed.data.dateOfBirth),
        notes: parsed.data.notes || null,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
        dateOfBirth: true,
        isVip: true,
        notes: true,
      },
    });

    return NextResponse.json(
      {
        customer: {
          ...customer,
          dateOfBirth: customer.dateOfBirth ? customer.dateOfBirth.toISOString().slice(0, 10) : null,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleSpaApiError(error, 'Unable to register customer');
  }
}
