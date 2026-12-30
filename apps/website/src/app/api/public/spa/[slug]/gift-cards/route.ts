import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolveBookingOrigin } from '@/lib/booking-engine/request-origin';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { resolveSpaGatewayProvider } from '@/lib/spa-online-checkout';
import { upsertGiftCardInConfig, type SpaGiftCardRecord } from '@/lib/spa-gift-cards';

const GiftCardOrderSchema = z.object({
  amount: z.coerce.number().min(5000).max(5000000),
  recipientName: z.string().trim().min(2).max(120),
  recipientEmail: z.string().trim().email().max(200),
  senderName: z.string().trim().min(2).max(120),
  senderEmail: z.string().trim().email().max(200),
  message: z.string().trim().max(400).optional().nullable(),
});

/**
 * Creates a Spa E-Gift Card record and initializes real online payment
 * through the property's configured gateway (Flutterwave/Paystack).
 * Falls back to a pending reservation if no online gateway is configured.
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
    const providerRef = `SPAGC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const currency = (target.property.baseCurrency || 'NGN').toUpperCase();
    const nowIso = new Date().toISOString();

    const newCard: SpaGiftCardRecord = {
      code,
      amount: parsed.data.amount,
      remainingBalance: parsed.data.amount,
      currency,
      status: 'PENDING_PAYMENT',
      recipientName: parsed.data.recipientName,
      recipientEmail: parsed.data.recipientEmail,
      senderName: parsed.data.senderName,
      senderEmail: parsed.data.senderEmail,
      message: parsed.data.message ?? null,
      providerRef,
      createdAt: nowIso,
      activatedAt: null,
      redemptions: [],
    };

    const nextConfig = upsertGiftCardInConfig(target.location.deliveryFeeConfig, newCard);
    await prisma.$transaction([
      prisma.spaLocation.update({
        where: { id: target.location.id },
        data: { deliveryFeeConfig: nextConfig as any },
      }),
      prisma.auditLog.create({
        data: {
          organizationId: target.organization.id,
          propertyId: target.property.id,
          action: 'SPA_GIFT_CARD_REQUEST',
          resource: 'SPA_LOCATION',
          resourceId: target.location.id,
          requestId: crypto.randomUUID(),
          newValue: newCard as any,
        },
      }),
    ]);

    const gateway = await resolveSpaGatewayProvider(target.property.id);
    if (!gateway) {
      return NextResponse.json(
        {
          ok: true,
          requiresManualPayment: true,
          code,
          amount: parsed.data.amount,
          currency,
          authorizationUrl: null,
          recipientName: parsed.data.recipientName,
          recipientEmail: parsed.data.recipientEmail,
        },
        { status: 201 },
      );
    }

    const origin = resolveBookingOrigin(req.headers, process.env.NEXT_PUBLIC_BOOKING_URL);
    const bpt = await prisma.bookingPaymentTransaction.create({
      data: {
        organizationId: target.organization.id,
        propertyId: target.property.id,
        provider: gateway.providerName,
        providerRef,
        amount: parsed.data.amount,
        currency,
        status: 'PENDING',
        idempotencyKey: `spa_gc_${target.property.id}_${providerRef}`,
        metadata: {
          kind: 'SPA_GIFT_CARD_CHECKOUT',
          slug,
          spaLocationId: target.location.id,
          code,
          recipientName: parsed.data.recipientName,
          recipientEmail: parsed.data.recipientEmail,
          senderName: parsed.data.senderName,
          senderEmail: parsed.data.senderEmail,
          message: parsed.data.message ?? null,
          fulfilled: false,
        } as any,
      },
      select: { id: true },
    });

    try {
      const callbackUrl = `${origin.replace(/\/$/, '')}/spa-book/${encodeURIComponent(slug)}/products?location=${encodeURIComponent(target.location.code)}&giftCardRef=${encodeURIComponent(providerRef)}`;
      const initialized = await gateway.provider.initializeTransaction({
        amount: parsed.data.amount,
        currency,
        email: parsed.data.senderEmail,
        customerName: parsed.data.senderName,
        customerPhone: target.property.phone || '0000000000',
        reference: providerRef,
        callbackUrl,
      });

      return NextResponse.json(
        {
          ok: true,
          requiresManualPayment: false,
          code,
          provider: gateway.providerName,
          providerRef: initialized.providerRef || providerRef,
          authorizationUrl: initialized.authorizationUrl,
          amount: parsed.data.amount,
          currency,
          recipientName: parsed.data.recipientName,
          recipientEmail: parsed.data.recipientEmail,
        },
        { status: 201 },
      );
    } catch (err) {
      await prisma.bookingPaymentTransaction.update({
        where: { id: bpt.id },
        data: { status: 'FAILED', metadata: { error: err instanceof Error ? err.message : 'Init failed' } as any },
      });
      throw err;
    }
  } catch (err) {
    console.error('[SPA Gift Card POST]', err);
    return NextResponse.json({ error: 'Unable to initialize gift card payment' }, { status: 500 });
  }
}
