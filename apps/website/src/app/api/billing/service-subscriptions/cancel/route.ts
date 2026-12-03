import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import prisma, { cancelFlutterwavePaymentPlan, cancelFlutterwaveSubscription } from "@hotel-pms/db";

export async function POST(request: NextRequest) {
  const session = await auth();
  const user = session?.user as { organizationId?: string } | undefined;
  if (!user?.organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const subscriptionId = typeof body.subscriptionId === "string" ? body.subscriptionId : "";
  if (!subscriptionId) return NextResponse.json({ error: "Service subscription is required" }, { status: 400 });
  const service = await prisma.commercialServiceSubscription.findFirst({ where: { id: subscriptionId, organizationId: user.organizationId, status: { in: ["ACTIVE", "PAST_DUE", "PENDING"] } } });
  if (!service) return NextResponse.json({ error: "Active recurring service was not found" }, { status: 404 });
  try {
    if (service.providerSubscriptionId) await cancelFlutterwaveSubscription(Number(service.providerSubscriptionId));
    else await cancelFlutterwavePaymentPlan(Number(service.providerPaymentPlanId));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to cancel provider billing" }, { status: 502 });
  }
  const updated = await prisma.commercialServiceSubscription.update({ where: { id: service.id }, data: { cancelAtPeriodEnd: true, canceledAt: null } });
  return NextResponse.json({ id: updated.id, status: updated.status });
}
