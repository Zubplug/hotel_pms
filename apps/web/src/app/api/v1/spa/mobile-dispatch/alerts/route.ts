import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

/**
 * GET /api/v1/spa/mobile-dispatch/alerts
 * Returns recent SOS safety alerts, Event/Corporate quote inquiries, and E-Gift Card requests
 * captured in AuditLog for the current organization/property.
 */
export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeSpaApi({ propertyId });
  if ('error' in authRes) return authRes.error;

  try {
    const whereBase = {
      organizationId: authRes.ctx.organizationId,
      ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
    };

    const [sosRows, eventRows, giftRows] = await Promise.all([
      prisma.auditLog.findMany({
        where: { ...whereBase, action: 'SPA_THERAPIST_SOS_ALERT' },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, resourceId: true, userId: true, newValue: true, createdAt: true },
      }),
      prisma.auditLog.findMany({
        where: { ...whereBase, action: 'SPA_EVENT_CORPORATE_INQUIRY' },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, resourceId: true, newValue: true, createdAt: true },
      }),
      prisma.auditLog.findMany({
        where: { ...whereBase, action: 'SPA_GIFT_CARD_REQUEST' },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, resourceId: true, newValue: true, createdAt: true },
      }),
    ]);

    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const recentSosCount = sosRows.filter((r) => new Date(r.createdAt).getTime() >= cutoffMs).length;

    return NextResponse.json({
      recentSosCount,
      sosAlerts: sosRows.map((r) => ({ id: r.id, createdAt: r.createdAt, appointmentId: r.resourceId, ...(r.newValue as Record<string, unknown> | null) })),
      eventInquiries: eventRows.map((r) => ({ id: r.id, createdAt: r.createdAt, ...(r.newValue as Record<string, unknown> | null) })),
      giftCardRequests: giftRows.map((r) => ({ id: r.id, createdAt: r.createdAt, ...(r.newValue as Record<string, unknown> | null) })),
    });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to load dispatch alerts & inquiries');
  }
}
