import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { getPropertyBusinessDate, parseUtcDateOnly } from '@/lib/date-utils';
import { computeRateBreakdown, resolveBreakdownConfig } from '@/lib/room-rate-breakdown';

const REQUEST_TYPES = [
  'WAKE_UP_CALL',
  'EXTRA_BED',
  'AIRPORT_TRANSFER',
  'LAUNDRY',
  'ROOM_SERVICE',
  'SPECIAL_REQUEST',
  'OTHER',
] as const;

const createRequestSchema = z.object({
  propertyId: z.string().uuid(),
  reservationId: z.string().uuid(),
  type: z.enum(REQUEST_TYPES),
  scheduledFor: z.string().optional().nullable(),
  description: z.string().min(1).max(600),
  charge: z.union([z.number(), z.string()]).optional().nullable(),
  postChargeToFolio: z.boolean().optional().default(false),
  assignedTo: z.string().uuid().optional().nullable(),
  operationId: z.string().max(120).optional(),
  concession: z
    .object({
      catalogItemId: z.string().max(120).optional().nullable(),
      serviceName: z.string().max(160).optional().nullable(),
      concessionType: z.enum(['WAIVER', 'DISCOUNT']),
      catalogPrice: z.number().positive(),
      finalFee: z.number().min(0),
      reason: z.string().min(3).max(600),
    })
    .optional()
    .nullable(),
});

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const staffId = (session.user as { id: string }).id;
    const ctx = await requireOrganizationContext(staffId);

    const url = new URL(req.url);
    const propertyId = url.searchParams.get('propertyId');
    if (!propertyId) return errorResponse('BAD_REQUEST', 'propertyId is required', 400);
    if (!ctx.propertyIds.includes(propertyId) && !(session.user as { isSuperAdmin?: boolean }).isSuperAdmin) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }

    const status = url.searchParams.get('status');
    const type = url.searchParams.get('type');
    const reservationId = url.searchParams.get('reservationId');

    const requests = await prisma.guestServiceRequest.findMany({
      where: {
        propertyId,
        isActive: true,
        ...(status && status !== 'ALL' ? { status } : {}),
        ...(type && type !== 'ALL' ? { type } : {}),
        ...(reservationId ? { reservationId } : {}),
      },
      include: {
        guest: { select: { id: true, firstName: true, lastName: true, phone: true, isVip: true, vipLevel: true } },
        reservation: {
          select: {
            id: true,
            confirmationNumber: true,
            status: true,
            reservationRooms: { include: { room: { select: { id: true, number: true } } }, take: 1 },
          },
        },
      },
      orderBy: [{ scheduledFor: 'asc' }, { requestedAt: 'desc' }],
      take: 200,
    });

    const data = requests.map((r) => ({
      id: r.id,
      propertyId: r.propertyId,
      reservationId: r.reservationId,
      guestId: r.guestId,
      guestName: `${r.guest.firstName} ${r.guest.lastName}`.trim(),
      guestPhone: r.guest.phone || '',
      isVip: r.guest.isVip,
      vipLevel: r.guest.vipLevel,
      roomId: r.roomId || r.reservation.reservationRooms[0]?.room?.id || null,
      roomNumber: r.reservation.reservationRooms[0]?.room?.number || 'Unassigned',
      confirmationNumber: r.reservation.confirmationNumber,
      type: r.type,
      status: r.status,
      description: r.description || '',
      charge: r.charge !== null ? Number(r.charge) : null,
      requestedAt: r.requestedAt.toISOString(),
      scheduledFor: r.scheduledFor ? r.scheduledFor.toISOString() : null,
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      assignedTo: r.assignedTo,
      details: r.details,
      updatedAt: r.updatedAt.toISOString(),
    }));

    return successResponse(data);
  } catch (err) {
    console.error('[FrontDesk Requests GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load guest requests', 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const staffId = (session.user as { id: string }).id;
    const ctx = await requireOrganizationContext(staffId);

    const body = await req.json();
    const parsed = createRequestSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid request payload', 400);
    }
    const data = parsed.data;

    if (!ctx.propertyIds.includes(data.propertyId) && !(session.user as { isSuperAdmin?: boolean }).isSuperAdmin) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }

    const reservation = await prisma.reservation.findUnique({
      where: { id: data.reservationId },
      include: {
        property: { select: { timezone: true, businessDate: true, baseCurrency: true, settings: true } },
        primaryGuest: { select: { id: true, firstName: true, lastName: true } },
        reservationRooms: { include: { room: { select: { id: true, number: true } } }, take: 1 },
        folios: { where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' }, take: 1 },
      },
    });
    if (!reservation || reservation.propertyId !== data.propertyId || reservation.deletedAt) {
      return errorResponse('NOT_FOUND', 'Reservation not found for this property', 404);
    }

    const concession = data.concession ?? null;
    if (concession) {
      if (concession.concessionType === 'WAIVER' && concession.finalFee !== 0) {
        return errorResponse('VALIDATION_ERROR', 'A complimentary waiver must have a final fee of 0.', 400);
      }
      if (
        concession.concessionType === 'DISCOUNT' &&
        (concession.finalFee <= 0 || concession.finalFee >= concession.catalogPrice)
      ) {
        return errorResponse(
          'VALIDATION_ERROR',
          `Discounted fee must be greater than 0 and less than ${concession.catalogPrice.toLocaleString()}.`,
          400,
        );
      }
    }

    const parsedCharge =
      concession !== null
        ? concession.finalFee
        : data.charge !== undefined && data.charge !== null && data.charge !== ''
          ? Number(data.charge)
          : null;
    if (parsedCharge !== null && (!Number.isFinite(parsedCharge) || parsedCharge < 0)) {
      return errorResponse('VALIDATION_ERROR', 'Charge must be a non-negative number', 400);
    }
    const chargeDec = parsedCharge !== null ? new Prisma.Decimal(parsedCharge.toFixed(2)) : null;

    const scheduledDate = data.scheduledFor ? new Date(data.scheduledFor) : null;
    if (scheduledDate && Number.isNaN(scheduledDate.getTime())) {
      return errorResponse('VALIDATION_ERROR', 'Invalid scheduledFor timestamp', 400);
    }

    const tz = reservation.property.timezone || 'Africa/Lagos';
    const businessDate =
      (reservation.property.businessDate && parseUtcDateOnly(reservation.property.businessDate)) ||
      getPropertyBusinessDate(tz);
    const settingsObj =
      reservation.property.settings && typeof reservation.property.settings === 'object' && !Array.isArray(reservation.property.settings)
        ? (reservation.property.settings as Record<string, any>)
        : null;
    const taxConfig = resolveBreakdownConfig(settingsObj);
    const serviceTaxConfig = { ...taxConfig, complimentaryFoodAmount: 0 };

    const created = await prisma.$transaction(async (tx) => {
      const baseDetails: Record<string, any> = data.operationId
        ? { operationId: data.operationId, createdByStaffId: staffId }
        : { createdByStaffId: staffId };

      if (concession) {
        baseDetails.concessionStatus = 'PENDING';
        baseDetails.concessionType = concession.concessionType;
        baseDetails.catalogItemId = concession.catalogItemId || null;
        baseDetails.serviceName = concession.serviceName || data.description.trim().slice(0, 80);
        baseDetails.catalogPrice = concession.catalogPrice;
        baseDetails.discountAmount = Math.max(0, concession.catalogPrice - concession.finalFee);
        baseDetails.finalFee = concession.finalFee;
        baseDetails.concessionReason = concession.reason.trim();
      }

      const request = await tx.guestServiceRequest.create({
        data: {
          propertyId: data.propertyId,
          reservationId: reservation.id,
          guestId: reservation.primaryGuestId,
          roomId: reservation.reservationRooms[0]?.room?.id || null,
          type: data.type,
          status: 'PENDING',
          description: data.description.trim(),
          scheduledFor: scheduledDate,
          charge: chargeDec,
          assignedTo: data.assignedTo || null,
          details: baseDetails,
        },
      });

      if (concession) {
        const currency = reservation.folios[0]?.currency || reservation.currency || reservation.property.baseCurrency || 'NGN';
        const guestName = `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim();
        const roomNumber = reservation.reservationRooms[0]?.room?.number || 'Unassigned';
        const approval = await tx.approvalRequest.create({
          data: {
            propertyId: data.propertyId,
            type: 'GUEST_SERVICE_CONCESSION',
            status: 'PENDING',
            executionStatus: 'NOT_APPLIED',
            requestedBy: staffId,
            amount: new Prisma.Decimal(concession.finalFee.toFixed(2)),
            currency,
            reason: concession.reason.trim(),
            details: {
              guestServiceRequestId: request.id,
              reservationId: reservation.id,
              confirmationNumber: reservation.confirmationNumber,
              guestName,
              roomNumber,
              serviceType: data.type,
              serviceName: concession.serviceName || data.description.trim().slice(0, 80),
              catalogItemId: concession.catalogItemId || null,
              concessionType: concession.concessionType,
              catalogPrice: concession.catalogPrice,
              discountAmount: Math.max(0, concession.catalogPrice - concession.finalFee),
              finalFee: concession.finalFee,
              currency,
            },
          },
        });

        return await tx.guestServiceRequest.update({
          where: { id: request.id },
          data: {
            details: {
              ...baseDetails,
              concessionApprovalId: approval.id,
            },
          },
        });
      }

      const openFolio = reservation.folios[0];
      if (data.postChargeToFolio && chargeDec && chargeDec.gt(0) && openFolio) {
        const opId = data.operationId ? `guest-req:${data.operationId}` : `guest-req:${request.id}`;
        const currency = openFolio.currency || reservation.currency || reservation.property.baseCurrency || 'NGN';
        const baseLabel = `${data.type.replace(/_/g, ' ')} — ${data.description.trim().slice(0, 80)}`;
        const grossNum = Number(chargeDec.toFixed(2));
        const breakdown = computeRateBreakdown(grossNum, serviceTaxConfig, false, undefined, false);
        const netDec = new Prisma.Decimal(breakdown.netAccommodation.toFixed(2));
        const vatDec = new Prisma.Decimal(breakdown.vatAmount.toFixed(2));
        const scDec = new Prisma.Decimal(breakdown.serviceChargeAmount.toFixed(2));

        // 1. Net Service Revenue (OTHER / <request.type>)
        await tx.folioItem.create({
          data: {
            folioId: openFolio.id,
            businessDate,
            type: 'CHARGE',
            source: 'MANUAL',
            revenueCategory: 'OTHER',
            revenueClass: data.type,
            description: `${baseLabel}${breakdown.vatAmount > 0 || breakdown.serviceChargeAmount > 0 ? ' (Net)' : ''}`,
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

        // 2. VAT (TAX / VAT)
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
              postedBy: staffId,
              operationId: `${opId}:VAT`,
              reservationId: reservation.id,
              guestId: reservation.primaryGuestId,
            },
          });
        }

        // 3. Service Charge (OTHER / SERVICE_CHARGE)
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

        const updatedDetails = {
          ...(request.details && typeof request.details === 'object' && !Array.isArray(request.details) ? (request.details as Record<string, any>) : {}),
          chargeOperationId: opId,
          postedChargeTotal: totalPosted.toFixed(2),
          postedNetAmount: netDec.toFixed(2),
          postedVatAmount: vatDec.toFixed(2),
          postedServiceChargeAmount: scDec.toFixed(2),
          folioId: openFolio.id,
        };
        return await tx.guestServiceRequest.update({
          where: { id: request.id },
          data: { details: updatedDetails },
        });
      }

      return request;
    });

    return successResponse(created);
  } catch (err) {
    console.error('[FrontDesk Requests POST]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to create guest request', 500);
  }
}
