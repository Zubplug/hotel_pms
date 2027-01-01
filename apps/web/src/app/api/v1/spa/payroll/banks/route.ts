import { NextRequest, NextResponse } from 'next/server';
import { getFlutterwaveBanks } from '@hotel-pms/db';
import { authorizeSpaApi } from '@/lib/spa/api-auth';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { getFlutterwaveSecretKeyForProperty } from '@/lib/spa/mobile-payout-service';

type BankItem = { code: string; name: string };

const FALLBACK_BANKS: BankItem[] = [
  { code: '044', name: 'Access Bank' },
  { code: '063', name: 'Access Bank (Diamond)' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank (FCMB)' },
  { code: '058', name: 'Guaranty Trust Bank (GTBank)' },
  { code: '030', name: 'Heritage Bank' },
  { code: '301', name: 'Jaiz Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '50211', name: 'Kuda Bank' },
  { code: '50515', name: 'Moniepoint MFB' },
  { code: '999992', name: 'OPay' },
  { code: '999991', name: 'PalmPay' },
  { code: '076', name: 'Polaris Bank' },
  { code: '101', name: 'Providus Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa (UBA)' },
  { code: '215', name: 'Unity Bank' },
  { code: '035', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];

// Cache live Flutterwave bank lists per property for 6 hours to keep modals fast.
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const bankCache = new Map<string, { banks: BankItem[]; expiresAt: number }>();

async function resolvePropertyId(req: NextRequest): Promise<{ propertyId: string } | { error: NextResponse }> {
  const requestedPropertyId = req.nextUrl.searchParams.get('propertyId');
  const spaAuth = await authorizeSpaApi({
    propertyId: requestedPropertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.commissions', action: 'view' },
  });
  if (!('error' in spaAuth) && spaAuth.ctx.propertyId) {
    return { propertyId: spaAuth.ctx.propertyId };
  }

  const thAuth = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.profile', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if (!('error' in thAuth) && thAuth.ctx.propertyId) {
    return { propertyId: thAuth.ctx.propertyId };
  }

  return {
    error:
      'error' in spaAuth && spaAuth.error
        ? spaAuth.error
        : NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
  };
}

export async function GET(req: NextRequest) {
  const auth = await resolvePropertyId(req);
  if ('error' in auth) return auth.error;

  const { propertyId } = auth;
  const cached = bankCache.get(propertyId);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({
      source: 'flutterwave',
      flutterwaveConfigured: true,
      banks: cached.banks,
    });
  }

  const secretKey = await getFlutterwaveSecretKeyForProperty(propertyId);
  if (!secretKey) {
    return NextResponse.json({
      source: 'fallback',
      flutterwaveConfigured: false,
      banks: FALLBACK_BANKS,
      warning: 'Flutterwave is not configured for this property. Showing default Nigerian bank list.',
    });
  }

  try {
    const rawBanks = await getFlutterwaveBanks(secretKey);
    const seen = new Set<string>();
    const banks: BankItem[] = [];
    for (const b of rawBanks || []) {
      const code = String(b?.code ?? '').trim();
      const name = String(b?.name ?? '').trim();
      if (!code || !name || seen.has(code)) continue;
      seen.add(code);
      banks.push({ code, name });
    }
    banks.sort((a, b) => a.name.localeCompare(b.name));

    if (banks.length > 0) {
      bankCache.set(propertyId, { banks, expiresAt: Date.now() + CACHE_TTL_MS });
      return NextResponse.json({
        source: 'flutterwave',
        flutterwaveConfigured: true,
        banks,
      });
    }
  } catch (err) {
    return NextResponse.json({
      source: 'fallback',
      flutterwaveConfigured: true,
      banks: FALLBACK_BANKS,
      warning:
        err instanceof Error
          ? `Could not load live Flutterwave bank list: ${err.message}`
          : 'Could not load live Flutterwave bank list.',
    });
  }

  return NextResponse.json({
    source: 'fallback',
    flutterwaveConfigured: true,
    banks: FALLBACK_BANKS,
    warning: 'Flutterwave returned an empty bank list. Showing fallback list.',
  });
}
