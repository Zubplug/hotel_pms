import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { errorResponse, successResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { fromZonedTime } from 'date-fns-tz';
import { resolveVenueTimeZone } from '@/lib/events/venue-time';

const MANAGEMENT_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'OWNER', 'CEO', 'DIRECTOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER']);

async function context(propertyId: string | null) {
  const session = await auth();
  if (!session?.user?.id) return { error: errorResponse('UNAUTHORIZED', 'Authentication required', 401) } as const;
  const ctx = await requireOrganizationContext(session.user.id);
  const target = propertyId || ctx.propertyIds[0];
  if (!target || !ctx.propertyIds.includes(target) || !MANAGEMENT_ROLES.has(ctx.role)) {
    return { error: errorResponse('FORBIDDEN', 'General Manager or authorised management access is required', 403) } as const;
  }
  const property = await prisma.property.findFirst({ where: { id: target, organizationId: ctx.organizationId, isActive: true }, select: { id: true, organizationId: true, name: true, timezone: true } });
  if (!property) return { error: errorResponse('NOT_FOUND', 'Property not found', 404) } as const;
  return { session, ctx, property } as const;
}

/**
 * datetime-local values have no offset. They represent the hotel's local
 * clock, not the server's clock. Persist them as UTC using the property's
 * configured IANA timezone. ISO values with an explicit offset remain
 * supported for API clients.
 */
function parsePromotionInstant(value: unknown, timezone: string | null | undefined): Date {
  if (typeof value !== 'string' || !value.trim()) return new Date(NaN);
  const input = value.trim();
  const venueTimezone = resolveVenueTimeZone(timezone);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(input)) {
    return fromZonedTime(input, venueTimezone);
  }
  return new Date(input);
}

