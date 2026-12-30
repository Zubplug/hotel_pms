import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { resolveBookingOrigin } from '@/lib/booking-engine/request-origin';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { buildGiftCardSvg } from '@/lib/email/spa-gift-card-email';

/**
 * GET /api/public/spa/[slug]/gift-cards/card?reference=...&download=1
 * Serves the bespoke 1200×720 obsidian-and-gold E-Gift Card SVG design
 * for a verified, paid E-Gift Card transaction.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const reference = req.nextUrl.searchParams.get('reference')?.trim();
  const download = req.nextUrl.searchParams.get('download') === '1';

  if (!reference) {
    return NextResponse.json({ error: 'Missing payment reference' }, { status: 400 });
  }

  try {
    const bpt = await prisma.bookingPaymentTransaction.findFirst({
      where: { providerRef: reference, status: 'SUCCESS' },
    });
    if (!bpt) {
      return NextResponse.json({ error: 'Verified gift card not found' }, { status: 404 });
    }
    const meta = (bpt.metadata as Record<string, any> | null) ?? {};
    if (meta.kind !== 'SPA_GIFT_CARD_CHECKOUT' || !meta.code) {
      return NextResponse.json({ error: 'Invalid gift card reference' }, { status: 400 });
    }

    const target = await resolvePublicSpaTarget(slug);
    const spaName = target?.property?.name || target?.organization?.name || 'Spa Sanctuary';
    const origin = resolveBookingOrigin(req.headers, process.env.NEXT_PUBLIC_BOOKING_URL);
    const redeemUrl = `${origin.replace(/\/$/, '')}/spa-book/${encodeURIComponent(slug)}/products${target?.location?.code ? `?location=${encodeURIComponent(target.location.code)}` : ''}`;

    const svg = buildGiftCardSvg({
      spaName,
      code: String(meta.code),
      amount: Number(bpt.amount),
      currency: bpt.currency || 'NGN',
      recipientName: String(meta.recipientName || 'Someone Special'),
      recipientEmail: String(meta.recipientEmail || ''),
      senderName: String(meta.senderName || 'With Love'),
      senderEmail: String(meta.senderEmail || ''),
      message: meta.message ? String(meta.message) : null,
      redeemUrl,
    });

    const filename = `spa-gift-card-${String(meta.code).toUpperCase()}.svg`;
    return new NextResponse(svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Disposition': download ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`,
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (err) {
    console.error('[SPA Gift Card SVG GET]', err);
    return NextResponse.json({ error: 'Unable to generate gift card design' }, { status: 500 });
  }
}
