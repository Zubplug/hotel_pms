import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const userId = (session.user as { id: string }).id;

    const { searchParams } = new URL(req.url);
    const propertyId = searchParams.get('propertyId');
    if (!propertyId) return errorResponse('VALIDATION_ERROR', 'propertyId is required', 400);

    await assertPropertyAccess(userId, propertyId);

    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const blocks = await prisma.roomBlock.findMany({
      where: {
        propertyId,
        status: 'ACTIVE',
        ...(startDate ? { endDate: { gte: new Date(`${startDate}T00:00:00.000Z`) } } : {}),
        ...(endDate ? { startDate: { lte: new Date(`${endDate}T23:59:59.999Z`) } } : {}),
      },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'desc' }],
      take: 300,
    });

    return successResponse(
      blocks.map((b) => ({
        id: b.id,
        roomId: b.roomId,
        propertyId: b.propertyId,
        type: b.type,
        startDate: b.startDate.toISOString().slice(0, 10),
        endDate: b.endDate.toISOString().slice(0, 10),
        reason: b.reason,
        notes: b.notes,
        authorizedBy: b.authorizedBy,
        status: b.status,
      })),
    );
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Property Room Blocks GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load room blocks', 500);
  }
}
