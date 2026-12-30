import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { resolveSpaGatewayProvider } from '@/lib/spa-online-checkout';
import { activateGiftCardInConfig } from '@/lib/spa-gift-cards';

/**
 * GET /api/public/spa/[slug]/gift-cards/verify?reference=...
 * Verifies payment with Flutterwave/Paystack and idempotently activates the E-Gift Card.
 */
export async function GET(req: NextRequest) {
  const reference = req.nextUrl.searchParams.get('reference')?.trim();
  if (!reference) {
    return NextResponse.json({ error: 'Missing payment reference' }, { status: 400 });
  }

  try {
    const bpt = await prisma.bookingPaymentTransaction.findFirst({
      where: { providerRef: reference },
    });
    if (!bpt) {
      return NextResponse.json({ error: 'Gift card transaction not found' }, { status: 404 });
    }
    const meta = (bpt.metadata as Record<string, any> | null) ?? {};
    if (meta.kind !== 'SPA_GIFT_CARD_CHECKOUT' || !meta.code || !meta.spaLocationId) {
      return NextResponse.json({ error: 'Reference does not belong to an E-Gift Card purchase' }, { status: 400 });
    }

    if (bpt.status === 'SUCCESS' && meta.fulfilled === true) {
      return NextResponse.json({
        ok: true,
        alreadyProcessed: true,
        code: meta.code,
        amount: Number(bpt.amount),
        currency: bpt.currency,
        recipientName: meta.recipientName,
        recipientEmail: meta.recipientEmail,
      });
    }

    const gateway = await resolveSpaGatewayProvider(bpt.propertyId);
    if (!gateway) {
      return NextResponse.json({ error: 'Payment gateway unavailable to verify transaction' }, { status: 500 });
    }

    const verified = await gateway.provider.verifyTransaction(bpt.providerRef!);
    if (!verified.isSuccessful) {
      await prisma.bookingPaymentTransaction.update({
        where: { id: bpt.id },
        data: { status: 'FAILED', providerTxId: verified.providerTransactionId },
      });
      return NextResponse.json(
        { error: 'Payment has not succeeded yet. Please complete payment or retry verification.' },
        { status: 400 },
      );
    }

    const activatedCard = await prisma.$transaction(async (tx) => {
      const loc = await tx.spaLocation.findUnique({
        where: { id: meta.spaLocationId },
        select: { id: true, deliveryFeeConfig: true },
      });
      if (!loc) throw new Error('Spa location not found');
      const { nextConfig, card } = activateGiftCardInConfig(
        loc.deliveryFeeConfig,
        String(meta.code),
        verified.providerTransactionId || bpt.providerRef,
      );
      await tx.spaLocation.update({
        where: { id: loc.id },
        data: { deliveryFeeConfig: nextConfig as any },
      });
      await tx.bookingPaymentTransaction.update({
        where: { id: bpt.id },
        data: {
          status: 'SUCCESS',
          providerTxId: verified.providerTransactionId,
          metadata: { ...meta, fulfilled: true, activatedAt: new Date().toISOString() } as any,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: bpt.organizationId,
          propertyId: bpt.propertyId,
          action: 'SPA_GIFT_CARD_ACTIVATED',
          resource: 'SPA_LOCATION',
          resourceId: loc.id,
          requestId: crypto.randomUUID(),
          newValue: {
            code: meta.code,
            amount: Number(bpt.amount),
            currency: bpt.currency,
            providerRef: bpt.providerRef,
            recipientEmail: meta.recipientEmail,
          },
        },
      });
      return card;
    });

    return NextResponse.json({
      ok: true,
      alreadyProcessed: false,
      code: activatedCard?.code ?? meta.code,
      amount: Number(bpt.amount),
      currency: bpt.currency,
      recipientName: meta.recipientName,
      recipientEmail: meta.recipientEmail,
    });
  } catch (err) {
    console.error('[SPA Gift Card Verify GET]', err);
    return NextResponse.json({ error: 'Unable to verify gift card payment' }, { status: 500 });
  }
}
