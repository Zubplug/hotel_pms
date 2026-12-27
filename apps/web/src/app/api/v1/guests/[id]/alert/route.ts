import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';
import { createAuditLog } from '@/lib/audit';

type Params = { params: Promise<{ id: string }> };

const alertSchema = z.object({
  level: z.enum(['NONE', 'INFO', 'CAUTION', 'DO_NOT_RENT']),
  reason: z.string().max(600).optional().default(''),
  reference: z.string().max(120).optional().default(''),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const userId = (session.user as { id: string }).id;
    const userName = (session.user as { name?: string | null }).name || 'Staff';
    const { id } = await params;

    const guest = await prisma.guest.findUnique({
      where: { id },
      select: {
        id: true,
        propertyId: true,
        organizationId: true,
        preferences: true,
        firstName: true,
        lastName: true,
        deletedAt: true,
      },
    });
    if (!guest || guest.deletedAt) {
      return errorResponse('NOT_FOUND', 'Guest not found', 404);
    }

    await assertPropertyAccess(userId, guest.propertyId);

    const body = await req.json();
    const parsed = alertSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid guest alert payload', 400);
    }

    const { level } = parsed.data;
    const reason = parsed.data.reason.trim();
    const reference = parsed.data.reference.trim();

    const existingPrefs =
      guest.preferences && typeof guest.preferences === 'object' && !Array.isArray(guest.preferences)
        ? (guest.preferences as Record<string, any>)
        : {};
    const currentAlert = existingPrefs.guestAlert && typeof existingPrefs.guestAlert === 'object'
      ? existingPrefs.guestAlert
      : null;
    const currentLevel = String(currentAlert?.level || 'NONE').toUpperCase();

    // Tier-1 Governance: adding, modifying, or removing a DO_NOT_RENT flag ALWAYS requires Management + Night Audit approval.
    const requiresApproval = level === 'DO_NOT_RENT' || currentLevel === 'DO_NOT_RENT';

    if (requiresApproval) {
      if (reason.length < 10) {
        return errorResponse(
          'VALIDATION_ERROR',
          'A clear reason (at least 10 characters) is required for Management & Night Audit approval.',
          400,
        );
      }

      const guestName = `${guest.firstName} ${guest.lastName}`.trim();
      const pendingPayload = {
        currentLevel,
        requestedLevel: level,
        reason,
        reference: reference || null,
        requestedAt: new Date().toISOString(),
        requestedByName: userName,
        requestedByStaffId: userId,
      };

      const approval = await prisma.$transaction(async (tx) => {
        // Supersede any older pending alert change for this same guest so only the latest waits in queue
        await tx.approvalRequest.updateMany({
          where: {
            propertyId: guest.propertyId,
            type: 'GUEST_ALERT_CHANGE',
            beneficiaryGuestId: guest.id,
            status: 'PENDING',
          },
          data: {
            status: 'REJECTED',
            reviewedBy: userId,
            reviewedAt: new Date(),
          },
        });

        const createdApproval = await tx.approvalRequest.create({
          data: {
            propertyId: guest.propertyId,
            type: 'GUEST_ALERT_CHANGE',
            status: 'PENDING',
            requestedBy: userId,
            beneficiaryGuestId: guest.id,
            reason,
            details: {
              guestId: guest.id,
              guestName,
              currentLevel,
              currentReason: currentAlert?.reason || '',
              requestedLevel: level,
              requestedReason: reason,
              reference: reference || null,
              requestedByName: userName,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.guest.update({
          where: { id: guest.id },
          data: {
            preferences: {
              ...existingPrefs,
              pendingGuestAlert: {
                ...pendingPayload,
                approvalRequestId: createdApproval.id,
              },
            } as Prisma.InputJsonValue,
          },
        });

        return createdApproval;
      });

      await createAuditLog({
        organizationId: guest.organizationId,
        propertyId: guest.propertyId,
        userId,
        action: 'GUEST_ALERT_APPROVAL_REQUESTED',
        resource: 'Guest',
        resourceId: guest.id,
        newValue: {
          approvalRequestId: approval.id,
          guestName,
          currentLevel,
          requestedLevel: level,
          reason,
          reference: reference || null,
        },
      }).catch(() => undefined);

      return successResponse({
        id: guest.id,
        approvalRequired: true,
        approvalRequestId: approval.id,
        pendingGuestAlert: { ...pendingPayload, approvalRequestId: approval.id },
        guestAlert: currentAlert || {
          level: 'NONE',
          reason: '',
          updatedAt: null,
          updatedByName: null,
          isDoNotRent: false,
          hasAlert: false,
        },
      });
    }

    if (level === 'CAUTION' && reason.length < 3) {
      return errorResponse('VALIDATION_ERROR', 'Please provide a short note describing the caution alert.', 400);
    }

    const nextAlert =
      level === 'NONE'
        ? null
        : {
            level,
            reason,
            updatedAt: new Date().toISOString(),
            updatedByName: userName,
            updatedByStaffId: userId,
          };

    const nextPrefs: Record<string, any> = { ...existingPrefs };
    if (nextAlert) {
      nextPrefs.guestAlert = nextAlert;
    } else {
      delete nextPrefs.guestAlert;
    }

    const updated = await prisma.guest.update({
      where: { id: guest.id },
      data: { preferences: nextPrefs },
      select: { id: true, preferences: true },
    });

    await createAuditLog({
      organizationId: guest.organizationId,
      propertyId: guest.propertyId,
      userId,
      action: level === 'NONE' ? 'GUEST_ALERT_CLEARED' : `GUEST_ALERT_${level}`,
      resource: 'Guest',
      resourceId: guest.id,
      newValue: {
        previousAlert: existingPrefs.guestAlert || null,
        guestAlert: nextAlert,
        guestName: `${guest.firstName} ${guest.lastName}`.trim(),
      },
    }).catch(() => undefined);

    return successResponse({
      id: updated.id,
      approvalRequired: false,
      guestAlert: nextAlert || {
        level: 'NONE',
        reason: '',
        updatedAt: null,
        updatedByName: null,
        isDoNotRent: false,
        hasAlert: false,
      },
      preferences: updated.preferences,
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Guest Alert PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update guest alert', 500);
  }
}
