import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';
import { parseGuestRequestDetails, type GuestRequestMessage } from '@/lib/guest-request-sla';

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  status: z.enum(['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  description: z.string().min(1).max(600).optional(),
  scheduledFor: z.string().optional().nullable(),
  assignedTo: z.string().uuid().optional().nullable(),
  notes: z.string().max(500).optional(),
  replyText: z.string().min(1).max(500).optional(),
  reverseCharge: z.boolean().optional().default(true),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const staffId = (session.user as { id: string }).id;
    const staffName = (session.user as { name?: string | null }).name?.trim() || 'Front Desk';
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

    const result = await prisma.$transaction(async (tx) => {
      let reversedTotal = new Prisma.Decimal(0);
      let voidedCount = 0;

      if (data.status === 'CANCELLED' && data.reverseCharge !== false && !existingDetails.chargeReversedAt) {
        const opBases = new Set<string>();
        if (typeof existingDetails.chargeOperationId === 'string' && existingDetails.chargeOperationId) {
          opBases.add(existingDetails.chargeOperationId);
        }
        opBases.add(`guest-req:${existing.id}`);
        opBases.add(`guest-req:charge:${existing.id}`);

        const candidateOpIds = Array.from(opBases).flatMap((base) => [base, `${base}:VAT`, `${base}:SC`]);
        const itemsToVoid = await tx.folioItem.findMany({
          where: {
            operationId: { in: candidateOpIds },
            voidedAt: null,
          },
          select: { id: true, folioId: true, amount: true },
        });

        if (itemsToVoid.length > 0) {
          const now = new Date();
          const totalsByFolio = new Map<string, Prisma.Decimal>();
          for (const item of itemsToVoid) {
            const amt = new Prisma.Decimal(item.amount.toString());
            reversedTotal = reversedTotal.add(amt);
            totalsByFolio.set(item.folioId, (totalsByFolio.get(item.folioId) ?? new Prisma.Decimal(0)).add(amt));
          }

          await tx.folioItem.updateMany({
            where: { id: { in: itemsToVoid.map((i) => i.id) } },
            data: {
              voidedAt: now,
              voidedBy: staffId,
              voidReason: data.notes ? `Guest request cancelled: ${data.notes}` : 'Guest request cancelled',
            },
          });

          for (const [folioId, sum] of totalsByFolio.entries()) {
            await tx.folio.update({
              where: { id: folioId },
              data: {
                totalCharges: { decrement: sum },
                balance: { decrement: sum },
              },
            });
          }

          voidedCount = itemsToVoid.length;
        }
      }

      const existingMeta = parseGuestRequestDetails(existingDetails, existing.type);
      const nextMessages: GuestRequestMessage[] = data.replyText
        ? [
            ...existingMeta.messages,
            {
              id: randomUUID(),
              sender: 'STAFF',
              senderName: staffName,
              text: data.replyText.trim(),
              createdAt: new Date().toISOString(),
            },
          ]
        : existingMeta.messages;

      const nextDetails: Record<string, unknown> = {
        ...existingDetails,
        ...(data.replyText
          ? { messages: nextMessages, lastReplyAt: new Date().toISOString(), updatedByStaffId: staffId }
          : {}),
        ...(data.notes !== undefined
          ? { lastNote: data.notes, updatedByStaffId: staffId, updatedAt: new Date().toISOString() }
          : {}),
        ...(voidedCount > 0
          ? {
              chargeReversedAt: new Date().toISOString(),
              reversedAmount: reversedTotal.toFixed(2),
              reversedLinesCount: voidedCount,
            }
          : {}),
      };

      const shouldPersistDetails = data.notes !== undefined || Boolean(data.replyText) || voidedCount > 0;

      const updated = await tx.guestServiceRequest.update({
        where: { id },
        data: {
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
          ...(data.status && data.status !== 'COMPLETED' ? { completedAt: null } : {}),
          ...(data.description !== undefined ? { description: data.description.trim() } : {}),
          ...(scheduledDate !== undefined ? { scheduledFor: scheduledDate } : {}),
          ...(data.assignedTo !== undefined ? { assignedTo: data.assignedTo } : {}),
          ...(shouldPersistDetails ? { details: nextDetails as Prisma.InputJsonValue } : {}),
        },
      });

      return { ...updated, reversedAmount: voidedCount > 0 ? Number(reversedTotal.toFixed(2)) : 0, voidedCount };
    });

    return successResponse(result);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[FrontDesk Requests PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update guest request', 500);
  }
}
