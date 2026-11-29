import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requireOrganizationContext } from '@/lib/organization-access';
import { successResponse, errorResponse } from '@/lib/api-response';

type FolioSearchResult = {
  id: string;
  balance: unknown;
  currency: string;
  reservation: {
    id: string;
    confirmationNumber: string | null;
    status: string;
    primaryGuest: { firstName: string; lastName: string; email: string | null; phone: string | null } | null;
    reservationRooms: Array<{ room: { number: string } | null }>;
  } | null;
};

type ReservationRoomSearchResult = FolioSearchResult['reservation'] extends infer Reservation
  ? Reservation extends { reservationRooms: infer Rooms }
    ? Rooms extends Array<infer Room>
      ? Room
      : never
    : never
  : never;

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const context = await requireOrganizationContext((session.user as any).id);
    const query = (req.nextUrl.searchParams.get('q') || '').trim();
    if (query.length < 2) return successResponse([]);
    const isFolioId = /^[0-9a-f-]{36}$/i.test(query);
    const folios = await prisma.folio.findMany({
      where: {
        propertyId: { in: [...context.propertyIds] }, status: 'OPEN', type: 'ROOM',
        reservation: { is: { deletedAt: null, status: { in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] }, ...(isFolioId ? {} : { OR: [
          { confirmationNumber: { contains: query, mode: 'insensitive' } },
          { primaryGuest: { firstName: { contains: query, mode: 'insensitive' } } },
          { primaryGuest: { lastName: { contains: query, mode: 'insensitive' } } },
          { primaryGuest: { email: { contains: query, mode: 'insensitive' } } },
          { primaryGuest: { phone: { contains: query, mode: 'insensitive' } } },
        ] }) } },
        OR: [...(isFolioId ? [{ id: query }] : []), { reservation: { is: { confirmationNumber: { contains: query, mode: 'insensitive' } } } }, { reservation: { is: { primaryGuest: { phone: { contains: query, mode: 'insensitive' } } } } }, { reservation: { is: { primaryGuest: { email: { contains: query, mode: 'insensitive' } } } } }, { reservation: { is: { primaryGuest: { firstName: { contains: query, mode: 'insensitive' } } } } }, { reservation: { is: { primaryGuest: { lastName: { contains: query, mode: 'insensitive' } } } } }],
      },
      select: { id: true, balance: true, currency: true, reservation: { select: { id: true, confirmationNumber: true, status: true, primaryGuest: { select: { firstName: true, lastName: true, email: true, phone: true } }, reservationRooms: { where: { status: 'ACTIVE' }, select: { room: { select: { number: true } } } } } } },
      take: 20,
    }) as unknown as FolioSearchResult[];
    return successResponse(folios.map((folio) => ({ folioId: folio.id, reservationId: folio.reservation?.id, confirmationNumber: folio.reservation?.confirmationNumber, status: folio.reservation?.status, guest: folio.reservation?.primaryGuest, roomNumbers: folio.reservation?.reservationRooms.map((room: ReservationRoomSearchResult) => room.room?.number).filter(Boolean), balance: Number(folio.balance), currency: folio.currency })));
  } catch (error) { console.error('[Front Desk folio search]', error); return errorResponse('SEARCH_FAILED', 'Unable to search guest folios.', 500); }
}
