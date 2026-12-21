import { NextResponse } from 'next/server';
import { requireOrganizationContext } from '@/lib/organization-access';
import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { errorResponse, successResponse } from '@/lib/api-response';
import { ShiftControlService, ShiftControlError } from '@/lib/services/shift-control-service';
import { emitShiftDecisionNotification } from '@/lib/services/shift-notification-service';
export async function POST(req: NextRequest, { params }: { params: Promise<{ shiftId: string }> }) {
  try {
    const actor = await auth();
    if (!actor?.user?.id) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const actorUserId = actor.user.id;
    const role = String((actor.user as any).role || '').toUpperCase();
    const reviewerRoles = new Set([
      'NIGHT_AUDITOR', 'GENERAL_CASHIER', 'ACCOUNTANT', 'FINANCE_MANAGER', 'MANAGER',
      'HOTEL_MANAGER', 'GENERAL_MANAGER', 'DIRECTOR', 'CEO', 'SUPER_ADMIN',
    ]);
    if (!reviewerRoles.has(role)) {
      return errorResponse('FORBIDDEN', 'Only Night Audit, Cash Office, Finance, or authorized management staff can review shifts', 403);
    }
    const { shiftId } = await params;
    const { decision, notes, reasonCode } = await req.json();
    const reviewNotes = typeof notes === 'string' ? notes.trim() : '';
    const userRec = await prisma.user.findUnique({ where: { id: actorUserId }, select: { staffId: true } });
    const staff = await prisma.staff.findFirst({ 
      where: { 
        OR: [
          { userId: actorUserId },
          ...(userRec?.staffId ? [{ id: userRec.staffId }] : [])
        ]
      }, 
      select: { id: true } 
    });
    if (!staff) return errorResponse('UNAUTHORIZED', 'Reviewer staff record not found', 401);
    const reviewerId = staff.id;
    // Determine shift type and verify property access
    let type: 'POS' | 'FRONT_DESK';
    let propertyId: string;
    const frontdesk = await prisma.frontdeskSession.findUnique({ where: { id: shiftId }, select: { propertyId: true, shiftReference: true } });
    if (frontdesk) {
      type = 'FRONT_DESK';
      propertyId = frontdesk.propertyId;
    } else {
      const pos = await prisma.posSession.findUnique({ where: { id: shiftId }, select: { propertyId: true } });
      if (!pos || !pos.propertyId) return errorResponse('NOT_FOUND', 'Shift not found', 404);
      type = 'POS';
      propertyId = pos.propertyId;
    }
    if (!((await requireOrganizationContext(actorUserId)).propertyIds).includes(propertyId)) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }
    let updated;
    if (decision === 'APPROVED') {
      updated = await ShiftControlService.approveShift(await requireOrganizationContext(actorUserId), type, shiftId);
    } else if (decision === 'APPROVED_WITH_VARIANCE') {
      updated = await ShiftControlService.approveShiftWithVariance(await requireOrganizationContext(actorUserId), type, shiftId, reasonCode, reviewNotes);
    } else if (decision === 'REJECTED') {
      updated = await ShiftControlService.returnShift(await requireOrganizationContext(actorUserId), type, shiftId, reviewNotes);
    } else if (decision === 'CASHLESS_ACKNOWLEDGED') {
      updated = await ShiftControlService.acknowledgeCashlessShift(await requireOrganizationContext(actorUserId), type, shiftId);
    } else {
      return errorResponse('BAD_REQUEST', 'Invalid approval decision', 400);
    }

    if (decision !== 'CASHLESS_ACKNOWLEDGED') {
      try {
        await emitShiftDecisionNotification({
          organizationId: (await requireOrganizationContext(actorUserId)).organizationId,
          propertyId,
          shiftId,
          shiftType: type,
          decision: decision === 'REJECTED' ? 'RETURNED' : decision,
          shiftReference: type === 'FRONT_DESK' ? frontdesk?.shiftReference : null,
          variance: Number((updated as any)?.variance ?? 0),
          notes: reviewNotes,
          idempotencyKey: `shift_decision_${type}_${shiftId}_${decision}_${String((updated as any)?.updatedAt || '')}`,
        });
      } catch (notificationError) {
        console.error('[Shift approval] Notification failed', notificationError);
      }
    }

    return successResponse({ type, shift: updated });
  } catch (error: any) {
    console.error('[Shift approval POST]', error);
    if (error.name === 'ShiftControlError') {
      return errorResponse(error.code, error.message, error.status);
    }
    return errorResponse('INTERNAL_ERROR', 'Unable to approve shift', 500);
  }
}
