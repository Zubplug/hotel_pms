import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { resolveUser } from '@/lib/resolve-user';
import { requireOrganizationContext } from '@/lib/organization-access';
import { getPropertyBusinessDate } from '@/lib/date-utils';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLES = [
  'NIGHT_AUDITOR',
  'ACCOUNTANT',
  'MANAGER',
  'HOTEL_MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
  'CEO',
  'GENERAL_MANAGER',
  'DIRECTOR',
  'FINANCE_MANAGER',
  'GENERAL_CASHIER',
  'FRONT_DESK_SUPERVISOR',
];

function toDateString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function parseBusinessDateParam(raw: string | null): Date | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const parsed = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Lightweight Night Audit execution progress endpoint used by the execution
 * loading overlay so UI polling does not re-run the heavyweight /status suite.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await resolveUser(req);
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    if (!ALLOWED_ROLES.includes(user.role)) {
      return errorResponse('FORBIDDEN', 'Insufficient permissions to view night audit progress', 403);
    }

    const { searchParams } = req.nextUrl;
    const propertyId = searchParams.get('propertyId');
    if (!propertyId) return errorResponse('BAD_REQUEST', 'Missing propertyId', 400);

    const organizationContext = await requireOrganizationContext(user.id);
    if (!organizationContext.propertyIds.includes(propertyId)) {
      return errorResponse('FORBIDDEN', 'Forbidden', 403);
    }

    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true,
        businessDate: true,
        timezone: true,
        auditStatus: true,
        lastAuditAt: true,
      },
    });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const requestedBusinessDate = parseBusinessDateParam(searchParams.get('businessDate'));
    const currentPropertyBusinessDate =
      property.businessDate ?? getPropertyBusinessDate(property.timezone);
    const lookupBusinessDate = requestedBusinessDate ?? currentPropertyBusinessDate;

    const [targetRun, activeRun] = await Promise.all([
      prisma.nightAudit.findUnique({
        where: { propertyId_businessDate: { propertyId, businessDate: lookupBusinessDate } },
        select: {
          id: true,
          businessDate: true,
          status: true,
          startedAt: true,
          completedAt: true,
          updatedAt: true,
          runReference: true,
          roomChargesPosted: true,
          tasksCreated: true,
          tasksSkipped: true,
          errors: true,
          notes: true,
          closePackage: {
            select: { status: true },
          },
        },
      }),
      prisma.nightAudit.findFirst({
        where: { propertyId, status: { in: ['IN_PROGRESS', 'POSTING'] } },
        orderBy: { startedAt: 'desc' },
        select: {
          id: true,
          businessDate: true,
          status: true,
          startedAt: true,
          updatedAt: true,
          runReference: true,
        },
      }),
    ]);

    const completedWithExceptions = Boolean(
      targetRun &&
        (targetRun.status === 'COMPLETED_WITH_EXCEPTIONS' ||
          targetRun.closePackage?.status === 'COMPLETED_WITH_EXCEPTIONS' ||
          (targetRun.errors ?? 0) > 0),
    );

    let auditState = targetRun?.status ?? activeRun?.status ?? 'PENDING';
    if (auditState === 'COMPLETED' && completedWithExceptions) {
      auditState = 'COMPLETED_WITH_EXCEPTIONS';
    }

    return successResponse({
      propertyId,
      businessDate: toDateString(lookupBusinessDate),
      currentPropertyBusinessDate: toDateString(currentPropertyBusinessDate),
      propertyAuditStatus: property.auditStatus ?? null,
      auditState,
      activeAudit: activeRun
        ? {
            id: activeRun.id,
            status: activeRun.status,
            businessDate: toDateString(activeRun.businessDate),
            startedAt: activeRun.startedAt?.toISOString() ?? null,
            updatedAt: activeRun.updatedAt?.toISOString() ?? null,
            runReference: activeRun.runReference ?? null,
          }
        : null,
      run: targetRun
        ? {
            id: targetRun.id,
            businessDate: toDateString(targetRun.businessDate),
            status: targetRun.status,
            completedWithExceptions,
            startedAt: targetRun.startedAt?.toISOString() ?? null,
            completedAt: targetRun.completedAt?.toISOString() ?? null,
            updatedAt: targetRun.updatedAt?.toISOString() ?? null,
            runReference: targetRun.runReference ?? null,
            roomChargesPosted: targetRun.roomChargesPosted ?? 0,
            tasksCreated: targetRun.tasksCreated ?? 0,
            tasksSkipped: targetRun.tasksSkipped ?? 0,
            errors: targetRun.errors ?? 0,
            notes: targetRun.notes ?? null,
          }
        : null,
    });
  } catch (error) {
    console.error('[Night Audit progress GET]', error);
    return errorResponse('INTERNAL_ERROR', 'Failed to retrieve night audit progress', 500);
  }
}
