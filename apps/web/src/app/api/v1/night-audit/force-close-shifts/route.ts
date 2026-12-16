import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import { errorResponse, successResponse } from '@/lib/api-response';
import { hasPermission } from '@/lib/auth/permissions';
import { requireOrganizationContext } from '@/lib/organization-access';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { ShiftControlError, ShiftControlService } from '@/lib/services/shift-control-service';

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);

    const body = await request.json();
    const propertyId = String(body.propertyId || '');
    const reason = String(body.reason || '');
    const shiftIds = Array.isArray(body.shiftIds)
      ? body.shiftIds.map(String).filter(Boolean)
      : undefined;
    const declaredCashByShift = body.declaredCashByShift && typeof body.declaredCashByShift === 'object'
      ? Object.fromEntries(Object.entries(body.declaredCashByShift).map(([id, value]) => [id, Number(value)]))
      : {};
    if (!propertyId) return errorResponse('PROPERTY_REQUIRED', 'Property is required.', 400);
    if (body.acknowledged !== true) {
      return errorResponse('ACKNOWLEDGEMENT_REQUIRED', 'Confirm coordination with Front Desk and POS teams before forcing a close.', 400);
    }

    const ctx = await requireOrganizationContext(session.user.id);
    if (!await hasPermission(session.user.id, 'night_audit', 'execute', propertyId)) {
      return errorResponse('FORBIDDEN', 'You do not have permission to force-close shifts from Night Audit.', 403);
    }
    if (await isNightAuditTransactionLocked(propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Shift changes are paused while Night Audit is posting.', 409);
    }

    const closed = await ShiftControlService.forceCloseOpenShifts(ctx, propertyId, reason, shiftIds, declaredCashByShift);
    return successResponse({ closed, count: closed.length, reviewRequired: true });
  } catch (error) {
    if (error instanceof ShiftControlError) {
      return errorResponse(error.code, error.message, error.status);
    }
    console.error('[Night Audit Force Close Shifts POST]', error);
    return errorResponse('INTERNAL_ERROR', 'Unable to force-close shifts. No changes were committed.', 500);
  }
}
