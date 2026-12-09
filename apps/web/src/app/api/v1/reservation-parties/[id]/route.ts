import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { errorResponse, successResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { assertPropertyAccess } from '@/lib/property-access';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id);
    const { id } = await params;
    const party = await prisma.reservationParty.findUnique({
      where: { id },
      include: {
        payerGuest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
        reservations: {
          orderBy: { createdAt: 'asc' },
          include: {
            primaryGuest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
            reservationRooms: { include: { room: { select: { id: true, number: true } } } },
            folios: { where: { type: { in: ['ROOM', 'MAIN'] } }, select: { id: true, billingFolioId: true, status: true, balance: true, totalCharges: true, totalPayments: true } },
          },
        },
      },
    });
    if (!party) return errorResponse('NOT_FOUND', 'Reservation party not found', 404);
    if (!ctx.propertyIds.includes(party.propertyId)) return errorResponse('FORBIDDEN', 'No access to this property', 403);
    await assertPropertyAccess((session.user as any).id, party.propertyId);
    return successResponse(party);
  } catch (error: any) {
    return errorResponse(error?.code === 'FORBIDDEN' ? 'FORBIDDEN' : 'INTERNAL_ERROR', error?.message || 'Unable to load reservation party', error?.code === 'FORBIDDEN' ? 403 : 500);
  }
}
