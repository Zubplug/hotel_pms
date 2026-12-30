import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';

const SosSchema = z.object({
  appointmentId: z.string().uuid(),
  appointmentNumber: z.string().trim().max(80).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  note: z.string().trim().max(400).optional().nullable(),
});

/**
 * Logs a high-priority therapist SOS / safety check-in alert to AuditLog
 * so dispatch admins can immediately follow up.
 */
export async function POST(req: NextRequest) {
  const authRes = await authorizeTherapistApi();
  if ('error' in authRes) return authRes.error;

  const parsed = SosSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid SOS payload' }, { status: 400 });
  }

  try {
    const { ctx } = authRes;
    const now = new Date().toISOString();
    await prisma.auditLog.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        userId: ctx.userId,
        action: 'SPA_THERAPIST_SOS_ALERT',
        resource: 'SPA_APPOINTMENT',
        resourceId: parsed.data.appointmentId,
        requestId: crypto.randomUUID(),
        newValue: {
          triggeredAt: now,
          appointmentNumber: parsed.data.appointmentNumber ?? null,
          address: parsed.data.address ?? null,
          note: parsed.data.note ?? 'Therapist triggered 1-tap SOS safety alert',
          therapistId: ctx.therapistId ?? null,
        },
      },
    });
    return NextResponse.json({ ok: true, triggeredAt: now });
  } catch (err) {
    console.error('[SPA Therapist SOS POST]', err);
    return NextResponse.json({ error: 'Failed to record SOS alert' }, { status: 500 });
  }
}
