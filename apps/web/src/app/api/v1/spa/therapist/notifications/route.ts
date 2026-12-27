import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const MarkReadSchema = z.object({
  id: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.dashboard', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  try {
    const notifications = await prisma.notification.findMany({
      where: {
        organizationId: ctx.organizationId,
        recipientType: 'staff',
        recipientId: ctx.userId,
        OR: [{ propertyId: ctx.propertyId }, { propertyId: null }],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        subject: true,
        body: true,
        priority: true,
        category: true,
        readAt: true,
        action: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      notifications: notifications.map((n) => ({
        ...n,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
      unreadCount: notifications.filter((n) => !n.readAt).length,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load notifications');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof MarkReadSchema>;
  try {
    body = MarkReadSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid payload' }, { status: 400 });
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.dashboard', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  try {
    const now = new Date();
    if (body.markAll) {
      await prisma.notification.updateMany({
        where: {
          organizationId: ctx.organizationId,
          recipientType: 'staff',
          recipientId: ctx.userId,
          readAt: null,
        },
        data: { readAt: now },
      });
    } else if (body.id) {
      await prisma.notification.updateMany({
        where: {
          id: body.id,
          organizationId: ctx.organizationId,
          recipientType: 'staff',
          recipientId: ctx.userId,
        },
        data: { readAt: now },
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update notification status');
  }
}
