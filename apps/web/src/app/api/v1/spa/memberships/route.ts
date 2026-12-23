import { NextRequest, NextResponse } from 'next/server';
import { PaymentMethod } from '@hotel-pms/db';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { hasSpaCapability } from '@/lib/spa/spa-access';
import {
  createSpaMembershipPlan,
  createSpaPackageTemplate,
  getSpaMembershipsOverview,
  sellSpaMembership,
  sellSpaPackage,
} from '@/lib/spa/membership-service';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('CREATE_PLAN'),
    propertyId: z.string().uuid().optional(),
    spaLocationId: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(120),
    code: z.string().trim().min(2).max(40),
    description: z.string().trim().max(400).nullable().optional(),
    billingCycle: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).default('MONTHLY'),
    price: z.coerce.number().min(0),
    includedCreditsPerCycle: z.coerce.number().int().min(1).default(1),
    discountPercent: z.coerce.number().min(0).max(100).default(10),
    eligibleServiceTypes: z.array(z.string()).optional(),
  }),
  z.object({
    action: z.literal('CREATE_PACKAGE'),
    propertyId: z.string().uuid().optional(),
    spaLocationId: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(120),
    code: z.string().trim().min(2).max(40),
    description: z.string().trim().max(400).nullable().optional(),
    packageType: z.enum(['SESSION_BUNDLE', 'COUPLES', 'FAMILY', 'CORPORATE']).default('SESSION_BUNDLE'),
    totalCredits: z.coerce.number().int().min(1).default(5),
    validityDays: z.coerce.number().int().min(1).default(180),
    price: z.coerce.number().min(0),
    eligibleServiceId: z.string().uuid().nullable().optional(),
    eligibleItems: z
      .array(
        z.object({
          serviceId: z.string().uuid().nullable().optional(),
          variantId: z.string().uuid().nullable().optional(),
          department: z.string().trim().max(40).nullable().optional(),
          serviceType: z.string().trim().max(40).nullable().optional(),
        }),
      )
      .optional(),
    isShareable: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('SELL_MEMBERSHIP'),
    id: z.string().uuid().optional(),
    propertyId: z.string().uuid().optional(),
    spaLocationId: z.string().uuid().optional(),
    membershipPlanId: z.string().uuid(),
    guestId: z.string().uuid().nullable().optional(),
    customerName: z.string().trim().min(1).max(160),
    customerPhone: z.string().trim().max(40).nullable().optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.CASH),
    folioId: z.string().uuid().nullable().optional(),
    reservationId: z.string().uuid().nullable().optional(),
    operationId: z.string().trim().max(140).optional(),
  }),
  z.object({
    action: z.literal('SELL_PACKAGE'),
    id: z.string().uuid().optional(),
    propertyId: z.string().uuid().optional(),
    spaLocationId: z.string().uuid().optional(),
    spaPackageId: z.string().uuid(),
    guestId: z.string().uuid().nullable().optional(),
    customerName: z.string().trim().min(1).max(160),
    customerPhone: z.string().trim().max(40).nullable().optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.CASH),
    folioId: z.string().uuid().nullable().optional(),
    reservationId: z.string().uuid().nullable().optional(),
    operationId: z.string().trim().max(140).optional(),
  }),
]);

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const spaLocationId = request.nextUrl.searchParams.get('spaLocationId');
  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;
  if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const canUsePackages = await hasSpaCapability(ctx.organizationId, 'MODULE_SPA_PACKAGES', ctx.propertyId);
    if (!canUsePackages) {
      return NextResponse.json({
        plans: [],
        packages: [],
        memberships: [],
        packagePurchases: [],
        upgradeRequired: 'MODULE_SPA_PACKAGES',
      });
    }
    const overview = await getSpaMembershipsOverview({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId,
    });
    return NextResponse.json(overview);
  } catch (err) {
    return handleSpaApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid membership/package payload' }, { status: 400 });
    }
    const d = parsed.data;
    const isSale = d.action === 'SELL_MEMBERSHIP' || d.action === 'SELL_PACKAGE';
    const authResult = await authorizeSpaApi({
      propertyId: d.propertyId,
      capability: 'MODULE_SPA_PACKAGES',
      permission: isSale ? { resource: 'spa.pos', action: 'operate' } : { resource: 'spa.services', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    if (d.action === 'CREATE_PLAN') {
      const plan = await createSpaMembershipPlan({
        ...d,
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
      });
      return NextResponse.json({ plan }, { status: 201 });
    }

    if (d.action === 'CREATE_PACKAGE') {
      const spaPackage = await createSpaPackageTemplate({
        ...d,
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
      });
      return NextResponse.json({ spaPackage }, { status: 201 });
    }

    const opId = d.operationId || `spa-${d.action.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (d.action === 'SELL_MEMBERSHIP') {
      const result = await sellSpaMembership({
        ...d,
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        actorId: ctx.userId,
        operationId: opId,
      });
      return NextResponse.json(result, { status: 201 });
    }

    const result = await sellSpaPackage({
      ...d,
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      actorId: ctx.userId,
      operationId: opId,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleSpaApiError(err);
  }
}
