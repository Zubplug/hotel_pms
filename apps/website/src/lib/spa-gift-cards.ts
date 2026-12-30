export type SpaGiftCardRedemption = {
  amount: number;
  ref: string;
  redeemedAt: string;
};

export type SpaGiftCardRecord = {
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
  redemptions?: SpaGiftCardRedemption[];
};

function asConfigObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, unknown>) };
  }
  return {};
}

export function normalizeGiftCardCode(code: string | null | undefined): string {
  return (code ?? '').trim().toUpperCase();
}

export function extractGiftCards(config: unknown): SpaGiftCardRecord[] {
  const obj = asConfigObject(config);
  const raw = obj.giftCards;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is SpaGiftCardRecord =>
      Boolean(item && typeof item === 'object' && typeof (item as SpaGiftCardRecord).code === 'string'),
  );
}

export function findActiveGiftCard(
  config: unknown,
  rawCode: string | null | undefined,
): SpaGiftCardRecord | null {
  const code = normalizeGiftCardCode(rawCode);
  if (!code) return null;
  const found = extractGiftCards(config).find(
    (gc) => normalizeGiftCardCode(gc.code) === code,
  );
  if (!found) return null;
  if (found.status !== 'ACTIVE' || Number(found.remainingBalance || 0) <= 0) return null;
  return {
    ...found,
    amount: Number(found.amount || 0),
    remainingBalance: Number(found.remainingBalance || 0),
  };
}

export function upsertGiftCardInConfig(
  config: unknown,
  card: SpaGiftCardRecord,
): Record<string, unknown> {
  const obj = asConfigObject(config);
  const cards = extractGiftCards(obj);
  const code = normalizeGiftCardCode(card.code);
  const idx = cards.findIndex((c) => normalizeGiftCardCode(c.code) === code);
  const normalized = { ...card, code };
  if (idx >= 0) {
    cards[idx] = normalized;
  } else {
    cards.push(normalized);
  }
  return { ...obj, giftCards: cards };
}

export function activateGiftCardInConfig(
  config: unknown,
  rawCode: string,
  providerRef?: string | null,
): { nextConfig: Record<string, unknown>; card: SpaGiftCardRecord | null } {
  const obj = asConfigObject(config);
  const cards = extractGiftCards(obj);
  const code = normalizeGiftCardCode(rawCode);
  const idx = cards.findIndex((c) => normalizeGiftCardCode(c.code) === code);
  if (idx < 0) return { nextConfig: obj, card: null };
  const existing = cards[idx];
  if (existing.status === 'ACTIVE' || existing.status === 'REDEEMED') {
    return { nextConfig: obj, card: existing };
  }
  const updated: SpaGiftCardRecord = {
    ...existing,
    status: 'ACTIVE',
    remainingBalance: Number(existing.remainingBalance ?? existing.amount ?? 0),
    providerRef: providerRef ?? existing.providerRef ?? null,
    activatedAt: new Date().toISOString(),
  };
  cards[idx] = updated;
  return { nextConfig: { ...obj, giftCards: cards }, card: updated };
}

export function redeemGiftCardInConfig(
  config: unknown,
  rawCode: string,
  amountToApply: number,
  ref: string,
): {
  nextConfig: Record<string, unknown>;
  appliedAmount: number;
  remainingBalance: number;
  card: SpaGiftCardRecord | null;
} {
  const obj = asConfigObject(config);
  const cards = extractGiftCards(obj);
  const code = normalizeGiftCardCode(rawCode);
  const idx = cards.findIndex((c) => normalizeGiftCardCode(c.code) === code);
  if (idx < 0) {
    return { nextConfig: obj, appliedAmount: 0, remainingBalance: 0, card: null };
  }
  const existing = cards[idx];
  if (existing.status !== 'ACTIVE' || Number(existing.remainingBalance || 0) <= 0) {
    return { nextConfig: obj, appliedAmount: 0, remainingBalance: Number(existing.remainingBalance || 0), card: existing };
  }
  const currentBal = Math.max(0, Number(existing.remainingBalance || 0));
  const applied = Math.min(currentBal, Math.max(0, Math.round(amountToApply * 100) / 100));
  const remaining = Math.max(0, Math.round((currentBal - applied) * 100) / 100);
  const updated: SpaGiftCardRecord = {
    ...existing,
    remainingBalance: remaining,
    status: remaining <= 0.01 ? 'REDEEMED' : 'ACTIVE',
    redemptions: [
      ...(existing.redemptions ?? []),
      { amount: applied, ref, redeemedAt: new Date().toISOString() },
    ],
  };
  cards[idx] = updated;
  return {
    nextConfig: { ...obj, giftCards: cards },
    appliedAmount: applied,
    remainingBalance: remaining,
    card: updated,
  };
}
