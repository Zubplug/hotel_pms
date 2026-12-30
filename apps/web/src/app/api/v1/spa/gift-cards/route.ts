import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

type GiftCardRedemption = {
  amount: number;
  ref: string;
  redeemedAt: string;
};

type SpaGiftCardRecord = {
  code: string;
  amount: number;
  remainingBalance: number;
  currency: string;
  status: 'PENDING_PAYMENT' | 'ACTIVE' | 'REDEEMED' | 'VOIDED';
  recipientName: string;
  recipientEmail: string;
  senderName: string;
  senderEmail: string;
  message?: string | null;
  providerRef?: string | null;
  createdAt: string;
  activatedAt?: string | null;
  redemptions?: GiftCardRedemption[];
};

const PatchSchema = z.object({
  spaLocationId: z.string().min(1),
  code: z.string().trim().min(3).max(60),
  action: z.enum(['ACTIVATE', 'VOID', 'REDEEM']),
  amount: z.coerce.number().positive().max(5000000).optional(),
  ref: z.string().trim().max(120).optional().nullable(),
});

function asObj(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, unknown>) };
  }
  return {};
}

function readGiftCards(raw: unknown): SpaGiftCardRecord[] {
  const obj = asObj(raw);
  if (!Array.isArray(obj.giftCards)) return [];
  return obj.giftCards.filter(
    (item): item is SpaGiftCardRecord =>
      Boolean(item && typeof item === 'object' && typeof (item as SpaGiftCardRecord).code === 'string'),
  );
}

/**
 * GET /api/v1/spa/gift-cards
 * Universal E-Gift Card management endpoint for Hotel PMS Spa,
 * Standalone Spa, Hybrid Spa, and Mobile Spa properties.
 */
export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeSpaApi({ propertyId });
  if ('error' in authRes) return authRes.error;

  try {
    const locations = await prisma.spaLocation.findMany({
      where: {
        organizationId: authRes.ctx.organizationId,
        ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
      },
      select: {
        id: true,
        name: true,
        code: true,
        deliveryFeeConfig: true,
      },
    });

    const cards: Array<SpaGiftCardRecord & { spaLocationId: string; locationName: string }> = [];
    for (const loc of locations) {
      for (const gc of readGiftCards(loc.deliveryFeeConfig)) {
        cards.push({
          ...gc,
          amount: Number(gc.amount || 0),
          remainingBalance: Number(gc.remainingBalance ?? gc.amount ?? 0),
          currency: (gc.currency || 'NGN').toUpperCase(),
          spaLocationId: loc.id,
          locationName: loc.name,
        });
      }
    }

    cards.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const summary = cards.reduce(
      (acc, gc) => {
        if (gc.status === 'ACTIVE') {
          acc.activeCount += 1;
          acc.totalSold += gc.amount;
          acc.outstandingBalance += Math.max(0, gc.remainingBalance);
        } else if (gc.status === 'REDEEMED') {
          acc.redeemedCount += 1;
          acc.totalSold += gc.amount;
        } else if (gc.status === 'PENDING_PAYMENT') {
          acc.pendingCount += 1;
        } else if (gc.status === 'VOIDED') {
          acc.voidedCount += 1;
        }
        return acc;
      },
      {
        totalCount: cards.length,
        activeCount: 0,
        pendingCount: 0,
        redeemedCount: 0,
        voidedCount: 0,
        totalSold: 0,
        outstandingBalance: 0,
      },
    );

    return NextResponse.json({ giftCards: cards, summary });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to load E-Gift Cards');
  }
}

/**
 * PATCH /api/v1/spa/gift-cards
 * Allows hotel/standalone/mobile spa admins to manually activate a pending gift card
 * (e.g., paid by cash/POS/transfer at reception) or void an unused card.
 */
export async function PATCH(req: NextRequest) {
  const authRes = await authorizeSpaApi({
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.pos', action: 'operate' },
  });
  if ('error' in authRes) return authRes.error;

  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid gift card update request' }, { status: 400 });
  }

  try {
    const loc = await prisma.spaLocation.findFirst({
      where: {
        id: parsed.data.spaLocationId,
        organizationId: authRes.ctx.organizationId,
        ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
      },
      select: { id: true, propertyId: true, deliveryFeeConfig: true },
    });
    if (!loc) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }

    const obj = asObj(loc.deliveryFeeConfig);
    const cards = readGiftCards(obj);
    const targetCode = parsed.data.code.toUpperCase();
    const idx = cards.findIndex((c) => c.code.trim().toUpperCase() === targetCode);
    if (idx < 0) {
      return NextResponse.json({ error: 'Gift card code not found' }, { status: 404 });
    }

    const existing = cards[idx];
    const nowIso = new Date().toISOString();
    let updated: SpaGiftCardRecord;
    let appliedAmount = 0;

    if (parsed.data.action === 'ACTIVATE') {
      updated = {
        ...existing,
        status: 'ACTIVE',
        remainingBalance: Number(existing.remainingBalance ?? existing.amount ?? 0),
        activatedAt: existing.activatedAt || nowIso,
      };
    } else if (parsed.data.action === 'REDEEM') {
      if (existing.status !== 'ACTIVE' || Number(existing.remainingBalance ?? existing.amount ?? 0) <= 0) {
        return NextResponse.json(
          { error: 'Only active gift cards with a positive balance can be redeemed.' },
          { status: 409 },
        );
      }
      const currentBal = Math.max(0, Number(existing.remainingBalance ?? existing.amount ?? 0));
      const requested = parsed.data.amount ? Number(parsed.data.amount) : currentBal;
      appliedAmount = Math.min(currentBal, Math.round(requested * 100) / 100);
      const remaining = Math.max(0, Math.round((currentBal - appliedAmount) * 100) / 100);
      const redeemRef = parsed.data.ref?.trim() || `DESK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      updated = {
        ...existing,
        remainingBalance: remaining,
        status: remaining <= 0.01 ? 'REDEEMED' : 'ACTIVE',
        redemptions: [
          ...(existing.redemptions ?? []),
          { amount: appliedAmount, ref: redeemRef, redeemedAt: nowIso },
        ],
      };
    } else {
      updated = {
        ...existing,
        status: 'VOIDED',
        remainingBalance: 0,
      };
    }

    cards[idx] = updated;
    const nextConfig = { ...obj, giftCards: cards };

    await prisma.$transaction([
      prisma.spaLocation.update({
        where: { id: loc.id },
        data: { deliveryFeeConfig: nextConfig as any },
      }),
      prisma.auditLog.create({
        data: {
          organizationId: authRes.ctx.organizationId,
          propertyId: loc.propertyId,
          userId: authRes.ctx.userId,
          action: 'SPA_GIFT_CARD_ADMIN_UPDATED',
          resource: 'SPA_LOCATION',
          resourceId: loc.id,
          requestId: crypto.randomUUID(),
          newValue: {
            code: updated.code,
            action: parsed.data.action,
            status: updated.status,
            amount: updated.amount,
            appliedAmount,
            remainingBalance: updated.remainingBalance,
          },
        },
      }),
    ]);

    return NextResponse.json({ ok: true, appliedAmount, giftCard: updated });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to update E-Gift Card');
  }
}
