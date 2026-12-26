import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { createAuditLog } from '@/lib/audit';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';
import { getPropertyBusinessDate, parseUtcDateOnly } from '@/lib/date-utils';
import { computeRateBreakdown, resolveBreakdownConfig } from '@/lib/room-rate-breakdown';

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
    const { id } = await params;

    const approval = await prisma.approvalRequest.findUnique({ where: { id } });
    if (!approval || approval.type !== 'STAY_TIMING_CONCESSION') {
      return errorResponse('NOT_FOUND', 'Stay timing concession approval request not found', 404);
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
    const reservationId = String(details.reservationId || '');
    const kind: 'EARLY_CHECK_IN' | 'LATE_CHECK_OUT' =
      details.kind === 'LATE_CHECK_OUT' ? 'LATE_CHECK_OUT' : 'EARLY_CHECK_IN';
    const finalFee = Math.max(0, Number(details.finalFee ?? approval.amount ?? 0));
    const concessionType = details.concessionType === 'DISCOUNT' ? 'DISCOUNT' : 'WAIVER';

    const result = await prisma.$transaction(async (tx) => {
      const updatedApproval = await tx.approvalRequest.update({
        where: { id },
        data: {
          status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          executionStatus: decision === 'APPROVE' ? 'APPLIED' : 'NOT_APPLIED',
          reviewedBy: userId,
          reviewedAt: new Date(),
          details: { ...details, reviewNotes: reviewNote, decision },
        },
      });

      const postedCharges: Array<{ kind: string; amount: string }> = [];

      if (decision === 'APPROVE' && reservationId) {
        const reservation = await tx.reservation.findUnique({
          where: { id: reservationId },
          include: {
            property: { select: { id: true, timezone: true, businessDate: true, baseCurrency: true, settings: true } },
            folios: { where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' }, take: 1 },
          },
        });

        if (reservation && !reservation.deletedAt) {
          const finalDec = new Prisma.Decimal(finalFee.toFixed(2));
          await tx.reservation.update({
            where: { id: reservation.id },
            data: {
              ...(kind === 'EARLY_CHECK_IN'
                ? { earlyCheckIn: true, earlyCheckInCharge: finalDec }
                : { lateCheckOut: true, lateCheckOutCharge: finalDec }),
              internalNotes: [
                reservation.internalNotes,
                `${kind === 'EARLY_CHECK_IN' ? 'Early check-in' : 'Late check-out'} ${concessionType.toLowerCase()} approved (final fee ${finalDec.toFixed(2)})${reviewNote ? ` · ${reviewNote}` : ''}`,
              ]
                .filter(Boolean)
                .join('\n'),
              version: { increment: 1 },
            },
          });

          const openFolio = reservation.folios[0];
          if (finalFee > 0 && openFolio) {
            const opId = `stay-timing-approval:${approval.id}`;
            const existingItem = await tx.folioItem.findFirst({ where: { operationId: opId }, select: { id: true } });
            if (!existingItem) {
              const tz = reservation.property.timezone || 'Africa/Lagos';
              const businessDate =
                (reservation.property.businessDate && parseUtcDateOnly(reservation.property.businessDate)) ||
                getPropertyBusinessDate(tz);
              const settingsObj =
                reservation.property.settings && typeof reservation.property.settings === 'object' && !Array.isArray(reservation.property.settings)
                  ? (reservation.property.settings as Record<string, any>)
                  : null;
              const taxConfig = resolveBreakdownConfig(settingsObj);
              const breakdown = computeRateBreakdown(finalFee, { ...taxConfig, complimentaryFoodAmount: 0 }, false, undefined, false);
              const netDec = new Prisma.Decimal(breakdown.netAccommodation.toFixed(2));
              const vatDec = new Prisma.Decimal(breakdown.vatAmount.toFixed(2));
              const scDec = new Prisma.Decimal(breakdown.serviceChargeAmount.toFixed(2));
              const currency = openFolio.currency || reservation.currency || reservation.property.baseCurrency || 'NGN';
              const label = kind === 'EARLY_CHECK_IN' ? 'Early Check-In Fee (Discounted)' : 'Late Check-Out Fee (Discounted)';

              await tx.folioItem.create({
                data: {
                  folioId: openFolio.id,
                  businessDate,
                  type: 'CHARGE',
                  source: 'MANUAL',
                  revenueCategory: 'ROOM',
                  revenueClass: kind,
                  description: `${label}${breakdown.vatAmount > 0 || breakdown.serviceChargeAmount > 0 ? ' (Net)' : ''} (${reservation.confirmationNumber})`,
                  quantity: 1,
                  unitAmount: netDec,
                  amount: netDec,
                  currency,
                  baseAmount: netDec,
                  postedBy: userId,
                  operationId: opId,
                  reservationId: reservation.id,
                  guestId: reservation.primaryGuestId,
                },
              });

              if (vatDec.gt(0)) {
                await tx.folioItem.create({
                  data: {
                    folioId: openFolio.id,
                    businessDate,
                    type: 'TAX',
                    source: 'MANUAL',
                    revenueCategory: 'TAX',
                    revenueClass: 'VAT',
                    description: `${label} VAT (${(taxConfig.vatRate * 100).toFixed(1)}%) (${reservation.confirmationNumber})`,
                    quantity: 1,
                    unitAmount: vatDec,
                    amount: vatDec,
                    currency,
                    baseAmount: vatDec,
                    postedBy: userId,
                    operationId: `${opId}:VAT`,
                    reservationId: reservation.id,
                    guestId: reservation.primaryGuestId,
                  },
                });
              }

              if (scDec.gt(0)) {
                await tx.folioItem.create({
                  data: {
                    folioId: openFolio.id,
                    businessDate,
                    type: 'CHARGE',
                    source: 'MANUAL',
                    revenueCategory: 'OTHER',
                    revenueClass: 'SERVICE_CHARGE',
                    description: `${label} Service Charge (${(taxConfig.serviceChargeRate * 100).toFixed(0)}%) (${reservation.confirmationNumber})`,
                    quantity: 1,
                    unitAmount: scDec,
                    amount: scDec,
                    currency,
                    baseAmount: scDec,
                    postedBy: userId,
                    operationId: `${opId}:SC`,
                    reservationId: reservation.id,
                    guestId: reservation.primaryGuestId,
                  },
                });
              }

              const totalPosted = netDec.add(vatDec).add(scDec);
              await tx.folio.update({
                where: { id: openFolio.id },
                data: {
                  totalCharges: { increment: totalPosted },
                  balance: { increment: totalPosted },
                },
              });

              postedCharges.push({ kind, amount: totalPosted.toFixed(2) });
            }
          }
        }
      }

      return { approval: updatedApproval, postedCharges };
    });

    await createAuditLog({
      organizationId: (session.user as { organizationId?: string }).organizationId || approval.propertyId,
      propertyId: approval.propertyId,
      userId,
      action: decision === 'APPROVE' ? 'STAY_TIMING_CONCESSION_APPROVED' : 'STAY_TIMING_CONCESSION_REJECTED',
      resource: 'ApprovalRequest',
      resourceId: approval.id,
      newValue: { decision, finalFee, concessionType, kind, reviewNote, postedCharges: result.postedCharges },
    }).catch(() => undefined);

    return successResponse(result);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Stay Timing Approval PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to process stay timing approval', 500);
  }
}
