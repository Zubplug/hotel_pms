import { NextRequest, NextResponse } from "next/server";
import prisma from "@hotel-pms/db";
import { checkRateLimit, rateLimitIdentity } from "@/lib/booking-engine/middleware";
import { issuePublicSupportContext, publicSupportIdentityHash } from "@/lib/public-support-context";

const normalizePhone = (value: string) => value.replace(/[^\d+]/g, "").replace(/^00/, "+");

export async function POST(request: NextRequest) {
  try {
    if (!(await checkRateLimit(rateLimitIdentity(request), "support-context"))) {
      return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });
    }
    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : "";
    if (!email && !phone) return NextResponse.json({ available: false, properties: [] });

    const organizations = new Map<string, Set<string>>();
    const user = email ? await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" }, membership: { status: "ACTIVE" } },
      select: { membership: { select: { organizationId: true } } },
    }) : null;
    if (user?.membership) organizations.set(user.membership.organizationId, new Set());

    const staff = await prisma.staff.findMany({
      where: {
        isActive: true,
        OR: [
          ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : []),
          ...(phone ? [{ phone: { contains: phone.slice(-10) } }] : []),
        ],
      },
      select: { organizationId: true, propertyAccess: true },
      take: 20,
    });
    for (const person of staff) {
      const allowed = organizations.get(person.organizationId) || new Set<string>();
      for (const propertyId of person.propertyAccess) allowed.add(propertyId);
      organizations.set(person.organizationId, allowed);
    }

    const properties = [] as Array<{ id: string; name: string; code: string; organizationId: string }>;
    for (const [organizationId, allowedPropertyIds] of organizations) {
      const rows = await prisma.property.findMany({
        where: { organizationId, isActive: true, ...(allowedPropertyIds.size ? { id: { in: [...allowedPropertyIds] } } : {}) },
        select: { id: true, name: true, code: true, organizationId: true },
        orderBy: { name: "asc" },
      });
      properties.push(...rows);
    }

    if (!properties.length) return NextResponse.json({ available: false, properties: [] });
    const organizationId = properties[0].organizationId;
    const organizationProperties = properties.filter((property) => property.organizationId === organizationId).map(({ id, name, code }) => ({ id, name, code }));
    return NextResponse.json({ available: true, properties: organizationProperties, contextToken: issuePublicSupportContext({ organizationId, properties: organizationProperties, identityHash: publicSupportIdentityHash(email, phone) }) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[public.support.context] failed", error);
    return NextResponse.json({ available: false, properties: [] });
  }
}
