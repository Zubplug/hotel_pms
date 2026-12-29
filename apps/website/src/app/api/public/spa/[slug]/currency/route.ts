import { NextRequest, NextResponse } from 'next/server';
import {
  SPA_CURRENCY_META,
  SPA_SUPPORTED_CURRENCIES,
  extractSpaMobileDispatchConfig,
  getLiveFxRates,
  resolveFlutterwaveCheckoutCurrency,
  type SpaCurrencyCode,
} from '@hotel-pms/types';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { hasPublicMobileDispatch } from '@/lib/spa-mobile-entitlements';

/**
 * Automatically detects the visitor's country from edge/proxy geo headers,
 * fetches live FX rates from the free ExchangeRate-API endpoint (auto-cached),
 * and returns the matching display & checkout currency for Flutterwave.
 * Falls back to USD when the visitor's country/currency is not supported by Flutterwave.
 */
const WORLD_COUNTRY_TO_CURRENCY: Record<string, string> = {
  AR: 'ARS', PK: 'PKR', BD: 'BDT', TR: 'TRY', PH: 'PHP', ID: 'IDR', VN: 'VND',
  TH: 'THB', MY: 'MYR', SG: 'SGD', NZ: 'NZD', HK: 'HKD', KR: 'KRW', TW: 'TWD',
  SA: 'SAR', QA: 'QAR', KW: 'KWD', BH: 'BHD', OM: 'OMR', IL: 'ILS', CL: 'CLP',
  CO: 'COP', PE: 'PEN', UY: 'UYU', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON',
  BG: 'BGN', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', UA: 'UAH', RS: 'RSD',
  DZ: 'DZD', TN: 'TND', AO: 'AOA', BW: 'BWP', MU: 'MUR', NA: 'NAD', ZW: 'ZWL',
  MZ: 'MZN', LK: 'LKR', NP: 'NPR', MM: 'MMK', KH: 'KHR', JO: 'JOD', LB: 'LBP',
};

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  try {
    const target = await resolvePublicSpaTarget(slug);
    if (!target) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }

    const mobileConfig = extractSpaMobileDispatchConfig(target.location.deliveryFeeConfig);
    const hasDispatch = await hasPublicMobileDispatch(target.organization.id, target.property.id);
    const baseCurrency = mobileConfig.baseCurrency || 'NGN';

    const detectedCountry =
      req.nextUrl.searchParams.get('country') ||
      req.headers.get('x-vercel-ip-country') ||
      req.headers.get('cf-ipcountry') ||
      req.headers.get('x-country-code') ||
      req.headers.get('x-geo-country') ||
      null;

    const normalizedCountry = detectedCountry ? detectedCountry.toUpperCase() : null;
    const requestedOverride = req.nextUrl.searchParams.get('currency')?.toUpperCase() || null;

    if (!hasDispatch || !mobileConfig.enableMultiCurrency) {
      return NextResponse.json({
        detectedCountry: normalizedCountry,
        enableMultiCurrency: false,
        baseCurrency,
        displayCurrency: baseCurrency,
        displayRateFromBase: 1,
        estimatedLocalCurrency: null,
        estimatedLocalRateFromBase: null,
        fxSource: 'IDENTITY',
        availableCurrencies: [
          {
            code: baseCurrency,
            symbol: SPA_CURRENCY_META[baseCurrency].symbol,
            name: SPA_CURRENCY_META[baseCurrency].name,
            rateFromBase: 1,
          },
        ],
      });
    }

    const { rates, source } = await getLiveFxRates(baseCurrency);
    const hasRate = (code: SpaCurrencyCode) => {
      if (code === baseCurrency) return true;
      const r = Number(rates[code]);
      return Number.isFinite(r) && r > 0;
    };

    const availableCurrencies = SPA_SUPPORTED_CURRENCIES.filter(hasRate).map((code) => ({
      code,
      symbol: SPA_CURRENCY_META[code].symbol,
      name: SPA_CURRENCY_META[code].name,
      rateFromBase: code === baseCurrency ? 1 : Number(rates[code]),
    }));

    const resolvedCandidate = resolveFlutterwaveCheckoutCurrency({
      requestedCurrency: requestedOverride,
      detectedCountry: normalizedCountry,
      baseCurrency,
    });
    const displayCurrency: SpaCurrencyCode = hasRate(resolvedCandidate)
      ? resolvedCandidate
      : hasRate('USD')
        ? 'USD'
        : baseCurrency;

    const localFromCountry = normalizedCountry ? WORLD_COUNTRY_TO_CURRENCY[normalizedCountry] : null;
    const localRate = localFromCountry ? Number(rates[localFromCountry]) : NaN;
    const showLocalEstimate =
      Boolean(localFromCountry) &&
      localFromCountry !== displayCurrency &&
      Number.isFinite(localRate) &&
      localRate > 0;

    return NextResponse.json({
      detectedCountry: normalizedCountry,
      enableMultiCurrency: true,
      baseCurrency,
      displayCurrency,
      displayRateFromBase: displayCurrency === baseCurrency ? 1 : Number(rates[displayCurrency] || 1),
      estimatedLocalCurrency: showLocalEstimate ? localFromCountry : null,
      estimatedLocalRateFromBase: showLocalEstimate ? localRate : null,
      fxSource: displayCurrency === baseCurrency ? 'IDENTITY' : source,
      availableCurrencies,
    });
  } catch {
    return NextResponse.json({ error: 'Unable to detect currency' }, { status: 500 });
  }
}
