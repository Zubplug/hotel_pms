import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import prisma, { extractSpaLoyaltyRules } from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const ItemRuleSchema = z.object({
  mode: z.enum(['FIXED', 'MULTIPLIER', 'EXCLUDED']),
  value: z.coerce.number().min(0).max(100000).optional(),
});

const SaveRulesSchema = z.object({
  minEarnSpend: z.coerce.number().min(0).max(10000000).default(5000),
  maxPointsPerOrder: z.coerce.number().int().min(1).max(1000000).nullable().optional(),
  itemRules: z.record(z.string().uuid(), ItemRuleSchema).default({}),
});

/**
 * GET /api/v1/spa/loyalty/rules
 * Returns the property's anti-abuse loyalty rules (minEarnSpend, maxPointsPerOrder, per-item rules)
 * plus active services & retail products so admins can configure custom rewards per item.
 */
export async function GET(req: NextRequest) {
  const authRes = await authorizeSpaApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
  });
  if ('error' in authRes) return authRes.error;

  try {
    const location = await prisma.spaLocation.findFirst({
      where: {
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        isActive: true,
      },
      select: { id: true, deliveryFeeConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!location) {
      return NextResponse.json({ error: 'No active spa location found.' }, { status: 404 });
    }

    const [services, products] = await Promise.all([
      prisma.spaService.findMany({
        where: { spaLocationId: location.id, isActive: true },
        select: { id: true, name: true, price: true, department: true },
        orderBy: [{ department: 'asc' }, { name: 'asc' }],
      }),
      prisma.spaRetailProduct.findMany({
        where: { spaLocationId: location.id, isActive: true },
        select: {
          id: true,
          retailPrice: true,
          posProduct: { select: { name: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    return NextResponse.json({
      rules: extractSpaLoyaltyRules(location.deliveryFeeConfig),
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        price: Number(s.price),
        kind: 'SERVICE' as const,
        group: s.department || 'SPA',
      })),
      products: products.map((p) => ({
        id: p.id,
        name: p.posProduct?.name || 'Retail Product',
        price: Number(p.retailPrice),
        kind: 'RETAIL' as const,
        group: 'RETAIL',
      })),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load loyalty rules');
  }
}

/**
 * PUT /api/v1/spa/loyalty/rules
 * Saves anti-abuse & per-service/per-product loyalty rules inside SpaLocation.deliveryFeeConfig.loyaltyRules
 * (zero DB migration, preserves all other location config keys).
 */
export async function PUT(req: NextRequest) {
  const authRes = await authorizeSpaApi();
  if ('error' in authRes) return authRes.error;

  let body: z.infer<typeof SaveRulesSchema>;
  try {
    body = SaveRulesSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof z.ZodError
            ? error.issues[0]?.message || 'Invalid loyalty rules payload.'
            : 'Invalid loyalty rules payload.',
      },
      { status: 400 },
    );
  }

  try {
    const location = await prisma.spaLocation.findFirst({
      where: {
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        isActive: true,
      },
      select: { id: true, deliveryFeeConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!location) {
      return NextResponse.json({ error: 'No active spa location found.' }, { status: 404 });
    }

    const existing =
      location.deliveryFeeConfig &&
      typeof location.deliveryFeeConfig === 'object' &&
      !Array.isArray(location.deliveryFeeConfig)
        ? (location.deliveryFeeConfig as Record<string, unknown>)
        : {};

    const nextRules = {
      minEarnSpend: body.minEarnSpend,
      maxPointsPerOrder: body.maxPointsPerOrder ?? null,
      itemRules: body.itemRules,
    };

    await prisma.$transaction(async (tx) => {
      await tx.spaLocation.update({
        where: { id: location.id },
        data: {
          deliveryFeeConfig: {
            ...existing,
            loyaltyRules: nextRules,
          } as any,
        },
      });
      await tx.auditLog.create({
        data: {
          requestId: randomUUID(),
          organizationId: authRes.ctx.organizationId,
          userId: authRes.ctx.userId,
          action: 'SPA_LOYALTY_RULES_UPDATED',
          resource: 'SpaLocation',
          resourceId: location.id,
          newValue: {
            minEarnSpend: nextRules.minEarnSpend,
            maxPointsPerOrder: nextRules.maxPointsPerOrder,
            itemRulesCount: Object.keys(nextRules.itemRules).length,
          },
        },
      });
    });

    return NextResponse.json({ rules: nextRules, message: 'Loyalty reward rules saved.' });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to save loyalty rules');
  }
}
