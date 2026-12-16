import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { successResponse } from '@/lib/api-response';
import {
  corsHeaders,
  corsPreflightResponse,
  resolvePublicApiContext,
  isErrorResponse,
  checkRateLimit,
  rateLimitIdentity,
} from '@/lib/booking-engine/middleware';

export async function OPTIONS(req: NextRequest) {
  return await corsPreflightResponse(req);
}

export async function GET(req: NextRequest) {
  const ip = rateLimitIdentity(req);
  if (!(await checkRateLimit(ip, 'rooms'))) {
    return new Response(JSON.stringify({ error: 'TOO_MANY_REQUESTS' }), {
      status: 429,
      headers: corsHeaders(req),
    });
  }

  const ctx = await resolvePublicApiContext(req);
  if (isErrorResponse(ctx)) return ctx;

  const property = await prisma.property.findUnique({
    where: { id: ctx.propertyId },
    select: { settings: true },
  });
  const breakfastConfig = (property?.settings as { roomRateBreakdown?: { enabled?: boolean; complimentaryFoodAmount?: number } } | null)?.roomRateBreakdown;
  const breakfastIncluded = breakfastConfig?.enabled !== false && (breakfastConfig?.complimentaryFoodAmount ?? 3000) > 0;

  const roomTypes = await prisma.roomType.findMany({
    where: { propertyId: ctx.propertyId, isActive: true, deletedAt: null },
    select: {
      id: true,
      name: true,
      description: true,
      maxOccupancy: true,
      baseRate: true,
      currency: true,
      photos: true,
      amenities: true,
    },
    orderBy: { name: 'asc' }
  });

  const res = successResponse({ breakfastIncluded, data: roomTypes }, 200);
  Object.entries(corsHeaders(req, ctx.allowedOrigins)).forEach(([k, v]) => res.headers.set(k, v));
  // Keep the public catalogue cacheable, but make room edits visible promptly.
  res.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  return res;
}
