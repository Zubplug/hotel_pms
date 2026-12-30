import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';

const GiftCardOrderSchema = z.object({
  amount: z.coerce.number().min(5000).max(5000000),
  recipientName: z.string().trim().min(2).max(120),
  recipientEmail: z.string().trim().email().max(200),
  senderName: z.string().trim().min(2).max(120),
  senderEmail: z.string().trim().email().max(200),
  message: z.string().trim().max(400).optional().nullable(),
});

/**
 * Registers an e-gift card order request (diaspora gifting, birthdays, Mother's Day)
 * with a unique gift reference code stored in AuditLog & location metadata — zero migration.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const parsed = GiftCardOrderSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please fill out recipient, sender, and a valid gift amount (min ₦5,000).' },
      { status: 400 },
    );
  }

  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa not found' }, { status: 404 });
    }
    const code = `GIFT-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    await prisma.auditLog.create({
      data: {
        organizationId: target.organization.id,
        propertyId: target.property.id,
        action: 'SPA_GIFT_CARD_REQUEST',
        resource: 'SPA_LOCATION',
        resourceId: target.location.id,
        requestId: crypto.randomUUID(),
        newValue: {
          code,
          status: 'PENDING_PAYMENT',
          createdAt: new Date().toISOString(),
          ...parsed.data,
        },
      },
    });

    return NextResponse.json(
      {
        ok: true,
        code,
        amount: parsed.data.amount,
        recipientName: parsed.data.recipientName,
        recipientEmail: parsed.data.recipientEmail,
      },
      { status: 201 },
    );
  } catch (err) {
    console.error('[SPA Gift Card POST]', err);
    return NextResponse.json({ error: 'Unable to create gift card request' }, { status: 500 });
  }
}
