import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { createAuditLog } from '@/lib/audit';
import { hasPermission } from '@/lib/rbac';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';
import { resolveGuestRequestSlaPolicy } from '@/lib/guest-request-sla';

type Params = { params: Promise<{ id: string }> };

const slaSchema = z.object({
  slaMinutes: z.object({
    WAKE_UP_CALL: z.number().int().min(1).max(240),
    AIRPORT_TRANSFER: z.number().int().min(1).max(240),
    EXTRA_BED: z.number().int().min(1).max(240),
    LAUNDRY: z.number().int().min(1).max(240),
    ROOM_SERVICE: z.number().int().min(1).max(240),
    SPECIAL_REQUEST: z.number().int().min(1).max(240),
    OTHER: z.number().int().min(1).max(240),
  }),
});

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const { id } = await params;
    await assertPropertyAccess(session.user.id, id);

    const property = await prisma.property.findUnique({
      where: { id },
      select: { settings: true },
    });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const settingsObj =
      property.settings && typeof property.settings === 'object' && !Array.isArray(property.settings)
        ? (property.settings as Record<string, unknown>)
        : null;

    return successResponse({ slaMinutes: resolveGuestRequestSlaPolicy(settingsObj) });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Guest Request SLA GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load guest request SLA settings', 500);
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
    const parsed = slaSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message || 'Invalid SLA settings payload',
        400,
      );
    }

    const currentSettings =
      property.settings && typeof property.settings === 'object' && !Array.isArray(property.settings)
        ? (property.settings as Record<string, unknown>)
        : {};

    const nextSettings = {
      ...currentSettings,
      guestRequestSla: parsed.data.slaMinutes,
    };

    await prisma.property.update({
      where: { id },
      data: { settings: nextSettings as any },
    });

    await createAuditLog({
      organizationId: property.organizationId,
      propertyId: property.id,
      userId: session.user.id,
      action: 'PROPERTY_GUEST_REQUEST_SLA_UPDATED',
      resource: 'Property',
      resourceId: property.id,
      newValue: { guestRequestSla: parsed.data.slaMinutes },
    });

    return successResponse({ slaMinutes: parsed.data.slaMinutes });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Guest Request SLA PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to update guest request SLA settings', 500);
  }
}
