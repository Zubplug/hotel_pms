// POST /api/v1/public/promotion
// Applies or replaces a promotion on an active booking hold.
// The hold token is never stored or returned by the server.
import { NextRequest } from 'next/server';
import crypto from 'crypto';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import {
  corsHeaders,
  corsPreflightResponse,
  resolvePublicApiContext,
  isErrorResponse,
  checkRateLimit,
  rateLimitIdentity,
} from '@/lib/booking-engine/middleware';
import { ReservationPricingService } from '@/lib/booking-engine/pricing-service';
import { PromotionValidationError, quoteHotelPromotion, promotionSnapshot } from '@/lib/booking-engine/hotel-promotions';

export async function OPTIONS(req: NextRequest) {
  return corsPreflightResponse(req);
}

export async function GET(req: NextRequest) {
  const ctx = await resolvePublicApiContext(req);
  if (isErrorResponse(ctx)) return ctx;
  const now = new Date();
  const promotion = await (prisma as any).hotelBookingPromotion.findFirst({
    where: {
      propertyId: ctx.propertyId,
      status: 'ACTIVE',
      websiteOnly: true,
      validFrom: { lte: now },
      validTo: { gt: now },
    },
    orderBy: [{ validTo: 'asc' }, { discountBps: 'desc' }],
    select: { code: true, name: true, description: true, discountBps: true, minimumNights: true },
  });
  const res = successResponse({ promotion }, 200);
  Object.entries(corsHeaders(req, ctx.allowedOrigins)).forEach(([k, v]) => res.headers.set(k, v));
  return res;
}

export async function POST(req: NextRequest) {
  const ip = rateLimitIdentity(req);
  if (!(await checkRateLimit(ip, 'promotion'))) {
    return new Response(JSON.stringify({ error: 'TOO_MANY_REQUESTS' }), { status: 429, headers: corsHeaders(req) });
  }

  const ctx = await resolvePublicApiContext(req);
  if (isErrorResponse(ctx)) return ctx;

  let body: any;
  try { body = await req.json(); } catch { return errorResponse('BAD_REQUEST', 'Invalid JSON body', 400); }
  const holdToken = typeof body?.holdToken === 'string' ? body.holdToken : '';
  const promotionCode = body?.promotionCode;
  if (!holdToken || holdToken.length < 32) return errorResponse('BAD_REQUEST', 'holdToken is required', 400);

  const tokenHash = crypto.createHash('sha256').update(holdToken).digest('hex');
  try {
    const result = await prisma.$transaction(async (tx) => {
      const hold = await (tx as any).bookingHold.findFirst({
        where: { tokenHash, propertyId: ctx.propertyId, status: 'ACTIVE' },
      });
      if (!hold) throw new Error('This booking hold is no longer active. Please start the booking again.');
      if (hold.expiresAt < new Date()) throw new Error('This booking hold has expired. Please start the booking again.');

      const config = await (tx as any).bookingEngineConfig.findUnique({
        where: { propertyId: ctx.propertyId },
        select: { paymentMode: true },
      });
      if (!config?.paymentMode) throw new Error('Online booking is not available for this property.');

      const snapshot = hold.quoteSnapshot as any;
      const quote = await ReservationPricingService.quote(tx as any, {
        propertyId: ctx.propertyId,
        ratePlanId: snapshot.ratePlanId,
        roomTypeId: hold.roomTypeId,
        checkIn: hold.checkIn,
        checkOut: hold.checkOut,
        paymentMode: config.paymentMode,
      });
      const promotion = await quoteHotelPromotion(tx as any, {
        propertyId: ctx.propertyId,
        code: promotionCode,
        roomTypeId: hold.roomTypeId,
        checkIn: hold.checkIn,
        checkOut: hold.checkOut,
        subtotal: quote.subtotal,
        nightlyRates: quote.nightlyRates,
      });
      const finalQuote = promotion ? {
        ...quote,
        subtotal: promotion.subtotal,
        depositAmount: quote.depositAmount
          ? Math.round(Number(quote.depositAmount) * promotion.subtotal / Math.max(1, Number(quote.subtotal)) * 100) / 100
          : quote.depositAmount,
        snapshot: { ...(quote.snapshot as any), subtotal: promotion.subtotal, promotion: promotionSnapshot(promotion) },
      } : quote;

      await (tx as any).bookingHold.update({
        where: { id: hold.id },
        data: { quoteSnapshot: finalQuote.snapshot as any, promotionCode: promotion?.code ?? null },
      });
      return { quote: finalQuote, promotion };
    }, { isolationLevel: 'Serializable', maxWait: 10_000, timeout: 30_000 });

    const res = successResponse({
      pricing: {
        nights: result.quote.nights,
        currency: result.quote.currency,
        subtotal: result.quote.subtotal,
        depositAmount: result.quote.depositAmount,
        depositType: result.quote.depositType,
      },
      promotion: result.promotion ? promotionSnapshot(result.promotion) : null,
    }, 200);
    Object.entries(corsHeaders(req, ctx.allowedOrigins)).forEach(([k, v]) => res.headers.set(k, v));
    return res;
  } catch (err: any) {
    if (err instanceof PromotionValidationError) return errorResponse(err.code, err.message, 400);
    if (err.message?.includes('hold') || err.message?.includes('booking')) return errorResponse('GONE', err.message, 410);
    console.error('[v1/public/promotion POST]', err);
    return errorResponse('INTERNAL_ERROR', 'Could not apply promotion', 500);
  }
}
