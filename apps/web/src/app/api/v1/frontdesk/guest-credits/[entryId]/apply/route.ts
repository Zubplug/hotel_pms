import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { errorResponse, successResponse } from '@/lib/api-response';
import { resolveUser } from '@/lib/resolve-user';
import { assertPropertyAccess } from '@/lib/property-access';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { hasPermission } from '@/lib/rbac';

const frontDeskRoles = ['FRONT_DESK', 'FRONT_DESK_MANAGER', 'RECEPTIONIST'];

const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

/** Requests application of a property guest-credit entry to another open guest folio. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ entryId: string }> }) {
  try {
    const user = await resolveUser(req);
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required.', 401);
    const { entryId } = await params;
    const body = await req.json().catch(() => ({}));
    const targetFolioId = String(body.targetFolioId || '');
    const amount = Number(body.amount);
    const reason = String(body.reason || '').trim();
    const idempotencyKey = req.headers.get('x-idempotency-key') || `GUEST_CREDIT_APPLICATION:${entryId}:${targetFolioId}:${amount.toFixed(2)}`;
    if (!isUuid(entryId) || !isUuid(targetFolioId)) return errorResponse('INVALID_REQUEST', 'Choose a valid guest credit and target folio.', 400);
    if (!Number.isFinite(amount) || amount <= 0) return errorResponse('INVALID_AMOUNT', 'Amount must be greater than zero.', 400);
    if (reason.length < 10) return errorResponse('INVALID_REQUEST', 'Provide a reason of at least 10 characters.', 400);

    const entry = await prisma.cityLedgerEntry.findUnique({ where: { id: entryId }, select: { id: true, propertyId: true, guestId: true, type: true, status: true, amount: true, currency: true, accountId: true } });
    const target = await prisma.folio.findUnique({ where: { id: targetFolioId }, select: { id: true, propertyId: true, reservationId: true, guestId: true, status: true, currency: true } });
    if (!entry || entry.type !== 'REFUND_OWED' || entry.status !== 'OPEN') return errorResponse('CREDIT_NOT_AVAILABLE', 'This guest credit is no longer available.', 409);
    if (!target || target.status !== 'OPEN' || !target.reservationId) return errorResponse('FOLIO_NOT_AVAILABLE', 'Choose an open guest folio.', 409);
    if (entry.propertyId !== target.propertyId || String(entry.currency || 'NGN').toUpperCase() !== String(target.currency || 'NGN').toUpperCase()) return errorResponse('INVALID_TARGET', 'Credit and target folio must belong to the same property and currency.', 409);
    await assertPropertyAccess(user.id, entry.propertyId);
    const role = String((user as any).role || '').toUpperCase();
    const canApply = frontDeskRoles.includes(role)
      || await hasPermission(user.id, 'receivables', 'collect', entry.propertyId)
      || await hasPermission(user.id, 'folio', 'apply_guest_credit', entry.propertyId);
    if (!canApply) return errorResponse('FORBIDDEN', 'Front Desk guest-credit access required.', 403);
    if (await isNightAuditTransactionLocked(entry.propertyId)) return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Guest-credit applications are paused while Night Audit is posting.', 409);

    const allocated = await prisma.cityLedgerAllocation.aggregate({ where: { paymentId: entry.id }, _sum: { amount: true } });
    const available = Number(entry.amount) - Number(allocated._sum.amount || 0);
    if (amount > available + 0.01) return errorResponse('INSUFFICIENT_CREDIT', 'The available credit is lower than the requested amount.', 409);

    const approval = await prisma.approvalRequest.upsert({
      where: { idempotencyKey },
      create: {
        propertyId: entry.propertyId, type: 'GUEST_CREDIT_APPLICATION', status: 'PENDING', executionStatus: 'NOT_APPLIED', requestedBy: user.id, requestedAt: new Date(), amount, currency: entry.currency || target.currency, reason, idempotencyKey,
        details: { stage: 'ANY_APPROVED', creditEntryId: entry.id, sourceGuestId: entry.guestId, targetFolioId: target.id, targetReservationId: target.reservationId, targetGuestId: target.guestId, availableCredit: available, requestedAmount: amount, source: 'FRONT_DESK_GUEST_CREDITS' },
        snapshot: { creditEntryId: entry.id, targetFolioId: target.id, amount, currency: entry.currency || target.currency },
      },
      update: {},
    });
    return successResponse({ approvalId: approval.id, status: approval.status, executionStatus: approval.executionStatus, message: 'Guest-credit application submitted for approval.' }, 202);
  } catch (error: any) {
    console.error('[Guest credit application request]', error);
    return errorResponse('INTERNAL_ERROR', 'Unable to submit guest-credit application.', 500);
  }
}