export async function GET(req: NextRequest) {
  try {
    const access = await context(req.nextUrl.searchParams.get('propertyId'));
    if ('error' in access) return access.error;
    const promotions = await (prisma as any).hotelBookingPromotion.findMany({ where: { propertyId: access.property.id }, orderBy: { createdAt: 'desc' } });
    return successResponse({ property: access.property, promotions });
  } catch (error) { console.error('[BOOKING_PROMOTIONS_GET]', error); return errorResponse('INTERNAL_ERROR', 'Unable to load booking promotions', 500); }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const access = await context(typeof body.propertyId === 'string' ? body.propertyId : null);
    if ('error' in access) return access.error;
    const code = String(body.code ?? '').trim().toUpperCase().replace(/\s+/g, '');
    const name = String(body.name ?? '').trim().slice(0, 120);
    const discountPercent = Number(body.discountPercent);
    const validFrom = parsePromotionInstant(body.validFrom, access.property.timezone);
    const validTo = parsePromotionInstant(body.validTo, access.property.timezone);
    if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code) || !name || !Number.isFinite(discountPercent) || discountPercent <= 0 || discountPercent > 100 || isNaN(validFrom.getTime()) || isNaN(validTo.getTime()) || validTo <= validFrom) return errorResponse('BAD_REQUEST', 'Enter a valid code, percentage and date range', 400);
    const roomTypeIds = Array.isArray(body.roomTypeIds) ? body.roomTypeIds.filter((id: unknown): id is string => typeof id === 'string') : [];
    const roomCount = await prisma.roomType.count({ where: { propertyId: access.property.id, id: { in: roomTypeIds }, isActive: true, deletedAt: null } });
    if (roomTypeIds.length !== roomCount) return errorResponse('BAD_REQUEST', 'One or more room types are invalid for this property', 400);
    const promotion = await (prisma as any).hotelBookingPromotion.create({ data: { organizationId: access.ctx.organizationId, propertyId: access.property.id, code, name, description: typeof body.description === 'string' ? body.description.trim().slice(0, 500) : null, discountBps: Math.round(discountPercent * 100), validFrom, validTo, stayFrom: body.stayFrom ? new Date(`${body.stayFrom}T00:00:00.000Z`) : null, stayTo: body.stayTo ? new Date(`${body.stayTo}T00:00:00.000Z`) : null, minimumNights: Math.max(1, Math.floor(Number(body.minimumNights) || 1)), maximumNights: body.maximumNights ? Math.max(1, Math.floor(Number(body.maximumNights))) : null, maxUsesTotal: body.maxUsesTotal ? Math.max(1, Math.floor(Number(body.maxUsesTotal))) : null, roomTypeIds, status: 'DRAFT', websiteOnly: true, createdByUserId: access.session.user.id, updatedByUserId: access.session.user.id } });
    await (prisma as any).auditLog.create({ data: { organizationId: access.ctx.organizationId, propertyId: access.property.id, userId: access.session.user.id, userEmail: access.session.user.email ?? null, userRole: access.ctx.role, action: 'HOTEL_PROMOTION_CREATED', resource: 'HotelBookingPromotion', resourceId: promotion.id, newValue: { code, discountPercent, status: 'DRAFT', websiteOnly: true }, requestId: `hotel-promotion:${promotion.id}:${crypto.randomUUID()}` } });
    return successResponse(promotion, 201);
  } catch (error: any) { if (error?.code === 'P2002') return errorResponse('CONFLICT', 'That promotion code already exists for this property', 409); console.error('[BOOKING_PROMOTIONS_POST]', error); return errorResponse('INTERNAL_ERROR', 'Unable to create booking promotion', 500); }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const access = await context(typeof body.propertyId === 'string' ? body.propertyId : null);
    if ('error' in access) return access.error;
    const id = String(body.id ?? '');
    const current = await (prisma as any).hotelBookingPromotion.findFirst({ where: { id, propertyId: access.property.id } });
    if (!current) return errorResponse('NOT_FOUND', 'Promotion not found', 404);

    if (body.action === 'edit') {
      const isDraft = current.status === 'DRAFT';
      const data: Record<string, unknown> = { updatedByUserId: access.session.user.id };
      const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
      const code = has('code') ? String(body.code ?? '').trim().toUpperCase().replace(/\s+/g, '') : current.code;
      const name = has('name') ? String(body.name ?? '').trim().slice(0, 120) : current.name;
      const discountPercent = has('discountPercent') ? Number(body.discountPercent) : Number(current.discountBps) / 100;
      const validFrom = has('validFrom') ? parsePromotionInstant(body.validFrom, access.property.timezone) : new Date(current.validFrom);
      const validTo = has('validTo') ? parsePromotionInstant(body.validTo, access.property.timezone) : new Date(current.validTo);

      if (!isDraft && has('code') && code !== current.code) return errorResponse('CONFLICT', 'Published promotion codes cannot be changed. Create a new promotion instead.', 409);
      if (!isDraft && has('discountPercent') && Math.round(discountPercent * 100) !== current.discountBps) return errorResponse('CONFLICT', 'Published discount percentages cannot be changed. Create a new promotion instead.', 409);
      if (!isDraft && has('validFrom') && validFrom.getTime() !== new Date(current.validFrom).getTime()) return errorResponse('CONFLICT', 'A published promotion start time cannot be changed. Create a new promotion instead.', 409);
      if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code) || !name || !Number.isFinite(discountPercent) || discountPercent <= 0 || discountPercent > 100 || Number.isNaN(validFrom.getTime()) || Number.isNaN(validTo.getTime()) || validTo <= validFrom) return errorResponse('BAD_REQUEST', 'Enter a valid promotion code, percentage and date range', 400);

      const minimumNights = has('minimumNights') ? Math.max(1, Math.floor(Number(body.minimumNights) || 1)) : current.minimumNights;
      const maximumNights = has('maximumNights') && body.maximumNights !== '' && body.maximumNights !== null ? Math.max(1, Math.floor(Number(body.maximumNights))) : (has('maximumNights') ? null : current.maximumNights);
      const maxUsesTotal = has('maxUsesTotal') && body.maxUsesTotal !== '' && body.maxUsesTotal !== null ? Math.max(1, Math.floor(Number(body.maxUsesTotal))) : (has('maxUsesTotal') ? null : current.maxUsesTotal);
      const roomTypeIds = has('roomTypeIds') && Array.isArray(body.roomTypeIds) ? body.roomTypeIds.filter((roomTypeId: unknown): roomTypeId is string => typeof roomTypeId === 'string') : current.roomTypeIds;
      const roomCount = await prisma.roomType.count({ where: { propertyId: access.property.id, id: { in: roomTypeIds }, isActive: true, deletedAt: null } });
      if (roomTypeIds.length !== roomCount) return errorResponse('BAD_REQUEST', 'One or more room types are invalid for this property', 400);
      if (maximumNights !== null && maximumNights < minimumNights) return errorResponse('BAD_REQUEST', 'Maximum nights cannot be less than minimum nights', 400);
      if (maxUsesTotal !== null && maxUsesTotal < current.usedCount) return errorResponse('CONFLICT', 'Maximum uses cannot be lower than existing redemptions', 409);
      if (!isDraft && validTo <= new Date()) return errorResponse('BAD_REQUEST', 'An active promotion must end in the future', 400);

      data.code = code;
      data.name = name;
      data.description = has('description') ? (typeof body.description === 'string' ? body.description.trim().slice(0, 500) : null) : current.description;
      data.discountBps = Math.round(discountPercent * 100);
      data.validFrom = validFrom;
      data.validTo = validTo;
      data.minimumNights = minimumNights;
      data.maximumNights = maximumNights;
      data.maxUsesTotal = maxUsesTotal;
      data.roomTypeIds = roomTypeIds;
      const updated = await (prisma as any).hotelBookingPromotion.update({ where: { id }, data });
      await (prisma as any).auditLog.create({ data: { organizationId: access.ctx.organizationId, propertyId: access.property.id, userId: access.session.user.id, userEmail: access.session.user.email ?? null, userRole: access.ctx.role, action: 'HOTEL_PROMOTION_UPDATED', resource: 'HotelBookingPromotion', resourceId: id, previousValue: { code: current.code, name: current.name, discountBps: current.discountBps, validFrom: current.validFrom, validTo: current.validTo, minimumNights: current.minimumNights, maximumNights: current.maximumNights, maxUsesTotal: current.maxUsesTotal, roomTypeIds: current.roomTypeIds }, newValue: { code, name, discountBps: data.discountBps, validFrom, validTo, minimumNights, maximumNights, maxUsesTotal, roomTypeIds }, requestId: `hotel-promotion-update:${id}:${crypto.randomUUID()}` } });
      return successResponse(updated);
    }

    const status = String(body.status ?? '');
    if (!['DRAFT', 'ACTIVE', 'PAUSED', 'RETIRED'].includes(status)) return errorResponse('BAD_REQUEST', 'Invalid promotion status', 400);
    if (status === 'ACTIVE') {
      const [config, site, entitlement] = await Promise.all([
        prisma.bookingEngineConfig.findUnique({ where: { propertyId: access.property.id }, select: { enabled: true } }),
        prisma.bookingSite.findUnique({ where: { propertyId: access.property.id }, select: { status: true } }),
        prisma.entitlement.findFirst({ where: { organizationId: access.ctx.organizationId, OR: [{ propertyId: access.property.id }, { propertyId: null }], productCode: 'ADDON_BOOKING_ENGINE', status: 'ACTIVE' }, select: { id: true } }),
      ]);
      if (!config?.enabled || site?.status !== 'PUBLISHED' || !entitlement) return errorResponse('CONFLICT', 'Publish the active Booking Engine website before publishing a promotion', 409);
    }
    const updated = await (prisma as any).hotelBookingPromotion.update({ where: { id }, data: { status, updatedByUserId: access.session.user.id } });
    await (prisma as any).auditLog.create({ data: { organizationId: access.ctx.organizationId, propertyId: access.property.id, userId: access.session.user.id, userEmail: access.session.user.email ?? null, userRole: access.ctx.role, action: 'HOTEL_PROMOTION_STATUS_CHANGED', resource: 'HotelBookingPromotion', resourceId: id, previousValue: { status: current.status }, newValue: { status }, requestId: `hotel-promotion-status:${id}:${crypto.randomUUID()}` } });
    return successResponse(updated);
  } catch (error) { console.error('[BOOKING_PROMOTIONS_PATCH]', error); return errorResponse('INTERNAL_ERROR', 'Unable to update booking promotion', 500); }
}
