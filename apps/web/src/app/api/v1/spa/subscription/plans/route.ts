import { NextRequest, NextResponse } from 'next/server';
import prisma, { isSpaPlanCode } from '@hotel-pms/db';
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

function currentCatalogPrices<P extends { catalogVersion: number }>(product: {
  catalogVersion: number;
  prices: P[];
}): P[] {
  const current = product.prices.filter((price) => price.catalogVersion === product.catalogVersion);
  if (current.length) return current;
  const latestVersion = Math.max(...product.prices.map((price) => price.catalogVersion), 0);
  return product.prices.filter((price) => price.catalogVersion === latestVersion);
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  const role = (ctx.role || '').toUpperCase();
  if (!ctx.isLodgeCoreAdmin && !BILLING_ROLES.has(role)) {
    return NextResponse.json({ error: 'Only administrators can manage plans and renewals' }, { status: 403 });
  }

  try {
    const now = new Date();
    const [subscription, plans, discounts] = await Promise.all([
      prisma.subscription.findFirst({
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] },
          planId: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        include: {
          plan: { select: { id: true, code: true, name: true, description: true } },
          items: {
            include: {
              price: {
                include: {
                  product: { select: { code: true } },
                },
              },
            },
          },
        },
      }),
      prisma.billingPlan.findMany({
        where: { active: true },
        orderBy: { displayOrder: 'asc' },
        include: {
          items: {
            include: {
              product: {
                include: {
                  prices: { orderBy: { amount: 'asc' } },
                },
              },
            },
          },
        },
      }),
      prisma.organizationBillingDiscount.findMany({
        where: {
          organizationId: ctx.organizationId,
          active: true,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        select: { planId: true, productId: true, percentage: true, reason: true },
      }),
    ]);

    const currentPlanCode = subscription?.plan?.code ?? null;
    const currentIsSpa = currentPlanCode ? isSpaPlanCode(currentPlanCode) : true;
    const currentRank = currentPlanCode ? planRank(currentPlanCode) : 0;

    const currentMonthlyItem = subscription?.items.find(
      (i) => i.price.product.code.toUpperCase().startsWith('PLAN_') && i.price.interval === 'month',
    );
    const currentYearlyItem = subscription?.items.find(
      (i) => i.price.product.code.toUpperCase().startsWith('PLAN_') && i.price.interval === 'year',
    );
    const currentInterval: 'month' | 'year' = currentYearlyItem ? 'year' : currentMonthlyItem ? 'month' : 'year';

    const spaPlans = plans
      .filter((plan) => {
        if (!isSpaPlanCode(plan.code)) return false;
        const meta = plan.metadata && typeof plan.metadata === 'object' && !Array.isArray(plan.metadata)
          ? (plan.metadata as Record<string, unknown>)
          : null;
        return meta?.launchCatalog === true || plan.id === subscription?.planId;
      })
      .map((plan) => {
        const requiredItems = plan.items.filter(
          (item) => item.required && item.product.code.toUpperCase().startsWith('PLAN_'),
        );
        const monthlyPriceIds: string[] = [];
        const yearlyPriceIds: string[] = [];
        let monthlyAmount = 0;
        let yearlyAmount = 0;
        let currency = 'NGN';
        let hasMonthly = requiredItems.length > 0;
        let hasYearly = requiredItems.length > 0;

        for (const item of requiredItems) {
          const validPrices = currentCatalogPrices(item.product);
          const monthPrice = validPrices.find((p) => String(p.interval).toLowerCase() === 'month');
          const yearPrice = validPrices.find((p) => String(p.interval).toLowerCase() === 'year');
          if (monthPrice) {
            monthlyAmount += monthPrice.amount;
            monthlyPriceIds.push(monthPrice.id);
            currency = (monthPrice.currency || 'NGN').toUpperCase();
          } else {
            hasMonthly = false;
          }
          if (yearPrice) {
            yearlyAmount += yearPrice.amount;
            yearlyPriceIds.push(yearPrice.id);
            currency = (yearPrice.currency || 'NGN').toUpperCase();
          } else {
            hasYearly = false;
          }
        }

        const planDiscount = Math.max(
          0,
          ...discounts.filter((d) => d.planId === plan.id).map((d) => Number(d.percentage)),
        );
        const rank = planRank(plan.code);
        const isCurrent = plan.id === subscription?.planId;
        const isUpgrade = Boolean(currentIsSpa && currentRank > 0 && rank > currentRank);
        const isDowngrade = Boolean(
          subscription?.status !== 'TRIALING' && currentIsSpa && currentRank > 0 && rank < currentRank,
        );

        const meta = plan.metadata && typeof plan.metadata === 'object' && !Array.isArray(plan.metadata)
          ? (plan.metadata as Record<string, unknown>)
          : null;
        const features = Array.isArray(meta?.features)
          ? (meta.features as unknown[]).filter((f): f is string => typeof f === 'string').slice(0, 5)
          : [];

        return {
          id: plan.id,
          code: plan.code,
          name: plan.name,
          description: plan.description,
          currency,
          monthlyAmount: hasMonthly ? monthlyAmount : null,
          monthlyPriceIds: hasMonthly ? monthlyPriceIds : [],
          yearlyAmount: hasYearly ? yearlyAmount : null,
          yearlyPriceIds: hasYearly ? yearlyPriceIds : [],
          discountPercentage: planDiscount,
          rank,
          isCurrent,
          isUpgrade,
          isDowngrade,
          features,
        };
      });

    const daysRemaining = subscription
      ? Math.max(0, Math.ceil((subscription.currentPeriodEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
      : 0;

    // Compute approximate mid-cycle upgrade credit if applicable
    let currentPlanAmountMonth = 0;
    let currentPlanAmountYear = 0;
    if (subscription && subscription.status !== 'TRIALING') {
      currentPlanAmountMonth = subscription.items
        .filter((item) => item.price.interval === 'month' && item.price.product.code.toUpperCase().startsWith('PLAN_'))
        .reduce((sum, item) => sum + item.price.amount, 0);
      currentPlanAmountYear = subscription.items
        .filter((item) => item.price.interval === 'year' && item.price.product.code.toUpperCase().startsWith('PLAN_'))
        .reduce((sum, item) => sum + item.price.amount, 0);
    }

    const periodLength = subscription
      ? Math.max(0, subscription.currentPeriodEnd.getTime() - subscription.currentPeriodStart.getTime())
      : 0;
    const remainingMs = subscription ? Math.max(0, subscription.currentPeriodEnd.getTime() - now.getTime()) : 0;
    const remainingRatio = periodLength > 0 ? Math.min(1, remainingMs / periodLength) : 0;

    const websiteOrigin = (process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://lodgecore.zubplug.com.ng').replace(/\/$/, '');

    return NextResponse.json({
      checkoutConfigured: Boolean(process.env.FLW_SECRET_KEY),
      billingPortalUrl: `${websiteOrigin}/portal/billing`,
      current: subscription
        ? {
            id: subscription.id,
            planId: subscription.planId,
            planCode: subscription.plan?.code ?? null,
            planName: subscription.plan?.name ?? 'Custom plan',
            status: subscription.status,
            periodStart: subscription.currentPeriodStart.toISOString(),
            periodEnd: subscription.currentPeriodEnd.toISOString(),
            daysRemaining,
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
            interval: currentInterval,
            upgradeCreditMonth: Math.round(currentPlanAmountMonth * remainingRatio),
            upgradeCreditYear: Math.round(currentPlanAmountYear * remainingRatio),
          }
        : null,
      plans: spaPlans,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load subscription plans');
  }
}
