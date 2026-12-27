import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export function buildClientKey(app: {
  guestId: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  customerName: string;
}): string {
  if (app.guestId) return `g_${app.guestId}`;
  const raw = (app.customerEmail || app.customerPhone || app.customerName).trim().toLowerCase();
  return `e_${Buffer.from(raw).toString('base64url').slice(0, 48)}`;
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const search = (searchParams.get('search') || '').trim().toLowerCase();

  const authRes = await authorizeTherapistApi({
    propertyId: searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.clients', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  if (!ctx.therapistId) {
    return NextResponse.json({ linked: false, clients: [] });
  }

  try {
    const appointments = await prisma.spaAppointment.findMany({
      where: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        items: {
          some: {
            OR: [
              { therapistId: ctx.therapistId },
              { therapists: { some: { therapistId: ctx.therapistId } } },
            ],
          },
        },
      },
      include: {
        guest: { select: { vipLevel: true } },
        items: {
          where: {
            OR: [
              { therapistId: ctx.therapistId },
              { therapists: { some: { therapistId: ctx.therapistId } } },
            ],
          },
          select: { serviceNameSnapshot: true, service: { select: { name: true } } },
        },
      },
      orderBy: { scheduledStart: 'desc' },
      take: 400,
    });

    const map = new Map<
      string,
      {
        clientKey: string;
        guestId: string | null;
        name: string;
        customerType: string;
        phone: string | null;
        email: string | null;
        vipLevel: string | null;
        visitCount: number;
        completedCount: number;
        lastVisitAt: string;
        lastService: string;
      }
    >();

    for (const app of appointments) {
      const key = buildClientKey(app);
      const svcName =
        app.items[0]?.serviceNameSnapshot || app.items[0]?.service?.name || 'Spa Treatment';
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          clientKey: key,
          guestId: app.guestId,
          name: app.customerName,
          customerType: app.customerType,
          phone: app.customerPhone,
          email: app.customerEmail,
          vipLevel: app.guest?.vipLevel ?? null,
          visitCount: 1,
          completedCount: app.status === 'COMPLETED' ? 1 : 0,
          lastVisitAt: app.scheduledStart.toISOString(),
          lastService: svcName,
        });
      } else {
        existing.visitCount += 1;
        if (app.status === 'COMPLETED') existing.completedCount += 1;
      }
    }

    let clients = Array.from(map.values());
    if (search) {
      clients = clients.filter(
        (c) =>
          c.name.toLowerCase().includes(search) ||
          (c.phone || '').toLowerCase().includes(search) ||
          (c.email || '').toLowerCase().includes(search) ||
          c.lastService.toLowerCase().includes(search),
      );
    }

    return NextResponse.json({ linked: true, clients });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load assigned clients');
  }
}
