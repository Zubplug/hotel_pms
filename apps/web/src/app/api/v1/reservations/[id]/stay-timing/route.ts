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

const stayTimingSchema = z.object({
  earlyCheckIn: z.boolean().optional(),
  lateCheckOut: z.boolean().optional(),
  earlyCheckInCharge: z.union([z.number(), z.string()]).optional().nullable(),
  lateCheckOutCharge: z.union([z.number(), z.string()]).optional().nullable(),
  postChargeToFolio: z.boolean().optional().default(true),
  operationId: z.string().max(120).optional(),
  notes: z.string().max(500).optional(),
  /** When set, creates a PENDING ApprovalRequest for Management & blocks Night Audit until decided. */
  concession: z
    .object({
      kind: z.enum(['EARLY_CHECK_IN', 'LATE_CHECK_OUT']),
      concessionType: z.enum(['WAIVER', 'DISCOUNT']),
      calculatedFee: z.number().min(0),
      finalFee: z.number().min(0),
      reason: z.string().min(2).max(500),
      timeHHMM: z.string().max(10).optional(),
    })
    .optional(),
});

function parsePositiveDecimal(value: number | string | null | undefined): Prisma.Decimal | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return new Prisma.Decimal(num.toFixed(2));
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const staffId = (session.user as { id: string }).id;
    const { id } = await params;

    const body = await req.json();
    const parsed = stayTimingSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid stay timing payload', 400);
    }
    const data = parsed.data;

    const reservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        property: { select: { id: true, organizationId: true, timezone: true, businessDate: true, baseCurrency: true, settings: true } },
        primaryGuest: { select: { id: true, firstName: true, lastName: true } },
        reservationRooms: { include: { room: { select: { number: true } } }, take: 1 },
        folios: {
          where: { status: 'OPEN' },
          orderBy: { createdAt: 'asc' },
          take: 1,
        },
      },
    });
    if (!reservation || reservation.deletedAt) {
      return errorResponse('NOT_FOUND', 'Reservation not found', 404);
    }

    await assertPropertyAccess(staffId, reservation.propertyId);

    const earlyCharge = data.earlyCheckInCharge !== undefined ? parsePositiveDecimal(data.earlyCheckInCharge) : undefined;
    const lateCharge = data.lateCheckOutCharge !== undefined ? parsePositiveDecimal(data.lateCheckOutCharge) : undefined;

    if (data.earlyCheckInCharge !== undefined && data.earlyCheckInCharge !== null && data.earlyCheckInCharge !== '' && earlyCharge === null) {
      return errorResponse('VALIDATION_ERROR', 'Early check-in charge must be a non-negative number', 400);
    }
    if (data.lateCheckOutCharge !== undefined && data.lateCheckOutCharge !== null && data.lateCheckOutCharge !== '' && lateCharge === null) {
      return errorResponse('VALIDATION_ERROR', 'Late check-out charge must be a non-negative number', 400);
    }

    const tz = reservation.property.timezone || 'Africa/Lagos';
    const businessDate =
      (reservation.property.businessDate && parseUtcDateOnly(reservation.property.businessDate)) ||
      getPropertyBusinessDate(tz);
    const baseOpId = data.operationId || `stay-timing:${id}:${Date.now()}`;
    const settingsObj =
      reservation.property.settings && typeof reservation.property.settings === 'object' && !Array.isArray(reservation.property.settings)
        ? (reservation.property.settings as Record<string, any>)
        : null;
    const taxConfig = resolveBreakdownConfig(settingsObj);
    const feeTaxConfig = { ...taxConfig, complimentaryFoodAmount: 0 };

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.reservation.update({
        where: { id },
        data: {
          ...(data.earlyCheckIn !== undefined ? { earlyCheckIn: data.earlyCheckIn } : {}),
          ...(data.lateCheckOut !== undefined ? { lateCheckOut: data.lateCheckOut } : {}),
          ...(earlyCharge !== undefined ? { earlyCheckInCharge: earlyCharge } : {}),
          ...(lateCharge !== undefined ? { lateCheckOutCharge: lateCharge } : {}),
          ...(data.notes !== undefined
            ? {
                internalNotes: reservation.internalNotes
                  ? `${reservation.internalNotes}\n${data.notes}`
                  : data.notes,
              }
            : {}),
          version: { increment: 1 },
        },
        select: {
          id: true,
          earlyCheckIn: true,
          lateCheckOut: true,
          earlyCheckInCharge: true,
          lateCheckOutCharge: true,
          internalNotes: true,
          version: true,
        },
      });

      const postedCharges: Array<{
        kind: string;
        amount: string;
        netAmount: string;
        vatAmount: string;
        serviceChargeAmount: string;
        operationId: string;
      }> = [];
      let approvalRequest: any = null;
      const openFolio = reservation.folios[0];

      if (data.concession) {
        const c = data.concession;
        const discountAmount = Math.max(0, Number((c.calculatedFee - c.finalFee).toFixed(2)));
        const currency = openFolio?.currency || reservation.currency || reservation.property.baseCurrency || 'NGN';
        const guestName = reservation.primaryGuest
          ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim()
          : 'Guest';
        const roomNumber = reservation.reservationRooms[0]?.room?.number || 'Unassigned';

        approvalRequest = await tx.approvalRequest.create({
          data: {
            propertyId: reservation.propertyId,
            type: 'STAY_TIMING_CONCESSION',
            status: 'PENDING',
            executionStatus: 'NOT_APPLIED',
            requestedBy: staffId,
            beneficiaryType: 'GUEST',
            beneficiaryGuestId: reservation.primaryGuestId,
            amount: new Prisma.Decimal(c.finalFee.toFixed(2)),
            currency,
            reason: c.reason.trim(),
            details: {
              reservationId: reservation.id,
              confirmationNumber: reservation.confirmationNumber,
              guestName,
              roomNumber,
              kind: c.kind,
              concessionType: c.concessionType,
              calculatedFee: Number(c.calculatedFee.toFixed(2)),
              discountAmount,
              finalFee: Number(c.finalFee.toFixed(2)),
              timeHHMM: c.timeHHMM || null,
              currency,
              operationId: baseOpId,
            },
          },
        });
      } else if (data.postChargeToFolio && openFolio) {
        const candidates: Array<{ kind: 'EARLY_CHECK_IN' | 'LATE_CHECK_OUT'; label: string; amt: Prisma.Decimal | null | undefined; enabled: boolean }> = [
          {
            kind: 'EARLY_CHECK_IN',
            label: 'Early Check-In Fee',
            amt: earlyCharge,
            enabled: data.earlyCheckIn === true,
          },
          {
            kind: 'LATE_CHECK_OUT',
            label: 'Late Check-Out Fee',
            amt: lateCharge,
            enabled: data.lateCheckOut === true,
          },
        ];

        const currency = openFolio.currency || reservation.currency || reservation.property.baseCurrency || 'NGN';

        for (const item of candidates) {
          if (!item.enabled || !item.amt || item.amt.lte(0)) continue;
          const opId = `${baseOpId}:${item.kind}`;
          const existingItem = await tx.folioItem.findFirst({ where: { operationId: opId }, select: { id: true } });
          if (existingItem) continue;

          const grossNum = Number(item.amt.toFixed(2));
          const breakdown = computeRateBreakdown(grossNum, feeTaxConfig, false, undefined, false);
          const netDec = new Prisma.Decimal(breakdown.netAccommodation.toFixed(2));
          const vatDec = new Prisma.Decimal(breakdown.vatAmount.toFixed(2));
          const scDec = new Prisma.Decimal(breakdown.serviceChargeAmount.toFixed(2));

          // 1. Net Room Fee (GL 4050 / ROOM)
          await tx.folioItem.create({
            data: {
              folioId: openFolio.id,
              businessDate,
              type: 'CHARGE',
              source: 'MANUAL',
              revenueCategory: 'ROOM',
              revenueClass: item.kind,
              description: `${item.label}${breakdown.vatAmount > 0 || breakdown.serviceChargeAmount > 0 ? ' (Net)' : ''} (${reservation.confirmationNumber})`,
              quantity: 1,
              unitAmount: netDec,
              amount: netDec,
              currency,
              baseAmount: netDec,
              postedBy: staffId,
              operationId: opId,
              reservationId: reservation.id,
              guestId: reservation.primaryGuestId,
            },
          });

          // 2. VAT (GL 2200 / TAX)
          if (vatDec.gt(0)) {
            await tx.folioItem.create({
              data: {
                folioId: openFolio.id,
                businessDate,
                type: 'TAX',
                source: 'MANUAL',
                revenueCategory: 'TAX',
                revenueClass: 'VAT',
                description: `${item.label} VAT (${(taxConfig.vatRate * 100).toFixed(1)}%) (${reservation.confirmationNumber})`,
                quantity: 1,
                unitAmount: vatDec,
                amount: vatDec,
                currency,
                baseAmount: vatDec,
                postedBy: staffId,
                operationId: `${opId}:VAT`,
                reservationId: reservation.id,
                guestId: reservation.primaryGuestId,
              },
            });
          }

          // 3. Service Charge (GL 2210 / SERVICE_CHARGE)
          if (scDec.gt(0)) {
            await tx.folioItem.create({
              data: {
                folioId: openFolio.id,
                businessDate,
                type: 'CHARGE',
                source: 'MANUAL',
                revenueCategory: 'OTHER',
                revenueClass: 'SERVICE_CHARGE',
                description: `${item.label} Service Charge (${(taxConfig.serviceChargeRate * 100).toFixed(0)}%) (${reservation.confirmationNumber})`,
                quantity: 1,
                unitAmount: scDec,
                amount: scDec,
                currency,
                baseAmount: scDec,
                postedBy: staffId,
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

          postedCharges.push({
            kind: item.kind,
            amount: totalPosted.toFixed(2),
            netAmount: netDec.toFixed(2),
            vatAmount: vatDec.toFixed(2),
            serviceChargeAmount: scDec.toFixed(2),
            operationId: opId,
          });
        }
      }

      return { reservation: updated, postedCharges, approvalRequest };
    });

    await createAuditLog({
      organizationId: (session.user as { organizationId?: string }).organizationId || reservation.property.organizationId,
      propertyId: reservation.propertyId,
      userId: staffId,
      action: 'RESERVATION_STAY_TIMING_UPDATED',
      resource: 'Reservation',
      resourceId: reservation.id,
      newValue: {
        earlyCheckIn: result.reservation.earlyCheckIn,
        lateCheckOut: result.reservation.lateCheckOut,
        earlyCheckInCharge: result.reservation.earlyCheckInCharge?.toString() ?? null,
        lateCheckOutCharge: result.reservation.lateCheckOutCharge?.toString() ?? null,
        postedCharges: result.postedCharges,
      },
    }).catch(() => undefined);

    return successResponse(result);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Reservation Stay Timing POST]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update stay timing', 500);
  }
}
