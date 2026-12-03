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
  const visiblePlans = plans.filter((plan) => {
    if (!launchOnly) return true;
    return Boolean(plan.metadata && typeof plan.metadata === "object" && !Array.isArray(plan.metadata) && (plan.metadata as Record<string, unknown>).launchCatalog === true);
  });
  return NextResponse.json({ plans: visiblePlans });
}
