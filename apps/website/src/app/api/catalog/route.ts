import { NextResponse } from "next/server";
import prisma from "@hotel-pms/db";

export async function GET(request: Request) {
  const plans = await prisma.billingPlan.findMany({
    where: { active: true },
    orderBy: { displayOrder: "asc" },
    include: {
      items: {
        include: {
          product: {
            include: {
              prices: { orderBy: [{ interval: "asc" }, { amount: "asc" }] },
              modules: { where: { active: true } },
            },
          },
        },
      },
    },
  });
  const launchOnly = new URL(request.url).searchParams.get("catalog") === "launch";
  const normalizedPlans = plans.map((plan) => ({
    ...plan,
    items: plan.items.map((item) => {
      const current = item.product.prices.filter((price) => price.catalogVersion === item.product.catalogVersion);
      const latestVersion = Math.max(...item.product.prices.map((price) => price.catalogVersion), 0);
      return {
        ...item,
        product: { ...item.product, prices: current.length ? current : item.product.prices.filter((price) => price.catalogVersion === latestVersion) },
      };
    }),
  }));
  const visiblePlans = plans.filter((plan) => {
    if (!launchOnly) return true;
    return Boolean(plan.metadata && typeof plan.metadata === "object" && !Array.isArray(plan.metadata) && (plan.metadata as Record<string, unknown>).launchCatalog === true);
  });
  return NextResponse.json({ plans: normalizedPlans.filter((plan) => visiblePlans.some((visiblePlan) => visiblePlan.id === plan.id)) });
}
