import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(['STORE', 'CLAIM', 'RETURN', 'DISPOSE', 'UPDATE']),
  storageLocation: z.string().max(160).optional().nullable(),
  guestName: z.string().max(140).optional().nullable(),
  guestPhone: z.string().max(60).optional().nullable(),
  returnedToName: z.string().max(140).optional().nullable(),
  returnedToPhone: z.string().max(60).optional().nullable(),
  returnedIdType: z.string().max(80).optional().nullable(),
  returnedNotes: z.string().max(500).optional().nullable(),
  disposedReason: z.string().max(500).optional().nullable(),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const user = session.user as { id: string; name?: string | null };
    const { id } = await params;

    const existing = await prisma.lostAndFoundItem.findUnique({ where: { id } });
    if (!existing) return errorResponse('NOT_FOUND', 'Lost & found item not found', 404);

    await assertPropertyAccess(user.id, existing.propertyId);

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid update payload', 400);
    }
    const d = parsed.data;
    const now = new Date();

    const updateData: Record<string, any> = {
      version: { increment: 1 },
    };

    if (d.action === 'STORE') {
      updateData.status = 'STORED';
      if (d.storageLocation !== undefined) updateData.storageLocation = d.storageLocation?.trim() || null;
    } else if (d.action === 'CLAIM') {
      updateData.status = 'CLAIMED';
      if (d.guestName !== undefined) updateData.guestName = d.guestName?.trim() || null;
      if (d.guestPhone !== undefined) updateData.guestPhone = d.guestPhone?.trim() || null;
    } else if (d.action === 'RETURN') {
      if (!d.returnedToName?.trim()) {
        return errorResponse('VALIDATION_ERROR', 'Recipient name is required to mark an item returned.', 400);
      }
      updateData.status = 'RETURNED';
      updateData.returnedToName = d.returnedToName.trim();
      updateData.returnedToPhone = d.returnedToPhone?.trim() || null;
      updateData.returnedIdType = d.returnedIdType?.trim() || null;
      updateData.returnedNotes = d.returnedNotes?.trim() || null;
      updateData.returnedByStaffId = user.id;
      updateData.returnedByName = user.name || 'Front Desk Staff';
      updateData.returnedAt = now;
    } else if (d.action === 'DISPOSE') {
      if (!d.disposedReason?.trim()) {
        return errorResponse('VALIDATION_ERROR', 'Disposal reason is required.', 400);
      }
      updateData.status = 'DISPOSED';
      updateData.disposedReason = d.disposedReason.trim();
      updateData.disposedAt = now;
    } else if (d.action === 'UPDATE') {
      if (d.storageLocation !== undefined) updateData.storageLocation = d.storageLocation?.trim() || null;
      if (d.guestName !== undefined) updateData.guestName = d.guestName?.trim() || null;
      if (d.guestPhone !== undefined) updateData.guestPhone = d.guestPhone?.trim() || null;
    }

    const updated = await prisma.lostAndFoundItem.update({
      where: { id },
      data: updateData,
    });

    return successResponse(updated);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Lost & Found PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update lost & found item', 500);
  }
}
