import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { createAuditLog } from '@/lib/audit';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';

type Params = { params: Promise<{ id: string }> };

const decisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  notes: z.string().max(1000).optional(),
  reviewNotes: z.string().max(1000).optional(),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const userId = (session.user as { id: string }).id;
    const reviewerName = (session.user as { name?: string | null }).name || 'Management';
    const { id } = await params;

    const approval = await prisma.approvalRequest.findUnique({ where: { id } });
    if (!approval || approval.type !== 'GUEST_ALERT_CHANGE') {
      return errorResponse('NOT_FOUND', 'Guest alert approval request not found', 404);
    }

    await assertPropertyAccess(userId, approval.propertyId);

    if (approval.status !== 'PENDING') {
      return errorResponse('CONFLICT', `This request is already ${approval.status.toLowerCase()}.`, 409);
    }

    const body = await req.json();
    const parsed = decisionSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid decision payload', 400);
    }
    const { decision } = parsed.data;
    const reviewNote = (parsed.data.reviewNotes ?? parsed.data.notes ?? '').trim() || null;

    if (decision === 'REJECT' && !reviewNote) {
      return errorResponse('VALIDATION_ERROR', 'A rejection reason is required.', 400);
    }

    const details =
      approval.details && typeof approval.details === 'object' && !Array.isArray(approval.details)
        ? (approval.details as Record<string, any>)
        : {};
    const guestId = String(details.guestId || approval.beneficiaryGuestId || '');
    const requestedLevel = String(details.requestedLevel || 'DO_NOT_RENT').toUpperCase();
    const requestedReason = String(details.requestedReason || approval.reason || '').trim();
    const reference = typeof details.reference === 'string' && details.reference.trim() ? details.reference.trim() : null;

    const guest = await prisma.guest.findUnique({
      where: { id: guestId },
      select: { id: true, organizationId: true, propertyId: true, firstName: true, lastName: true, preferences: true },
    });
    if (!guest) {
      return errorResponse('NOT_FOUND', 'Guest record not found', 404);
    }

    const nowIso = new Date().toISOString();

    await prisma.$transaction(async (tx) => {
      const existingPrefs =
        guest.preferences && typeof guest.preferences === 'object' && !Array.isArray(guest.preferences)
          ? (guest.preferences as Record<string, any>)
          : {};
      const nextPrefs: Record<string, any> = { ...existingPrefs };
      delete nextPrefs.pendingGuestAlert;

      if (decision === 'APPROVE') {
        if (requestedLevel === 'NONE') {
          delete nextPrefs.guestAlert;
        } else {
          nextPrefs.guestAlert = {
            level: requestedLevel,
            reason: requestedReason,
            reference,
            updatedAt: nowIso,
            updatedByName: String(details.requestedByName || 'Front Desk'),
            updatedByStaffId: approval.requestedBy,
            approvedAt: nowIso,
            approvedByName: reviewerName,
            approvedByStaffId: userId,
          };
        }
      }

      await tx.guest.update({
        where: { id: guest.id },
        data: { preferences: nextPrefs as Prisma.InputJsonValue },
      });

      await tx.approvalRequest.update({
        where: { id: approval.id },
        data: {
          status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          reviewedBy: userId,
          reviewedAt: new Date(),
          details: {
            ...details,
            reviewNote,
            reviewedByName: reviewerName,
            reviewedAt: nowIso,
          } as Prisma.InputJsonValue,
          executionStatus: decision === 'APPROVE' ? 'APPLIED' : 'NOT_APPLIED',
        },
      });
    });

    await createAuditLog({
      organizationId: guest.organizationId,
      propertyId: guest.propertyId,
      userId,
      action: decision === 'APPROVE' ? 'GUEST_ALERT_CHANGE_APPROVED' : 'GUEST_ALERT_CHANGE_REJECTED',
      resource: 'Guest',
      resourceId: guest.id,
      newValue: {
        approvalRequestId: approval.id,
        decision,
        guestName: `${guest.firstName} ${guest.lastName}`.trim(),
        currentLevel: details.currentLevel || 'NONE',
        requestedLevel,
        reason: requestedReason,
        reference,
        reviewNote,
      },
    }).catch(() => undefined);

    return successResponse({
      id: approval.id,
      status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      guestId: guest.id,
      appliedLevel: decision === 'APPROVE' ? requestedLevel : details.currentLevel || 'NONE',
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Approval Center Guest Alert PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to process guest alert approval', 500);
  }
}
