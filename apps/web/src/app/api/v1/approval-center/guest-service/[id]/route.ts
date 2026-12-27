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
    if (!approval || approval.type !== 'GUEST_SERVICE_CONCESSION') {
      return errorResponse('NOT_FOUND', 'Guest service concession approval request not found', 404);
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
    const guestServiceRequestId = String(details.guestServiceRequestId || '');
    const reservationId = String(details.reservationId || '');
    const serviceType = String(details.serviceType || 'SPECIAL_REQUEST');
    const serviceName = String(details.serviceName || serviceType.replace(/_/g, ' '));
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

      const postedCharges: Array<{ serviceType: string; amount: string }> = [];

      if (guestServiceRequestId) {
        const request = await tx.guestServiceRequest.findUnique({
          where: { id: guestServiceRequestId },
          include: {
            reservation: {
              include: {
                property: { select: { id: true, timezone: true, businessDate: true, baseCurrency: true, settings: true } },
                folios: { where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' }, take: 1 },
              },
            },
          },
        });

        if (request) {
          const existingDetails =
            request.details && typeof request.details === 'object' && !Array.isArray(request.details)
              ? (request.details as Record<string, any>)
              : {};

          if (decision === 'APPROVE') {
            const finalDec = new Prisma.Decimal(finalFee.toFixed(2));
            let chargeMeta: Record<string, any> = {};

            const openFolio = request.reservation?.folios[0];
            if (finalFee > 0 && openFolio && request.reservation && !request.reservation.deletedAt) {
              const opId = `guest-service-approval:${approval.id}`;
              const existingItem = await tx.folioItem.findFirst({ where: { operationId: opId }, select: { id: true } });
              if (!existingItem) {
                const prop = request.reservation.property;
                const tz = prop.timezone || 'Africa/Lagos';
                const businessDate =
                  (prop.businessDate && parseUtcDateOnly(prop.businessDate)) ||
                  getPropertyBusinessDate(tz);
                const settingsObj =
                  prop.settings && typeof prop.settings === 'object' && !Array.isArray(prop.settings)
                    ? (prop.settings as Record<string, any>)
                    : null;
                const taxConfig = resolveBreakdownConfig(settingsObj);
                const breakdown = computeRateBreakdown(finalFee, { ...taxConfig, complimentaryFoodAmount: 0 }, false, undefined, false);
                const netDec = new Prisma.Decimal(breakdown.netAccommodation.toFixed(2));
                const vatDec = new Prisma.Decimal(breakdown.vatAmount.toFixed(2));
                const scDec = new Prisma.Decimal(breakdown.serviceChargeAmount.toFixed(2));
                const currency = openFolio.currency || request.reservation.currency || prop.baseCurrency || 'NGN';
                const baseLabel = `${serviceName} (Discounted)`;

                await tx.folioItem.create({
                  data: {
                    folioId: openFolio.id,
                    businessDate,
                    type: 'CHARGE',
                    source: 'MANUAL',
                    revenueCategory: 'OTHER',
                    revenueClass: serviceType,
                    description: `${baseLabel}${breakdown.vatAmount > 0 || breakdown.serviceChargeAmount > 0 ? ' (Net)' : ''}`,
                    quantity: 1,
                    unitAmount: netDec,
                    amount: netDec,
                    currency,
                    baseAmount: netDec,
                    postedBy: userId,
                    operationId: opId,
                    reservationId: reservationId || request.reservationId,
                    guestId: request.guestId,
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
                      description: `${baseLabel} VAT (${(taxConfig.vatRate * 100).toFixed(1)}%)`,
                      quantity: 1,
                      unitAmount: vatDec,
                      amount: vatDec,
                      currency,
                      baseAmount: vatDec,
                      postedBy: userId,
                      operationId: `${opId}:VAT`,
                      reservationId: reservationId || request.reservationId,
                      guestId: request.guestId,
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
                      description: `${baseLabel} Service Charge (${(taxConfig.serviceChargeRate * 100).toFixed(0)}%)`,
                      quantity: 1,
                      unitAmount: scDec,
                      amount: scDec,
                      currency,
                      baseAmount: scDec,
                      postedBy: userId,
                      operationId: `${opId}:SC`,
                      reservationId: reservationId || request.reservationId,
                      guestId: request.guestId,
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

                chargeMeta = {
                  chargeOperationId: opId,
                  postedChargeTotal: totalPosted.toFixed(2),
                  postedNetAmount: netDec.toFixed(2),
                  postedVatAmount: vatDec.toFixed(2),
                  postedServiceChargeAmount: scDec.toFixed(2),
                  folioId: openFolio.id,
                };
                postedCharges.push({ serviceType, amount: totalPosted.toFixed(2) });
              }
            }

            await tx.guestServiceRequest.update({
              where: { id: request.id },
              data: {
                charge: finalDec,
                details: {
                  ...existingDetails,
                  ...chargeMeta,
                  concessionStatus: 'APPROVED',
                  concessionReviewedBy: userId,
                  concessionReviewedAt: new Date().toISOString(),
                  concessionReviewNote: reviewNote,
                },
              },
            });
          } else {
            await tx.guestServiceRequest.update({
              where: { id: request.id },
              data: {
                details: {
                  ...existingDetails,
                  concessionStatus: 'REJECTED',
                  concessionReviewedBy: userId,
                  concessionReviewedAt: new Date().toISOString(),
                  concessionReviewNote: reviewNote,
                },
              },
            });
          }
        }
      }

      return { approval: updatedApproval, postedCharges };
    });

    await createAuditLog({
      organizationId: (session.user as { organizationId?: string }).organizationId || approval.propertyId,
      propertyId: approval.propertyId,
      userId,
      action: decision === 'APPROVE' ? 'GUEST_SERVICE_CONCESSION_APPROVED' : 'GUEST_SERVICE_CONCESSION_REJECTED',
      resource: 'ApprovalRequest',
      resourceId: approval.id,
      newValue: { decision, finalFee, concessionType, serviceType, serviceName, reviewNote, postedCharges: result.postedCharges },
    }).catch(() => undefined);

    return successResponse(result);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Guest Service Approval PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to process guest service approval', 500);
  }
}
