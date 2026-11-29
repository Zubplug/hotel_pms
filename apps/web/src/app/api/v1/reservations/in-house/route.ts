import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { errorResponse, successResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { getFolioBalance } from '@/lib/finance/folio-balance';

/**
 * Returns the checked-in guest snapshot used by POS room-charge selection.
 *
 * This endpoint deliberately exposes both values instead of making the UI
 * infer them from one signed number:
 * - outstandingBalance: current debit owed on the folio
 * - availableCredit: approved unused folio credit plus unused guest refund
 *   credit that may be applied to a future charge
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    }

    const userId = (session.user as any).id || (session as any).user.id;
    const context = await requireOrganizationContext(userId);
    if (context.propertyIds.length === 0) return successResponse([]);

    const search = request.nextUrl.searchParams.get('search')?.trim() || '';
    const reservations = await prisma.reservation.findMany({
      where: {
        propertyId: { in: [...context.propertyIds] },
        status: 'CHECKED_IN',
        ...(search
          ? {
              OR: [
                { primaryGuest: { firstName: { contains: search, mode: 'insensitive' } } },
                { primaryGuest: { lastName: { contains: search, mode: 'insensitive' } } },
                { primaryGuest: { email: { contains: search, mode: 'insensitive' } } },
                { reservationRooms: { some: { room: { number: { contains: search, mode: 'insensitive' } } } } },
              ],
            }
          : {}),
      },
      orderBy: { checkIn: 'asc' },
      take: 100,
      select: {
        id: true,
        primaryGuestId: true,
        checkIn: true,
        checkOut: true,
        currency: true,
        primaryGuest: { select: { firstName: true, lastName: true, isVip: true } },
        reservationRooms: {
          where: { status: 'ACTIVE' },
          select: { room: { select: { number: true } } },
        },
        folios: {
          where: { status: 'OPEN', type: 'ROOM' },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: {
            id: true,
            balance: true,
            totalCharges: true,
            totalPayments: true,
            currency: true,
            credits: {
              where: { status: { in: ['AVAILABLE', 'PARTIALLY_APPLIED'] }, remainingAmount: { gt: 0 } },
              select: { remainingAmount: true },
            },
          },
        },
      },
    });

    const guestIds = [...new Set(reservations.map((reservation) => reservation.primaryGuestId))];
    const guestCreditEntries = guestIds.length
      ? await prisma.cityLedgerEntry.findMany({
          where: { guestId: { in: guestIds }, type: 'REFUND_OWED', status: 'OPEN' },
          select: { guestId: true, amount: true, allocations: { select: { amount: true } } },
        })
      : [];
    const guestCreditByGuest = new Map<string, number>();
    for (const entry of guestCreditEntries) {
      if (!entry.guestId) continue;
      const available = Math.max(
        0,
        Number(entry.amount) - entry.allocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0),
      );
      guestCreditByGuest.set(entry.guestId, (guestCreditByGuest.get(entry.guestId) || 0) + available);
    }

    const result = reservations.flatMap((reservation) => {
      const folio = reservation.folios[0];
      const roomNumber = reservation.reservationRooms[0]?.room?.number;
      if (!folio || !roomNumber) return [];

      const position = getFolioBalance(folio);
      const folioCredit = folio.credits.reduce((sum, credit) => sum + Number(credit.remainingAmount), 0);
      const availableCredit = folioCredit + (guestCreditByGuest.get(reservation.primaryGuestId) || 0);

      return [{
        reservationId: reservation.id,
        guestId: reservation.primaryGuestId,
        folioId: folio.id,
        folioBalance: position.signedBalance,
        outstandingBalance: position.debit,
        creditBalance: position.credit,
        availableCredit,
        currency: folio.currency || reservation.currency || 'NGN',
        guestName: `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim(),
        roomNumber,
        checkIn: reservation.checkIn,
        checkOut: reservation.checkOut,
        isVip: reservation.primaryGuest.isVip,
      }];
    });

    return successResponse(result);
  } catch (error) {
    console.error('[in-house guests] failed', error);
    return errorResponse('IN_HOUSE_GUESTS_FAILED', 'Unable to load checked-in guests', 500);
  }
}
