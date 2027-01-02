import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import prisma, {
  billingMetadata,
  billingTotal,
  createFlutterwaveCheckout,
  isSpaPlanCode,
  validateCheckoutSelection,
} from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

export const dynamic = 'force-dynamic';

const BILLING_ROLES = new Set([
  'SUPER_ADMIN',
  'CEO',
  'OWNER',
  'ORG_ADMIN',
  'ADMIN',
  'DIRECTOR',
  'GENERAL_MANAGER',
  'PROPERTY_ADMIN',
  'SPA_ADMIN',
]);

function planRank(code: string): number {
  const normalized = code.toUpperCase();
  if (normalized.includes('ENTERPRISE_PLUS')) return 5;
  if (normalized.includes('ENTERPRISE')) return 4;
  if (normalized.includes('BUSINESS')) return 3;
  if (normalized.includes('PROFESSIONAL')) return 2;
  if (normalized.includes('STARTER') || normalized.includes('ESSENTIAL')) return 1;
  return 0;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const propertyId = typeof body.propertyId === 'string' ? body.propertyId : null;
  const planId = typeof body.planId === 'string' ? body.planId : null;
  const requestedPriceIds = Array.isArray(body.priceIds)
    ? body.priceIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  const role = (ctx.role || '').toUpperCase();
  if (!ctx.isLodgeCoreAdmin && !BILLING_ROLES.has(role)) {
    return NextResponse.json({ error: 'Only administrators can renew or change plans' }, { status: 403 });
  }

  if (!process.env.FLW_SECRET_KEY) {
    return NextResponse.json({ error: 'Flutterwave billing is not configured yet' }, { status: 503 });
  }

  if (!planId || requestedPriceIds.length === 0) {
    return NextResponse.json({ error: 'Please select a plan and billing interval' }, { status: 400 });
  }

  try {
    const organization = await prisma.organization.findUnique({
      where: { id: ctx.organizationId },
      select: { id: true, name: true },
    });
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const userRecord = ctx.userId
      ? await prisma.user.findUnique({ where: { id: ctx.userId }, select: { email: true } })
      : null;
    const customerEmail = userRecord?.email;
    if (!customerEmail) {
      return NextResponse.json({ error: 'A billing email is required on your account' }, { status: 400 });
    }

    const { prices, plan, propertyIds } = await validateCheckoutSelection(prisma, {
      organizationId: ctx.organizationId,
      priceIds: requestedPriceIds,
      planId,
      propertyIds: ctx.propertyId ? [ctx.propertyId] : [],
    });

    if (!plan || !isSpaPlanCode(plan.code)) {
      return NextResponse.json({ error: 'Selected plan is not a valid Spa plan' }, { status: 400 });
    }

    const quantities = prices.map(() => 1);
    const current = await prisma.subscription.findFirst({
      where: {
        organizationId: ctx.organizationId,
        status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] },
        planId: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        plan: { select: { code: true } },
        items: { include: { price: { include: { product: { select: { code: true } } } } } },
      },
    });

    const sameFamily = current?.plan ? isSpaPlanCode(current.plan.code) === isSpaPlanCode(plan.code) : false;
    if (current?.status !== 'TRIALING' && current?.plan && sameFamily && planRank(current.plan.code) > planRank(plan.code)) {
      return NextResponse.json(
        { error: 'Downgrades are scheduled at period end. Please contact billing support to move to a lower plan.' },
        { status: 409 },
      );
    }

    const targetAmount = prices.reduce((sum, price) => sum + price.amount, 0);
    const now = new Date();
    const canProrate = Boolean(
      current?.status !== 'TRIALING' &&
        current?.plan &&
        sameFamily &&
        planRank(plan.code) > planRank(current.plan.code) &&
        current.currentPeriodEnd > now &&
        current.currentPeriodStart < now,
    );

    const currentAmount = canProrate
      ? current!.items
          .filter((item) => item.price.interval === prices[0]?.interval && item.price.product.code.toUpperCase().startsWith('PLAN_'))
          .reduce((sum, item) => sum + item.price.amount, 0)
      : 0;
    const periodLength = current ? current.currentPeriodEnd.getTime() - current.currentPeriodStart.getTime() : 0;
    const remaining = current ? Math.max(0, current.currentPeriodEnd.getTime() - now.getTime()) : 0;
    const upgradeCredit =
      canProrate && currentAmount > 0 && periodLength > 0
        ? Math.min(currentAmount, Math.round((currentAmount * remaining) / periodLength))
        : 0;
    const chargeAmount = canProrate ? Math.max(100, targetAmount - upgradeCredit) : targetAmount;

    const discountRows = await prisma.organizationBillingDiscount.findMany({
      where: {
        organizationId: ctx.organizationId,
        active: true,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        AND: [{ OR: [{ planId: plan.id }, { productId: { in: prices.map((price) => price.productId) } }] }],
      },
      select: { planId: true, productId: true, percentage: true },
    });
    const planDiscount = Math.max(
      0,
      ...discountRows.filter((d) => d.planId === plan.id).map((d) => Number(d.percentage)),
    );
    const discountPercentages = prices.map((price) => {
      const productDiscount = Math.max(
        0,
        ...discountRows.filter((d) => d.productId === price.productId).map((d) => Number(d.percentage)),
      );
      return productDiscount || planDiscount;
    });

    const checkoutTotal = prices.reduce((total, price, index) => {
      const gross = price.amount * quantities[index];
      return total + Math.max(0, gross - Math.round((gross * discountPercentages[index]) / 100));
    }, 0);

    const payableTotal = canProrate
      ? Math.max(0, chargeAmount - Math.round((chargeAmount * planDiscount) / 100))
      : checkoutTotal;

    const discountAmount = billingTotal(prices, propertyIds, quantities) - payableTotal;
    const txRef = `lodgecore-${ctx.organizationId}-${randomUUID()}`;
    const metadata = billingMetadata({
      organizationId: ctx.organizationId,
      planId: plan.id,
      propertyIds,
      productCodes: prices.map((price) => price.product.code),
      priceIds: prices.map((price) => price.id),
      quantities,
      upgradeCredit: canProrate ? upgradeCredit : undefined,
      upgradePeriodEnd: canProrate && current ? current.currentPeriodEnd.toISOString() : undefined,
      discountAmount,
      discountPercentages,
    });

    const origin =
      req.headers.get('origin') ||
      (process.env.NEXT_PUBLIC_APP_URL || 'https://pms.zubplug.com.ng').replace(/\/$/, '');
    const redirectUrl = `${origin.replace(/\/$/, '')}/spa/settings?subscription=success#subscription`;

    const checkout = await createFlutterwaveCheckout({
      amount: Math.round(payableTotal / 100),
      currency: prices[0]?.currency || 'NGN',
      txRef,
      redirectUrl,
      customer: { email: customerEmail, name: organization.name },
      meta: metadata,
    });

    return NextResponse.json({
      url: checkout.link,
      amount: payableTotal,
      currency: (prices[0]?.currency || 'NGN').toUpperCase(),
      upgradeCredit: canProrate ? upgradeCredit : 0,
      discountAmount: Math.max(0, discountAmount),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to start subscription checkout');
  }
}
