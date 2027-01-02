import prisma from '@hotel-pms/db';
import { decryptPaymentCredential } from '@/lib/payment-providers/credentials';

export type GatewayBalanceEntry = {
  provider: 'FLUTTERWAVE' | 'PAYSTACK';
  label: string;
  target: string;
  currency: string;
  availableBalance: number | null;
  ledgerBalance: number | null;
  pendingSettlement: number | null;
  error: string | null;
};

export type GatewayBalancesResult = {
  configured: boolean;
  cached: boolean;
  fetchedAt: string;
  accounts: GatewayBalanceEntry[];
};

const CACHE_TTL_MS = 3 * 60_000; // 3 minutes
const REQUEST_TIMEOUT_MS = 8_000;

const balanceCache = new Map<string, { expiresAt: number; result: GatewayBalancesResult }>();

async function fetchFlutterwaveBalance(params: {
  secretKey: string;
  currency: string;
  target: string;
}): Promise<GatewayBalanceEntry> {
  const currency = (params.currency || 'NGN').toUpperCase();
  const base: GatewayBalanceEntry = {
    provider: 'FLUTTERWAVE',
    label: params.target === 'PAYROLL' ? 'Flutterwave (Payroll)' : 'Flutterwave',
    target: params.target,
    currency,
    availableBalance: null,
    ledgerBalance: null,
    pendingSettlement: null,
    error: null,
  };

  try {
    const res = await fetch(`https://api.flutterwave.com/v3/balances/${encodeURIComponent(currency)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.secretKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || json?.status !== 'success' || !json?.data) {
      return {
        ...base,
        error: 'Balance temporarily unavailable',
      };
    }

    const available = Number(json.data.available_balance ?? 0);
    const rawLedger = Number(json.data.ledger_balance ?? 0);
    const ledger = Math.max(available, Number.isFinite(rawLedger) ? rawLedger : 0);
    const pending = Math.max(0, ledger - available);

    return {
      ...base,
      availableBalance: Number.isFinite(available) ? Math.round(available * 100) / 100 : null,
      ledgerBalance: Number.isFinite(ledger) ? Math.round(ledger * 100) / 100 : null,
      pendingSettlement: Number.isFinite(pending) ? Math.round(pending * 100) / 100 : null,
    };
  } catch {
    return {
      ...base,
      error: 'Unable to reach Flutterwave right now',
    };
  }
}

async function fetchPaystackBalance(params: {
  secretKey: string;
  currency: string;
  target: string;
}): Promise<GatewayBalanceEntry> {
  const currency = (params.currency || 'NGN').toUpperCase();
  const base: GatewayBalanceEntry = {
    provider: 'PAYSTACK',
    label: 'Paystack',
    target: params.target,
    currency,
    availableBalance: null,
    ledgerBalance: null,
    pendingSettlement: null,
    error: null,
  };

  try {
    const headers = {
      Authorization: `Bearer ${params.secretKey}`,
      'Content-Type': 'application/json',
    };

    const [balRes, settleRes] = await Promise.allSettled([
      fetch('https://api.paystack.co/balance', {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: 'no-store',
      }),
      fetch('https://api.paystack.co/settlement?perPage=25', {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: 'no-store',
      }),
    ]);

    if (balRes.status !== 'fulfilled' || !balRes.value.ok) {
      return {
        ...base,
        error: 'Balance temporarily unavailable',
      };
    }

    const balJson = await balRes.value.json().catch(() => null);
    if (!balJson?.status || !Array.isArray(balJson?.data)) {
      return {
        ...base,
        error: 'Balance temporarily unavailable',
      };
    }

    const match =
      balJson.data.find((entry: any) => String(entry?.currency || '').toUpperCase() === currency) ||
      balJson.data[0];
    const availableKobo = Number(match?.balance ?? 0);
    const available = Number.isFinite(availableKobo) ? Math.round((availableKobo / 100) * 100) / 100 : null;

    let pendingSettlement: number | null = 0;
    if (settleRes.status === 'fulfilled' && settleRes.value.ok) {
      const settleJson = await settleRes.value.json().catch(() => null);
      if (settleJson?.status && Array.isArray(settleJson?.data)) {
        const pendingKobo = settleJson.data
          .filter((s: any) => {
            const st = String(s?.status || '').toLowerCase();
            return st === 'pending' || st === 'processing';
          })
          .reduce((sum: number, s: any) => sum + Number(s?.total_amount ?? s?.net_amount ?? 0), 0);
        pendingSettlement = Number.isFinite(pendingKobo) ? Math.round((pendingKobo / 100) * 100) / 100 : 0;
      }
    }

    const ledger = available != null && pendingSettlement != null ? Math.round((available + pendingSettlement) * 100) / 100 : available;

    return {
      ...base,
      availableBalance: available,
      ledgerBalance: ledger,
      pendingSettlement,
    };
  } catch {
    return {
      ...base,
      error: 'Unable to reach Paystack right now',
    };
  }
}

/**
 * Fetches live available & pending settlement balances ONLY for gateways where
 * the property itself has a CUSTOMER mode secret key configured (never platform keys).
 * Cached in-memory for 3 minutes per property.
 */
export async function getPropertyGatewayBalances(params: {
  organizationId: string;
  propertyId: string;
  forceRefresh?: boolean;
}): Promise<GatewayBalancesResult> {
  const cacheKey = `${params.propertyId}`;
  if (!params.forceRefresh) {
    const cached = balanceCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.result, cached: true };
    }
  }

  const accounts = await prisma.bookingPaymentAccount.findMany({
    where: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      mode: 'CUSTOMER',
      isActive: true,
      provider: { in: ['FLUTTERWAVE', 'PAYSTACK'] },
      OR: [
        { secretCiphertext: { not: null } },
        { secretRef: { not: null } },
      ],
    },
    select: {
      id: true,
      provider: true,
      target: true,
      currency: true,
      secretCiphertext: true,
      secretRef: true,
    },
    orderBy: [{ updatedAt: 'desc' }],
  });

  // Deduplicate by provider+target (keep newest) and decrypt/resolve safely
  const seen = new Set<string>();
  const resolved: Array<{ provider: 'FLUTTERWAVE' | 'PAYSTACK'; target: string; currency: string; secretKey: string }> = [];

  for (const acc of accounts) {
    const provider = String(acc.provider || '').toUpperCase();
    if (provider !== 'FLUTTERWAVE' && provider !== 'PAYSTACK') continue;
    const dedupeKey = `${provider}:${acc.target || 'BOOKING_ENGINE'}`;
    if (seen.has(dedupeKey)) continue;
    try {
      let secretKey: string | null = null;
      if (acc.secretCiphertext) {
        secretKey = decryptPaymentCredential(acc.secretCiphertext);
      } else if (acc.secretRef?.trim()) {
        const refName = acc.secretRef.trim();
        if (/^[A-Z][A-Z0-9_]*$/.test(refName)) {
          secretKey = process.env[refName] || null;
        }
      }
      if (!secretKey) continue;
      seen.add(dedupeKey);
      resolved.push({
        provider,
        target: acc.target || 'BOOKING_ENGINE',
        currency: acc.currency || 'NGN',
        secretKey,
      });
    } catch {
      // Skip accounts whose secret cannot be decrypted
    }
  }

  // If the same provider has identical keys across BOOKING_ENGINE and PAYROLL, avoid duplicate cards
  const uniqueBySecret = new Map<string, (typeof resolved)[number]>();
  for (const item of resolved) {
    const key = `${item.provider}:${item.secretKey.slice(-10)}`;
    if (!uniqueBySecret.has(key)) {
      uniqueBySecret.set(key, item);
    }
  }

  const toQuery = Array.from(uniqueBySecret.values());
  if (toQuery.length === 0) {
    const empty: GatewayBalancesResult = {
      configured: false,
      cached: false,
      fetchedAt: new Date().toISOString(),
      accounts: [],
    };
    balanceCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result: empty });
    return empty;
  }

  const entries = await Promise.all(
    toQuery.map((item) =>
      item.provider === 'FLUTTERWAVE'
        ? fetchFlutterwaveBalance(item)
        : fetchPaystackBalance(item),
    ),
  );

  const result: GatewayBalancesResult = {
    configured: entries.length > 0,
    cached: false,
    fetchedAt: new Date().toISOString(),
    accounts: entries,
  };
  balanceCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
  return result;
}
