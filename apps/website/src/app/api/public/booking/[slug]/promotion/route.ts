import { NextRequest } from "next/server";
import prisma from "@hotel-pms/db";
import { successResponse, errorResponse } from "@/lib/api-response";
import { corsHeaders, corsPreflightResponse, resolveBookingContext, isErrorResponse, checkRateLimit, clientIp } from "@/lib/booking-engine/middleware";
import { ReservationPricingService } from "@/lib/booking-engine/pricing-service";
import { quoteHotelPromotion } from "@/lib/booking-engine/hotel-promotions";

export async function OPTIONS(req: NextRequest) { return corsPreflightResponse(req); }

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!await checkRateLimit(clientIp(req), "promotion")) return errorResponse("TOO_MANY_REQUESTS", "Please try again shortly", 429);
  const ctx = await resolveBookingContext(slug); if (isErrorResponse(ctx)) return ctx;
  const body = await req.json().catch(() => ({}));
  const checkIn = new Date(body.checkIn); const checkOut = new Date(body.checkOut);
  if (!body.roomTypeId || !body.ratePlanId || isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) return errorResponse("BAD_REQUEST", "Room, rate and dates are required", 400);
  try {
    const quote = await ReservationPricingService.quote(prisma as any, { propertyId: ctx.property.id, ratePlanId: body.ratePlanId, roomTypeId: body.roomTypeId, checkIn, checkOut, paymentMode: ctx.config.paymentMode });
    const promotion = await quoteHotelPromotion(prisma as any, { propertyId: ctx.property.id, code: body.code, roomTypeId: body.roomTypeId, checkIn, checkOut, subtotal: quote.subtotal });
    const res = successResponse({ promotion, currency: quote.currency, originalSubtotal: quote.subtotal, subtotal: promotion?.subtotal ?? quote.subtotal }, 200);
    Object.entries(corsHeaders(req)).forEach(([k, v]) => res.headers.set(k, v)); return res;
  } catch (error: any) { const res = errorResponse("INVALID_PROMOTION", error?.message ?? "Promotion code is not valid for this booking", 422); Object.entries(corsHeaders(req)).forEach(([k, v]) => res.headers.set(k, v)); return res; }
}
