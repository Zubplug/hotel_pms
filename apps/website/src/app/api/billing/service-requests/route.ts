import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import prisma, { Prisma } from "@hotel-pms/db";

function metadata(product: { metadata: unknown }) {
  return product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
    ? product.metadata as Record<string, unknown>
    : {};
}

export async function POST(request: NextRequest) {
  const session = await auth();
  const user = session?.user as { id?: string; organizationId?: string; email?: string | null } | undefined;
  if (!user?.organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const productId = typeof body.productId === "string" ? body.productId : "";
  const priceId = typeof body.priceId === "string" ? body.priceId : "";
  const propertyId = typeof body.propertyId === "string" ? body.propertyId : null;
  const quantity = Math.max(1, Math.min(25, Math.floor(Number(body.quantity) || 1)));
  const customerNotes = typeof body.customerNotes === "string" ? body.customerNotes.trim().slice(0, 4000) : null;
  const idempotencyKey = request.headers.get("idempotency-key") || (typeof body.idempotencyKey === "string" ? body.idempotencyKey : randomUUID());
  if (!productId || !priceId) return NextResponse.json({ error: "A service and price are required" }, { status: 400 });

  const selected = await prisma.billingPrice.findFirst({ where: { id: priceId, productId, product: { active: true } }, include: { product: true } });
  if (!selected || selected.product.type !== "ADDON") return NextResponse.json({ error: "Service is unavailable" }, { status: 404 });
  const productMetadata = metadata(selected.product);
  if (productMetadata.family !== "SERVICES" || productMetadata.sellable !== true || productMetadata.requiresApproval !== true || productMetadata.commercialStatus === "VERIFICATION_REQUIRED" || productMetadata.commercialStatus === "NOT_PUBLISHED") {
    return NextResponse.json({ error: "This product does not use the approval workflow" }, { status: 409 });
  }
  if (propertyId) {
    const property = await prisma.property.findFirst({ where: { id: propertyId, organizationId: user.organizationId, isActive: true }, select: { id: true } });
    if (!property) return NextResponse.json({ error: "Property is not available for this organisation" }, { status: 400 });
  }
  const existing = await prisma.commercialServiceRequest.findUnique({ where: { idempotencyKey }, select: { id: true, status: true } });
  if (existing) return NextResponse.json({ requestId: existing.id, status: existing.status }, { status: 200 });
  const open = await prisma.commercialServiceRequest.findFirst({ where: { organizationId: user.organizationId, productId, propertyId, status: { in: ["REQUESTED", "APPROVED", "PAYMENT_PENDING"] } }, select: { id: true, status: true } });
  if (open) return NextResponse.json({ requestId: open.id, status: open.status, message: "An open request already exists for this service." }, { status: 200 });

  const created = await prisma.commercialServiceRequest.create({
    data: {
      organizationId: user.organizationId,
      propertyId,
      productId,
      priceId,
      quantity,
      currency: selected.currency,
      requestedByUserId: user.id || null,
      requestedByEmail: user.email || null,
      customerNotes,
      idempotencyKey,
      metadata: { catalogVersion: selected.catalogVersion, productCode: selected.product.code } as Prisma.InputJsonValue,
    },
    select: { id: true, status: true },
  });
  return NextResponse.json({ requestId: created.id, status: created.status, message: "Request submitted. LodgeCore will review it and send a payment link." }, { status: 201 });
}

export async function GET() {
  const session = await auth();
  const user = session?.user as { organizationId?: string } | undefined;
  if (!user?.organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const requests = await prisma.commercialServiceRequest.findMany({ where: { organizationId: user.organizationId }, orderBy: { createdAt: "desc" }, take: 50, include: { product: { select: { name: true, code: true } }, property: { select: { name: true } }, serviceSubscription: { select: { id: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true } } } });
  return NextResponse.json({ requests });
}
