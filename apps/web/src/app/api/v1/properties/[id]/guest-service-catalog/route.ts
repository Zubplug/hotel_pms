import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { createAuditLog } from '@/lib/audit';
import { hasPermission } from '@/lib/rbac';
import { assertPropertyAccess, ForbiddenError } from '@/lib/property-access';
import { resolveGuestServiceCatalog } from '@/lib/guest-service-catalog';

type Params = { params: Promise<{ id: string }> };

const itemSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  type: z.enum([
    'WAKE_UP_CALL',
    'AIRPORT_TRANSFER',
    'EXTRA_BED',
    'ROOM_SERVICE',
    'LAUNDRY',
    'SPECIAL_REQUEST',
    'OTHER',
  ]),
  price: z.number().min(0).max(10_000_000),
  unit: z.enum(['PER_REQUEST', 'PER_NIGHT', 'PER_GUEST']),
  taxable: z.boolean(),
  allowPriceOverride: z.boolean(),
  active: z.boolean(),
  description: z.string().max(240).optional(),
});

const catalogSchema = z.object({
  items: z.array(itemSchema).max(200),
});

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const { id } = await params;
    await assertPropertyAccess(session.user.id, id);

    const property = await prisma.property.findUnique({
      where: { id },
      select: { baseCurrency: true, settings: true },
    });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const settingsObj =
      property.settings && typeof property.settings === 'object' && !Array.isArray(property.settings)
        ? (property.settings as Record<string, any>)
        : null;

    return successResponse({
      baseCurrency: property.baseCurrency || 'NGN',
      items: resolveGuestServiceCatalog(settingsObj),
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Guest Service Catalog GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load guest service catalog', 500);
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
    const parsed = catalogSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid catalog payload', 400);
    }

    const existingSettings =
      property.settings && typeof property.settings === 'object' && !Array.isArray(property.settings)
        ? (property.settings as Record<string, any>)
        : {};

    const nextSettings = {
      ...existingSettings,
      guestServiceCatalog: parsed.data.items,
    };

    await prisma.property.update({
      where: { id },
      data: { settings: nextSettings },
    });

    await createAuditLog({
      organizationId: (session.user as { organizationId?: string }).organizationId || property.organizationId,
      propertyId: property.id,
      userId: session.user.id,
      action: 'GUEST_SERVICE_CATALOG_UPDATED',
      resource: 'Property',
      resourceId: property.id,
      newValue: { itemCount: parsed.data.items.length },
    }).catch(() => undefined);

    return successResponse({ items: parsed.data.items });
  } catch (err) {
    if (err instanceof ForbiddenError) return errorResponse('FORBIDDEN', err.message, 403);
    console.error('[Guest Service Catalog PATCH]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to save guest service catalog', 500);
  }
}
