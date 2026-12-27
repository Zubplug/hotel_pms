import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { signGuestPortalToken } from '@/lib/guest-portal-token';

const loginSchema = z.object({
  bookingRef: z.string().trim().min(3).max(60),
  email: z.string().trim().email().max(180),
});

// POST /api/v1/guest-portal/auth
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        'Please enter both your booking reference and a valid email address.',
        400,
      );
    }

    const { bookingRef, email } = parsed.data;
    const reservation = await prisma.reservation.findFirst({
      where: {
        confirmationNumber: { equals: bookingRef, mode: 'insensitive' },
        deletedAt: null,
        status: { in: ['CONFIRMED', 'CHECKED_IN'] },
        primaryGuest: {
          email: { equals: email, mode: 'insensitive' },
        },
      },
      select: {
        id: true,
        confirmationNumber: true,
        status: true,
        checkIn: true,
        checkOut: true,
        propertyId: true,
        primaryGuestId: true,
        property: {
          select: { id: true, name: true, phone: true },
        },
        primaryGuest: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        reservationRooms: {
          where: { status: 'ACTIVE' },
          take: 1,
          select: {
            room: {
              select: {
                id: true,
                number: true,
                roomType: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    if (!reservation) {
      return errorResponse(
        'NOT_FOUND',
        'No active booking found matching that booking reference and email.',
        401,
      );
    }

    const token = signGuestPortalToken({
      reservationId: reservation.id,
      propertyId: reservation.propertyId,
      guestId: reservation.primaryGuestId,
    });

    const activeRoom = reservation.reservationRooms[0]?.room ?? null;

    return successResponse({
      token,
      stay: {
        reservationId: reservation.id,
        confirmationNumber: reservation.confirmationNumber,
        status: reservation.status,
        checkInDate: reservation.checkIn,
        checkOutDate: reservation.checkOut,
        propertyName: reservation.property.name,
        propertyPhone: reservation.property.phone,
        guestName: `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim(),
        guestFirstName: reservation.primaryGuest.firstName,
        roomNumber: activeRoom?.number ?? null,
        roomType: activeRoom?.roomType?.name ?? null,
      },
    });
  } catch (err) {
    console.error('[POST /api/v1/guest-portal/auth]', err);
    return errorResponse('INTERNAL_ERROR', 'Unable to verify your booking right now.', 500);
  }
}
