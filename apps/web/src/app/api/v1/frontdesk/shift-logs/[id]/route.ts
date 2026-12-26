import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(['ACKNOWLEDGE', 'RESOLVE', 'REOPEN', 'TOGGLE_PIN']),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const staffId = (session.user as { id: string }).id;
    const { id } = await params;

    const existing = await prisma.frontdeskShiftLog.findUnique({ where: { id } });
    if (!existing) return errorResponse('NOT_FOUND', 'Shift log entry not found', 404);

    await assertPropertyAccess(staffId, existing.propertyId);

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid action', 400);
    }

    const staff = await prisma.staff.findUnique({
      where: { id: staffId },
      select: { firstName: true, lastName: true },
    });
    const staffName = staff
      ? `${staff.firstName} ${staff.lastName}`.trim()
      : (session.user as { name?: string }).name || 'Front Desk Staff';

    const now = new Date();
    const action = parsed.data.action;

    const updated = await prisma.frontdeskShiftLog.update({
      where: { id },
      data: {
        ...(action === 'ACKNOWLEDGE'
          ? {
              acknowledgedByStaffId: staffId,
              acknowledgedByName: staffName,
              acknowledgedAt: now,
            }
          : {}),
        ...(action === 'RESOLVE'
          ? {
              resolvedByStaffId: staffId,
              resolvedByName: staffName,
              resolvedAt: now,
              acknowledgedByStaffId: existing.acknowledgedByStaffId ?? staffId,
              acknowledgedByName: existing.acknowledgedByName ?? staffName,
              acknowledgedAt: existing.acknowledgedAt ?? now,
              isPinned: false,
            }
          : {}),
        ...(action === 'REOPEN'
          ? {
              resolvedByStaffId: null,
              resolvedByName: null,
              resolvedAt: null,
            }
          : {}),
        ...(action === 'TOGGLE_PIN'
          ? { isPinned: !existing.isPinned }
          : {}),
        version: { increment: 1 },
      },
    });

    return successResponse(updated);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[FrontDesk Shift Logs PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update shift log entry', 500);
  }
}
