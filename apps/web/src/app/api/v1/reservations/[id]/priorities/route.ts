import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';
import { createAuditLog } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

const PRIORITY_TYPES = [
  'VIP',
  'LOYALTY',
  'ACCESSIBILITY',
  'BACK_TO_BACK',
  'MANAGEMENT',
  'SPECIAL_REQUEST',
] as const;

const patchSchema = z.object({
  priorities: z.array(
    z.object({
      type: z.enum(PRIORITY_TYPES),
      level: z.number().int().min(1).max(5).optional().default(1),
      reason: z.string().max(400).optional().nullable(),
    }),
  ),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const userId = (session.user as { id: string }).id;
    const { id } = await params;

    const reservation = await prisma.reservation.findUnique({
      where: { id },
      select: { id: true, propertyId: true, property: { select: { organizationId: true } }, deletedAt: true },
    });
    if (!reservation || reservation.deletedAt) {
      return errorResponse('NOT_FOUND', 'Reservation not found', 404);
    }

    await assertPropertyAccess(userId, reservation.propertyId);

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid priorities payload', 400);
    }

    const deduped = Array.from(
      new Map(parsed.data.priorities.map((p) => [p.type, p])).values(),
    );

    const updated = await prisma.$transaction(async (tx) => {
      await tx.reservationPriority.deleteMany({
        where: { reservationId: reservation.id },
      });

      if (deduped.length > 0) {
        await tx.reservationPriority.createMany({
          data: deduped.map((p) => ({
            reservationId: reservation.id,
            type: p.type,
            level: p.level ?? 1,
            reason: p.reason?.trim() || null,
            createdBy: userId,
          })),
        });
      }

      return tx.reservationPriority.findMany({
        where: { reservationId: reservation.id },
        orderBy: { createdAt: 'asc' },
      });
    });

    await createAuditLog({
      organizationId: reservation.property.organizationId,
      propertyId: reservation.propertyId,
      userId,
      action: 'RESERVATION_PRIORITIES_UPDATED',
      resource: 'Reservation',
      resourceId: reservation.id,
      newValue: { priorities: deduped.map((p) => ({ type: p.type, level: p.level, reason: p.reason || null })) },
    }).catch(() => undefined);

    return successResponse({ priorities: updated });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Reservation Priorities PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update reservation priorities', 500);
  }
}
