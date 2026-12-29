import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';

const ConfirmSchema = z.object({
  token: z.string().trim().min(16).max(200),
  action: z.enum(['CONFIRM', 'REPORT_ISSUE']),
  reason: z.string().trim().max(500).optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const token = req.nextUrl.searchParams.get('token')?.trim();
  if (!token) {
    return NextResponse.json({ error: 'Confirmation token is required' }, { status: 400 });
  }

  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }
    const { organization, property } = target;
    const commission = await prisma.spaCommission.findFirst({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        clientConfirmationToken: token,
      },
      select: {
        id: true,
        status: true,
        serviceNameSnapshot: true,
        earnedAt: true,
        autoReleaseAt: true,
        clientConfirmedAt: true,
        disputedAt: true,
        therapist: { select: { displayName: true } },
      },
    });
    if (!commission) {
      return NextResponse.json({ error: 'Confirmation link is invalid or expired' }, { status: 404 });
    }
    return NextResponse.json({
      spaName: property.name,
      confirmation: {
        id: commission.id,
        status: commission.status,
        serviceName: commission.serviceNameSnapshot || 'Mobile Spa Treatment',
        therapistName: commission.therapist.displayName,
        earnedAt: commission.earnedAt,
        autoReleaseAt: commission.autoReleaseAt,
        clientConfirmedAt: commission.clientConfirmedAt,
        disputedAt: commission.disputedAt,
      },
    });
  } catch {
    return NextResponse.json({ error: 'Unable to load confirmation details' }, { status: 404 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  let body: z.infer<typeof ConfirmSchema>;
  try {
    body = ConfirmSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid confirmation payload' },
      { status: 400 },
    );
  }

  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }
    const { organization, property } = target;
    const commission = await prisma.spaCommission.findFirst({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        clientConfirmationToken: body.token,
      },
      select: { id: true, status: true },
    });
    if (!commission) {
      return NextResponse.json({ error: 'Confirmation link is invalid or expired' }, { status: 404 });
    }
    if (['PAID', 'REVERSED'].includes(commission.status)) {
      return NextResponse.json({ error: 'This appointment has already been finalized.' }, { status: 409 });
    }

    const now = new Date();
    if (body.action === 'CONFIRM') {
      const updated = await prisma.spaCommission.update({
        where: { id: commission.id },
        data: {
          status: 'RELEASED',
          clientConfirmedAt: now,
          approvedAt: now,
          disputedAt: null,
          disputeReason: null,
        },
        select: { id: true, status: true, clientConfirmedAt: true },
      });
      return NextResponse.json({ ok: true, confirmation: updated });
    }

    if (!body.reason || body.reason.trim().length < 5) {
      return NextResponse.json({ error: 'Please briefly describe the issue.' }, { status: 400 });
    }
    const updated = await prisma.spaCommission.update({
      where: { id: commission.id },
      data: {
        status: 'ON_HOLD',
        disputedAt: now,
        disputeReason: body.reason.trim(),
      },
      select: { id: true, status: true, disputedAt: true },
    });
    return NextResponse.json({ ok: true, confirmation: updated });
  } catch {
    return NextResponse.json({ error: 'Unable to submit confirmation' }, { status: 500 });
  }
}
