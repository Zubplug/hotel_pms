import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { getPropertyBusinessDate, parseUtcDateOnly } from '@/lib/date-utils';

const CATEGORIES = [
  'GENERAL',
  'ARRIVAL',
  'DEPARTURE',
  'HOUSEKEEPING',
  'MAINTENANCE',
  'BILLING',
  'VIP',
  'INCIDENT',
] as const;

const createShiftLogSchema = z.object({
  propertyId: z.string().uuid(),
  category: z.enum(CATEGORIES).default('GENERAL'),
  priority: z.enum(['NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  isPinned: z.boolean().optional().default(false),
  message: z.string().min(2).max(2000),
  roomNumber: z.string().max(40).optional().nullable(),
  reservationId: z.string().uuid().optional().nullable(),
  operationId: z.string().max(120).optional(),
});

function isTableMissing(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = String((err as { message?: string })?.message || '');
  return code === 'P2021' || msg.includes('FrontdeskShiftLog');
}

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

    const filter = url.searchParams.get('filter') || 'ALL';
    const category = url.searchParams.get('category');

    const logs = await prisma.frontdeskShiftLog.findMany({
      where: {
        propertyId,
        ...(category && category !== 'ALL' ? { category } : {}),
        ...(filter === 'PINNED' ? { isPinned: true, resolvedAt: null } : {}),
        ...(filter === 'UNACKNOWLEDGED' ? { acknowledgedAt: null, resolvedAt: null } : {}),
        ...(filter === 'OPEN' ? { resolvedAt: null } : {}),
        ...(filter === 'RESOLVED' ? { resolvedAt: { not: null } } : {}),
      },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      take: 150,
    });

    return successResponse(
      logs.map((l) => ({
        ...l,
        businessDate: l.businessDate.toISOString(),
        acknowledgedAt: l.acknowledgedAt ? l.acknowledgedAt.toISOString() : null,
        resolvedAt: l.resolvedAt ? l.resolvedAt.toISOString() : null,
        createdAt: l.createdAt.toISOString(),
        updatedAt: l.updatedAt.toISOString(),
      })),
    );
  } catch (err) {
    if (isTableMissing(err)) {
      return successResponse([]);
    }
    console.error('[FrontDesk Shift Logs GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load shift logbook', 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const staffId = (session.user as { id: string }).id;
    const ctx = await requireOrganizationContext(staffId);

    const body = await req.json();
    const parsed = createShiftLogSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid shift log entry', 400);
    }
    const data = parsed.data;

    if (!ctx.propertyIds.includes(data.propertyId) && !(session.user as { isSuperAdmin?: boolean }).isSuperAdmin) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }

    const property = await prisma.property.findUnique({
      where: { id: data.propertyId },
      select: { organizationId: true, timezone: true, businessDate: true },
    });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    if (data.operationId) {
      const existing = await prisma.frontdeskShiftLog.findUnique({ where: { operationId: data.operationId } });
      if (existing) return successResponse(existing);
    }

    const staff = await prisma.staff.findUnique({
      where: { id: staffId },
      select: { firstName: true, lastName: true },
    });
    const authorName = staff
      ? `${staff.firstName} ${staff.lastName}`.trim()
      : (session.user as { name?: string }).name || 'Front Desk Staff';

    const tz = property.timezone || 'Africa/Lagos';
    const businessDate =
      (property.businessDate && parseUtcDateOnly(property.businessDate)) ||
      getPropertyBusinessDate(tz);

    const created = await prisma.frontdeskShiftLog.create({
      data: {
        organizationId: property.organizationId,
        propertyId: data.propertyId,
        authorStaffId: staffId,
        authorName,
        category: data.category,
        priority: data.priority,
        isPinned: data.isPinned || data.priority === 'URGENT',
        message: data.message.trim(),
        roomNumber: data.roomNumber?.trim() || null,
        reservationId: data.reservationId || null,
        businessDate,
        operationId: data.operationId || null,
      },
    });

    return successResponse(created);
  } catch (err) {
    if (isTableMissing(err)) {
      return errorResponse('SERVICE_UNAVAILABLE', 'Shift logbook database table has not been migrated yet.', 503);
    }
    console.error('[FrontDesk Shift Logs POST]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to create shift log entry', 500);
  }
}
