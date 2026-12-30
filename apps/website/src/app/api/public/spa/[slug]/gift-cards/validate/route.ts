import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { findActiveGiftCard } from '@/lib/spa-gift-cards';

const ValidateSchema = z.object({
  code: z.string().trim().min(4).max(40),
  locationCode: z.string().optional().nullable(),
});

/**
 * POST /api/public/spa/[slug]/gift-cards/validate
 * Checks if an E-Gift Card code is active and returns its available balance.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const parsed = ValidateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid gift card code.' }, { status: 400 });
  }

  try {
    const target = await resolvePublicSpaTarget(slug, parsed.data.locationCode ?? undefined);
    if (!target) {
      return NextResponse.json({ error: 'Spa not found' }, { status: 404 });
    }
    const card = findActiveGiftCard(target.location.deliveryFeeConfig, parsed.data.code);
    if (!card) {
      return NextResponse.json(
        { error: 'Gift card code is invalid, not yet paid, or has zero remaining balance.' },
        { status: 404 },
      );
    }
    return NextResponse.json({
      ok: true,
      code: card.code,
      remainingBalance: card.remainingBalance,
      currency: card.currency,
    });
  } catch (err) {
    console.error('[SPA Gift Card Validate POST]', err);
    return NextResponse.json({ error: 'Unable to validate gift card code' }, { status: 500 });
  }
}
