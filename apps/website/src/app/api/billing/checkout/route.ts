import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { auth } from "@/auth";
import prisma from "@hotel-pms/db";
import { billingMetadata, billingPriceIds, billingTotal, createFlutterwaveCheckout, createFlutterwavePaymentPlan, isSpaPlanCode, validateCheckoutSelection } from "@hotel-pms/db";

function sameOrigin(value: unknown, fallback: string) { try { const url = new URL(String(value || fallback)); if (url.origin !== new URL(process.env.NEXT_PUBLIC_SITE_URL || fallback).origin) return fallback; return url.toString(); } catch { return fallback; } }
function planRank(code: string) {
  const normalized = code.toUpperCase();
  if (normalized.includes("ENTERPRISE_PLUS")) return 5;
  if (normalized.includes("ENTERPRISE")) return 4;
  if (normalized.includes("BUSINESS")) return 3;
  if (normalized.includes("PROFESSIONAL")) return 2;
  if (normalized.includes("STARTER") || normalized.includes("ESSENTIAL")) return 1;
  return 0;
}
export async function POST(request: NextRequest) {
  const session = await auth(); const sessionUser = session?.user as ({ organizationId?: string; email?: string; name?: string } | undefined); const organizationId = sessionUser?.organizationId;
  if (!organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.FLW_SECRET_KEY) return NextResponse.json({ error: "Flutterwave billing is not configured" }, { status: 503 });
  const body = await request.json(); const requestedPriceIds = billingPriceIds(body.priceId, body.priceIds);
  const requestedQuantities = Array.isArray(body.quantities) ? body.quantities.map((value: unknown) => Math.max(1, Math.min(25, Math.floor(Number(value) || 1)))) : [];
  const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
  if (!organization) return NextResponse.json({ error: "Organization not found" }, { status: 404 });
  const customDomainRequestId = typeof body.customDomainRequestId === "string" ? body.customDomainRequestId : null;
  const customWebsiteRequestId = typeof body.customWebsiteRequestId === "string" ? body.customWebsiteRequestId : null;
  const serviceRequestId = typeof body.serviceRequestId === "string" ? body.serviceRequestId : null;
  if (customDomainRequestId) {
    const domainRequest = await prisma.customDomainRequest.findFirst({ where: { id: customDomainRequestId, organizationId, status: { in: ["REQUESTED", "PAYMENT_PENDING"] } }, select: { id: true, propertyId: true, amount: true, currency: true, billingPriceId: true } });
    if (!domainRequest) return NextResponse.json({ error: "Custom-domain request is not ready for payment" }, { status: 409 });
    if (!requestedPriceIds.length && domainRequest.billingPriceId) requestedPriceIds.push(domainRequest.billingPriceId);
    body.propertyIds = [domainRequest.propertyId];
  }
  if (customWebsiteRequestId) {
    const websiteRequest = await prisma.customWebsiteRequest.findFirst({ where: { id: customWebsiteRequestId, organizationId, status: { in: ["REQUESTED", "PAYMENT_PENDING"] } }, select: { propertyId: true, billingPriceId: true } });
    if (!websiteRequest) return NextResponse.json({ error: "Custom website request is not ready for payment" }, { status: 409 });
    if (!requestedPriceIds.length && websiteRequest.billingPriceId) requestedPriceIds.push(websiteRequest.billingPriceId);
    body.propertyIds = [websiteRequest.propertyId];
  }
  if (!requestedPriceIds.length) return NextResponse.json({ error: "Missing catalog price" }, { status: 400 });
  let prices;
  let plan;
  let propertyIds;
  try {
    ({ prices, plan, propertyIds } = await validateCheckoutSelection(prisma, { organizationId, priceIds: requestedPriceIds, planId: typeof body.planId === "string" ? body.planId : null, propertyIds: Array.isArray(body.propertyIds) ? body.propertyIds.map(String) : [] }));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid billing selection" }, { status: 400 });
  }
  let approvedServiceAmount: number | null = null;
  let recurringServiceSubscriptionId: string | null = null;
  let recurringPaymentPlanId: number | undefined;
  const approvalProducts = prices.filter((price) => {
    const metadata = price.product.metadata;
    return metadata && typeof metadata === "object" && !Array.isArray(metadata) && (metadata as Record<string, unknown>).requiresApproval === true;
  });
  if (approvalProducts.length) {
    if (!serviceRequestId || approvalProducts.length !== 1 || prices.length !== 1) return NextResponse.json({ error: "This service requires an approved request before payment." }, { status: 409 });
    const serviceRequest = await prisma.commercialServiceRequest.findFirst({ where: { id: serviceRequestId, organizationId, productId: approvalProducts[0].productId, priceId: approvalProducts[0].id, status: "APPROVED" }, select: { id: true, quantity: true, approvedAmount: true, propertyId: true, serviceSubscription: { select: { id: true, providerPaymentPlanId: true } } } });
    if (!serviceRequest) return NextResponse.json({ error: "Service request is not approved for payment" }, { status: 409 });
    requestedQuantities[0] = serviceRequest.quantity;
    approvedServiceAmount = serviceRequest.approvedAmount;
    const serviceMetadata = approvalProducts[0].product.metadata;
    const isRecurringService = approvalProducts[0].interval === "month" && !(serviceMetadata && typeof serviceMetadata === "object" && !Array.isArray(serviceMetadata) && (serviceMetadata as Record<string, unknown>).oneTime === true);
    if (isRecurringService) {
      if (serviceRequest.serviceSubscription) {
        recurringServiceSubscriptionId = serviceRequest.serviceSubscription.id;
        recurringPaymentPlanId = Number(serviceRequest.serviceSubscription.providerPaymentPlanId);
      } else {
        const plan = await createFlutterwavePaymentPlan({ name: `LodgeCore ${approvalProducts[0].product.name}`, amount: Math.round((approvedServiceAmount ?? approvalProducts[0].amount * serviceRequest.quantity) / 100), interval: "monthly", currency: approvalProducts[0].currency.toUpperCase() });
        recurringPaymentPlanId = plan.id;
        const recurring = await prisma.commercialServiceSubscription.create({ data: { organizationId, propertyId: serviceRequest.propertyId, productId: approvalProducts[0].productId, priceId: approvalProducts[0].id, requestId: serviceRequest.id, providerPaymentPlanId: String(plan.id), status: "PENDING", currency: approvalProducts[0].currency, amount: approvedServiceAmount ?? approvalProducts[0].amount * serviceRequest.quantity, interval: approvalProducts[0].interval }, select: { id: true } });
        recurringServiceSubscriptionId = recurring.id;
      }
    }
  } else if (serviceRequestId) {
    return NextResponse.json({ error: "Invalid service request" }, { status: 400 });
  }
  const quantities = prices.map((price, index) => {
    const quantity = requestedQuantities[index] ?? 1;
    return price.product.code === 'ADDON_EXTRA_TERMINAL' ? quantity : 1;
  });
  if (plan) {
    const current = await prisma.subscription.findFirst({ where: { organizationId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] }, planId: { not: null } }, orderBy: { createdAt: "desc" }, include: { plan: { select: { code: true } }, items: { include: { price: { include: { product: { select: { code: true } } } } } } } });
    const sameFamily = current?.plan ? isSpaPlanCode(current.plan.code) === isSpaPlanCode(plan.code) : false;
    if (current?.status !== "TRIALING" && current?.plan && sameFamily && planRank(current.plan.code) > planRank(plan.code)) {
      return NextResponse.json({ error: "Downgrades are not available from the subscription portal. Contact billing support to change to a lower plan." }, { status: 409 });
    }
    const targetAmount = prices.reduce((sum, price) => sum + price.amount, 0);
    const now = new Date();
    const canProrate = Boolean(current?.status !== "TRIALING" && current?.plan && sameFamily && planRank(plan.code) > planRank(current.plan.code) && current.currentPeriodEnd > now && current.currentPeriodStart < now);
    const currentAmount = canProrate ? current!.items.filter((item) => item.price.interval === prices[0]?.interval && item.price.product.code.toUpperCase().startsWith("PLAN_")).reduce((sum, item) => sum + item.price.amount, 0) : 0;
    const periodLength = current ? current.currentPeriodEnd.getTime() - current.currentPeriodStart.getTime() : 0;
    const remaining = current ? Math.max(0, current.currentPeriodEnd.getTime() - now.getTime()) : 0;
    const upgradeCredit = canProrate && currentAmount > 0 && periodLength > 0 ? Math.min(currentAmount, Math.round(currentAmount * remaining / periodLength)) : 0;
    const chargeAmount = canProrate ? Math.max(100, targetAmount - upgradeCredit) : targetAmount;
    if (canProrate) {
      (body as Record<string, unknown>).__upgrade = { chargeAmount, upgradeCredit, periodEnd: current!.currentPeriodEnd.toISOString() };
    }
  }
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://lodgecore.zubplug.com.ng";
  const upgrade = (body as Record<string, unknown>).__upgrade as { chargeAmount: number; upgradeCredit: number; periodEnd: string } | undefined;
  const email = sessionUser?.email;
  if (!email) return NextResponse.json({ error: "A billing email is required" }, { status: 400 });
  const discountRows = await prisma.organizationBillingDiscount.findMany({
    where: {
      organizationId,
      active: true,
      startsAt: { lte: new Date() },
      OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
      AND: [{ OR: [{ planId: plan?.id || undefined }, { productId: { in: prices.map((price) => price.productId) } }] }],
    },
    select: { planId: true, productId: true, percentage: true },
  });
  const planDiscount = plan ? Math.max(0, ...discountRows.filter((discount) => discount.planId === plan.id).map((discount) => Number(discount.percentage))) : 0;
  const discountPercentages = prices.map((price) => {
    const productDiscount = Math.max(0, ...discountRows.filter((discount) => discount.productId === price.productId).map((discount) => Number(discount.percentage)));
    return productDiscount || planDiscount;
  });
  const checkoutTotal = prices.reduce((total, price, index) => {
    const metadataValue = price.product.metadata && typeof price.product.metadata === 'object' && !Array.isArray(price.product.metadata) ? (price.product.metadata as Record<string, unknown>).unit : undefined;
    const gross = price.amount * quantities[index] * (metadataValue === 'PROPERTY' ? Math.max(propertyIds.length, 1) : 1);
    return total + Math.max(0, gross - Math.round(gross * discountPercentages[index] / 100));
  }, 0);
  const payableTotal = upgrade
    ? Math.max(0, upgrade.chargeAmount - Math.round(upgrade.chargeAmount * planDiscount / 100))
    : approvedServiceAmount ?? checkoutTotal;
  const discountAmount = billingTotal(prices, propertyIds, quantities) - payableTotal;
  const checkoutTxRef = `lodgecore-${organizationId}-${randomUUID()}`;
  const checkoutMetadata = billingMetadata({ organizationId, planId: plan?.id, propertyIds, productCodes: prices.map((price) => price.product.code), priceIds: prices.map((price) => price.id), quantities, customDomainRequestId, customWebsiteRequestId, serviceRequestId, serviceSubscriptionId: recurringServiceSubscriptionId, providerPaymentPlanId: recurringPaymentPlanId == null ? null : String(recurringPaymentPlanId), upgradeCredit: upgrade?.upgradeCredit, upgradePeriodEnd: upgrade?.periodEnd, discountAmount, discountPercentages });
  const checkout = await createFlutterwaveCheckout({ amount: Math.round(payableTotal / 100), currency: prices[0]?.currency || "NGN", txRef: checkoutTxRef, paymentPlan: recurringPaymentPlanId, redirectUrl: sameOrigin(body.successUrl, `${site}/portal/subscription?success=true`), customer: { email, name: organization.name }, meta: checkoutMetadata });
  if (serviceRequestId) {
    await prisma.commercialServiceRequest.updateMany({ where: { id: serviceRequestId, organizationId, status: "APPROVED" }, data: { status: "PAYMENT_PENDING", checkoutRef: checkoutTxRef } });
  }
  return NextResponse.json({ url: checkout.link });
}
