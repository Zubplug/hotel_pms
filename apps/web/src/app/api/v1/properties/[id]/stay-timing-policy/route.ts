import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { createAuditLog } from '@/lib/audit';
import { hasPermission } from '@/lib/rbac';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';
import { resolveStayTimingPolicy } from '@/lib/stay-timing-policy';

type Params = { params: Promise<{ id: string }> };

const ruleSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['PER_HOUR', 'FLAT', 'PERCENT_OF_NIGHT']),
  value: z.number().min(0).max(10_000_000),
  gracePeriodMinutes: z.number().int().min(0).max(240),
  roundUpHours: z.boolean(),
  capAtNightlyRate: z.boolean(),
  fullNightCutoffTime: z.string().regex(/^\d{2}:\d{2}$/),
});

const policySchema = z.object({
  earlyCheckIn: ruleSchema,
  lateCheckOut: ruleSchema,
  allowComplimentaryWaiver: z.boolean(),
});

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const { id } = await params;
    await assertPropertyAccess(session.user.id, id);

    const property = await prisma.property.findUnique({
      where: { id },
      select: { checkInTime: true, checkOutTime: true, timezone: true, baseCurrency: true, settings: true },
    });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const settingsObj =
      property.settings && typeof property.settings === 'object' && !Array.isArray(property.settings)
        ? (property.settings as Record<string, any>)
        : null;

    return successResponse({
      checkInTime: property.checkInTime || '14:00',
      checkOutTime: property.checkOutTime || '12:00',
      timezone: property.timezone || 'Africa/Lagos',
      baseCurrency: property.baseCurrency || 'NGN',
      policy: resolveStayTimingPolicy(settingsObj),
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Stay Timing Policy GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load stay timing policy', 500);
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const { id } = await params;
    await assertPropertyAccess(session.user.id, id);

    const canUpdate = await hasPermission(session.user.id, 'property', 'update', id);
    if (!canUpdate) return errorResponse('FORBIDDEN', 'Insufficient permissions', 403);

    const property = await prisma.property.findUnique({
      where: { id },
      select: { id: true, organizationId: true, settings: true },
    });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const body = await req.json();
    const parsed = policySchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid policy payload', 400);
    }

    const existingSettings =
      property.settings && typeof property.settings === 'object' && !Array.isArray(property.settings)
        ? (property.settings as Record<string, any>)
        : {};

    const nextSettings = {
      ...existingSettings,
      stayTimingPolicy: parsed.data,
    };

    await prisma.property.update({
      where: { id },
      data: { settings: nextSettings },
    });

    await createAuditLog({
      organizationId: (session.user as { organizationId?: string }).organizationId || property.organizationId,
      propertyId: property.id,
      userId: session.user.id,
      action: 'STAY_TIMING_POLICY_UPDATED',
      resource: 'Property',
      resourceId: property.id,
      newValue: parsed.data,
    }).catch(() => undefined);

    return successResponse({ policy: parsed.data });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Stay Timing Policy PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to save stay timing policy', 500);
  }
}
