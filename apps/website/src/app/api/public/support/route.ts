import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@hotel-pms/db";
import { checkRateLimit, rateLimitIdentity } from "@/lib/booking-engine/middleware";
import { publicSupportIdentityHash, readPublicSupportContext } from "@/lib/public-support-context";

const schema = z.object({
  customerType: z.enum(["EXISTING", "NEW"]).default("NEW"),
  name: z.string().trim().max(120).optional().or(z.literal("")),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  propertyName: z.string().trim().max(160).optional().or(z.literal("")),
  propertyId: z.string().uuid().optional().or(z.literal("")),
  contextToken: z.string().max(3000).optional().or(z.literal("")),
  subject: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(10000),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  website: z.string().max(0).optional().or(z.literal("")),
}).superRefine((value, context) => {
  if (value.customerType === "NEW" && !value.name) context.addIssue({ code: "custom", path: ["name"], message: "Name is required." });
  if (value.customerType === "NEW" && !value.email) context.addIssue({ code: "custom", path: ["email"], message: "Email is required." });
  if (value.customerType === "EXISTING" && !value.email && !value.phone) context.addIssue({ code: "custom", path: ["email"], message: "Provide either your account email or phone number." });
});

export async function POST(request: NextRequest) {
  try {
    if (!(await checkRateLimit(rateLimitIdentity(request), "support"))) {
      return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Please complete the required support details." }, { status: 400 });
    if (parsed.data.website) return NextResponse.json({ ticket: null }, { status: 201 });

    const idempotencyKey = request.headers.get("Idempotency-Key")?.trim().slice(0, 120) || null;
    if (idempotencyKey) {
      const existing = await prisma.supportTicket.findFirst({
        where: { metadata: { path: ["publicIdempotencyKey"], equals: idempotencyKey } },
        select: { id: true, number: true },
      });
      if (existing) return NextResponse.json({ ticket: existing, duplicate: true });
    }

    const { customerType, name, email, phone, propertyName, propertyId, contextToken, subject, description, priority } = parsed.data;
    const context = customerType === "EXISTING" ? readPublicSupportContext(contextToken || null) : null;
    if (customerType === "EXISTING" && contextToken && !context) return NextResponse.json({ error: "Your customer lookup expired. Please look up your property again." }, { status: 400 });
    if (context && context.identityHash !== publicSupportIdentityHash(email || "", phone || "")) return NextResponse.json({ error: "Your customer lookup no longer matches these contact details. Please look up your property again." }, { status: 400 });
    const selectedProperty = context && propertyId ? context.properties.find((property) => property.id === propertyId) : null;
    if (context && context.properties.length > 1 && !selectedProperty) return NextResponse.json({ error: "Select the property this support request concerns." }, { status: 400 });
    if (context && propertyId && !selectedProperty) return NextResponse.json({ error: "That property is not available for this customer context." }, { status: 400 });
    const ticket = await prisma.supportTicket.create({
      data: {
        organizationId: context?.organizationId || null,
        number: `LC-PUBLIC-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        subject,
        description,
        priority,
        requesterEmail: email || "",
        metadata: { source: "PUBLIC_WEBSITE", customerType, requesterName: name || null, phone: phone || null, propertyId: selectedProperty?.id || null, propertyName: selectedProperty?.name || propertyName || null, organizationResolved: Boolean(context), publicIdempotencyKey: idempotencyKey, userAgent: request.headers.get("user-agent")?.slice(0, 300) || null },
      },
      select: { id: true, number: true, status: true, createdAt: true },
    });
    return NextResponse.json({ ticket }, { status: 201 });
  } catch (error) {
    console.error("[public.support] failed", error);
    return NextResponse.json({ error: "Support is temporarily unavailable. Please try again." }, { status: 500 });
  }
}
