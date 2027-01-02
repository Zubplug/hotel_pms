import prisma, { ADDON_ELIGIBLE_SUBSCRIPTION_STATUSES } from "@hotel-pms/db";

function billingDescription(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const meta = (payload as { meta?: unknown }).meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>).billingDescription;
  return typeof value === "string" ? value : null;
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

export async function loadSubscriptionData(organizationId: string) {
  const [
    subscription,
    activeBaseSubscription,
    trialHistory,
    entitlements,
    plans,
    addOns,
    properties,
    invoices,
    projects,
    organizationDiscounts,
  ] = await Promise.all([
    prisma.subscription.findFirst({
      where: {
        organizationId,
        status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
        planId: { not: null },
      },
      orderBy: { createdAt: "desc" },
      include: {
        plan: {
          include: {
            items: {
              include: {
                product: {
                  include: {
                    modules: { where: { active: true }, orderBy: { name: "asc" } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.subscription.findFirst({
      where: {
        organizationId,
        status: { in: [...ADDON_ELIGIBLE_SUBSCRIPTION_STATUSES] },
        planId: { not: null },
      },
      select: { id: true },
    }),
    prisma.trialHistory.findUnique({
      where: { organizationId },
      select: { status: true, startedAt: true, endedAt: true },
    }),
    prisma.entitlement.findMany({
      where: {
        organizationId,
        status: "ACTIVE",
        startsAt: { lte: new Date() },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: { product: true, property: { select: { name: true } } },
      orderBy: [{ propertyId: "asc" }, { productCode: "asc" }],
    }),
    prisma.billingPlan.findMany({
      where: { active: true },
      orderBy: { displayOrder: "asc" },
      include: {
        items: {
          include: {
            product: {
              include: {
                prices: { orderBy: { amount: "asc" } },
                modules: { where: { active: true }, orderBy: { name: "asc" } },
              },
            },
          },
        },
      },
    }),
    prisma.billingProduct.findMany({
      where: {
        active: true,
        type: "ADDON",
        code: { notIn: ["ADDON_FOOD_DELIVERY", "ADDON_FOOD_ANALYTICS", "ADDON_FOOD_MEAL_PASS"] },
      },
      orderBy: { name: "asc" },
      include: {
        prices: { orderBy: { amount: "asc" } },
        modules: { where: { active: true }, orderBy: { name: "asc" } },
      },
    }),
    prisma.property.findMany({
      where: { organizationId },
      select: { id: true, name: true, isActive: true, businessDate: true, auditStatus: true },
      orderBy: { name: "asc" },
    }),
    prisma.billingInvoice.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        status: true,
        currency: true,
        total: true,
        amountPaid: true,
        amountDue: true,
        periodStart: true,
        periodEnd: true,
        hostedInvoiceUrl: true,
        invoicePdf: true,
        payload: true,
        createdAt: true,
      },
    }),
    prisma.implementationProject.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, name: true, status: true, targetGoLiveAt: true, createdAt: true },
    }),
    prisma.organizationBillingDiscount.findMany({
      where: {
        organizationId,
        active: true,
        startsAt: { lte: new Date() },
        OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
      },
      select: { planId: true, productId: true, percentage: true, reason: true },
    }),
  ]);

  const plan = subscription?.plan;
  const activeAddonPropertyIds = entitlements.reduce<Record<string, string[]>>((result, entitlement) => {
    if (entitlement.propertyId) {
      result[entitlement.productCode] = [...(result[entitlement.productCode] ?? []), entitlement.propertyId];
    }
    return result;
  }, {});

  const activeProperties = properties.filter((property) => property.isActive).length;
  const readyProperties = properties.filter(
    (property) => property.isActive && property.businessDate && property.auditStatus
  ).length;
  const openProjects = projects.filter(
    (project) => !["COMPLETED", "CANCELLED"].includes(project.status)
  ).length;

  const metrics = {
    activeProperties,
    totalProperties: properties.length,
    readyProperties,
    activeEntitlements: entitlements.length,
    openProjects,
    invoiceDue: invoices.reduce((sum, invoice) => sum + invoice.amountDue, 0),
    failedInvoices: invoices.filter((invoice) =>
      ["FAILED", "UNCOLLECTIBLE", "PAST_DUE"].includes(invoice.status.toUpperCase())
    ).length,
  };

  const currentPlans = plans
    .filter((catalogPlan) => {
      const metadata = catalogPlan.metadata;
      const launchCatalog = Boolean(
        metadata &&
          typeof metadata === "object" &&
          !Array.isArray(metadata) &&
          (metadata as Record<string, unknown>).launchCatalog === true
      );
      return launchCatalog || catalogPlan.id === subscription?.planId;
    })
    .map((catalogPlan) => ({
      ...catalogPlan,
      items: catalogPlan.items.map((item) => ({
        ...item,
        product: { ...item.product, prices: currentCatalogPrices(item.product) },
      })),
    }));

  const currentAddOns = addOns
    .filter((product) => {
      const metadata = product.metadata;
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
      const values = metadata as Record<string, unknown>;
      return (
        values.sellable === true &&
        values.commercialStatus !== "VERIFICATION_REQUIRED" &&
        values.commercialStatus !== "NOT_PUBLISHED"
      );
    })
    .map((product) => ({
      ...product,
      prices: currentCatalogPrices(product),
    }));

  return {
    subscription: subscription
      ? {
          status: subscription.status,
          planName: plan?.name ?? "Custom plan",
          planCode: plan?.code ?? null,
          periodStart: subscription.currentPeriodStart.toISOString(),
          periodEnd: subscription.currentPeriodEnd.toISOString(),
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
          items:
            plan?.items.map((item) => ({
              name: item.product.name,
              code: item.product.code,
              includedQty: item.includedQty,
              required: item.required,
            })) ?? [],
        }
      : null,
    trialExpired: trialHistory?.status === "EXPIRED",
    entitlements: entitlements.map((entitlement) => ({
      id: entitlement.id,
      name: entitlement.product.name,
      code: entitlement.productCode,
      propertyId: entitlement.propertyId,
      propertyName: entitlement.property?.name ?? "All organisation properties",
      expiresAt: entitlement.expiresAt?.toISOString() ?? null,
    })),
    properties: properties.map((property) => ({
      id: property.id,
      name: property.name,
      isActive: property.isActive,
      ready: Boolean(property.isActive && property.businessDate && property.auditStatus),
    })),
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      status: invoice.status,
      currency: invoice.currency,
      total: invoice.total,
      amountPaid: invoice.amountPaid,
      amountDue: invoice.amountDue,
      periodStart: invoice.periodStart?.toISOString() ?? null,
      periodEnd: invoice.periodEnd?.toISOString() ?? null,
      hostedInvoiceUrl: invoice.hostedInvoiceUrl,
      invoicePdf: invoice.invoicePdf,
      billingDescription: billingDescription(invoice.payload),
      createdAt: invoice.createdAt.toISOString(),
    })),
    metrics,
    plans: currentPlans,
    addOns: currentAddOns,
    discounts: organizationDiscounts.map((discount) => ({
      planId: discount.planId,
      productId: discount.productId,
      percentage: Number(discount.percentage),
      reason: discount.reason,
    })),
    activeAddonCodes: entitlements.map((entitlement) => entitlement.productCode),
    activeAddonPropertyIds,
    hasActiveBaseSubscription: Boolean(activeBaseSubscription),
    trialEligible: !trialHistory && !subscription,
    checkoutProperties: properties
      .filter((property) => property.isActive)
      .map((property) => ({ id: property.id, name: property.name })),
  };
}
