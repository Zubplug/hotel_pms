import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import prisma from "@hotel-pms/db";
import { requirePortalAdmin } from "@/lib/portal-authorization";

/**
 * Revoke one enrolled terminal while retaining its record for audit. This is
 * deliberately separate from property enrollment-key revocation: rotating or
 * revoking a key must not silently disable terminals already in operation.
 */
export async function POST(request: NextRequest) {
  try {
    const { organizationId, userId } = await requirePortalAdmin();
    const body = await request.json() as { propertyId?: string; terminalId?: string };
    if (!body.propertyId || !body.terminalId) {
      return NextResponse.json({ error: "Property and terminal are required" }, { status: 400 });
    }

    const terminal = await prisma.posTerminal.findFirst({
      where: {
        id: body.terminalId,
        propertyId: body.propertyId,
        organisationId: organizationId,
      },
      select: { id: true, propertyId: true, registrationState: true },
    });
    if (!terminal) return NextResponse.json({ error: "Terminal not found" }, { status: 404 });
    if (terminal.registrationState === "REVOKED") {
      return NextResponse.json({ data: { id: terminal.id, registrationState: terminal.registrationState } });
    }

    const revoked = await prisma.$transaction(async (tx) => {
      const next = await tx.posTerminal.update({
        where: { id: terminal.id },
        data: { registrationState: "REVOKED", revokedAt: new Date() },
        select: { id: true, propertyId: true, registrationState: true, revokedAt: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          propertyId: terminal.propertyId,
          userId,
          userRole: "PORTAL_ADMIN",
          action: "POS_TERMINAL_REVOKED",
          resource: "PosTerminal",
          resourceId: terminal.id,
          previousValue: { registrationState: terminal.registrationState },
          newValue: { registrationState: "REVOKED", source: "PORTAL_TERMINAL_LICENSING" },
          requestId: crypto.randomUUID(),
        },
      });
      return next;
    });
    return NextResponse.json({ data: revoked });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to revoke terminal" },
      { status: 400 },
    );
  }
}
