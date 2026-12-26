import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  status: z.enum(['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  description: z.string().min(1).max(600).optional(),
  scheduledFor: z.string().optional().nullable(),
  assignedTo: z.string().uuid().optional().nullable(),
  notes: z.string().max(500).optional(),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const staffId = (session.user as { id: string }).id;
    const { id } = await params;

    const existing = await prisma.guestServiceRequest.findUnique({ where: { id } });
    if (!existing || !existing.isActive) {
      return errorResponse('NOT_FOUND', 'Guest request not found', 404);
    }

    await assertPropertyAccess(staffId, existing.propertyId);

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid update payload', 400);
    }
    const data = parsed.data;

    let scheduledDate: Date | null | undefined;
    if (data.scheduledFor !== undefined) {
      scheduledDate = data.scheduledFor ? new Date(data.scheduledFor) : null;
      if (scheduledDate && Number.isNaN(scheduledDate.getTime())) {
        return errorResponse('VALIDATION_ERROR', 'Invalid scheduledFor timestamp', 400);
      }
    }

    const existingDetails =
      existing.details && typeof existing.details === 'object' && !Array.isArray(existing.details)
        ? (existing.details as Record<string, unknown>)
        : {};

    const updated = await prisma.guestServiceRequest.update({
      where: { id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
        ...(data.status && data.status !== 'COMPLETED' ? { completedAt: null } : {}),
        ...(data.description !== undefined ? { description: data.description.trim() } : {}),
        ...(scheduledDate !== undefined ? { scheduledFor: scheduledDate } : {}),
        ...(data.assignedTo !== undefined ? { assignedTo: data.assignedTo } : {}),
        ...(data.notes !== undefined
          ? {
              details: {
                ...existingDetails,
                lastNote: data.notes,
                updatedByStaffId: staffId,
                updatedAt: new Date().toISOString(),
              },
            }
          : {}),
      },
    });

    return successResponse(updated);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[FrontDesk Requests PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update guest request', 500);
  }
}
