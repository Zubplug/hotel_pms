import { describe, expect, it } from 'vitest';
import {
  convertCurrencyAmount,
  detectCurrencyFromCountry,
  formatSpaMoney,
  resolveFlutterwaveCheckoutCurrency,
} from '@hotel-pms/types';
import { filterTherapistsByZone, therapistMatchesServiceZone } from './mobile-zone-matching';
import {
  buildPayoutPeriodKey,
  isTherapistAutoPayoutEligible,
  isWithinBankChangeCooldown,
  resolveTherapistPayoutMethod,
} from './mobile-payout-service';

describe('Mobile Spa zone matching & payout period keys', () => {
  it('restricts specialists with assignedZoneIds strictly to matching zones', () => {
    const abujaTherapist = { id: 't1', assignedZoneIds: ['kubwa', 'gwarinpa'], serviceCountry: 'Nigeria', serviceState: 'FCT' };
    const lagosTherapist = { id: 't2', assignedZoneIds: ['lekki', 'vi'], serviceCountry: 'Nigeria', serviceState: 'Lagos' };
    const flexTherapist = { id: 't3', assignedZoneIds: [], serviceCountry: 'Nigeria', serviceState: null };

    expect(therapistMatchesServiceZone(abujaTherapist, { zoneId: 'kubwa' })).toBe(true);
    expect(therapistMatchesServiceZone(abujaTherapist, { zoneId: 'lekki' })).toBe(false);
    expect(therapistMatchesServiceZone(abujaTherapist, { zoneId: null })).toBe(false);

    const matched = filterTherapistsByZone([abujaTherapist, lagosTherapist, flexTherapist], {
      zoneId: 'lekki',
      country: 'Nigeria',
      state: 'Lagos',
    });
    expect(matched.map((t) => t.id)).toEqual(['t2', 't3']);
  });

  it('prevents cross-country and cross-state assignment when serviceCountry/serviceState are set', () => {
    const ghanaTherapist = { id: 't-gh', assignedZoneIds: [], serviceCountry: 'Ghana', serviceState: 'Accra' };
    expect(therapistMatchesServiceZone(ghanaTherapist, { country: 'Nigeria', state: 'Lagos' })).toBe(false);
    expect(therapistMatchesServiceZone(ghanaTherapist, { country: 'Ghana', state: 'Accra' })).toBe(true);
    expect(therapistMatchesServiceZone(ghanaTherapist, { country: 'Ghana', state: 'Kumasi' })).toBe(false);
  });

  it('generates deterministic idempotent period keys for DAILY, WEEKLY, and MONTHLY schedules', () => {
    const date = new Date('2026-12-29T08:00:00.000Z');
    expect(buildPayoutPeriodKey('DAILY', date)).toBe('daily:2026-12-29');
    expect(buildPayoutPeriodKey('MONTHLY', date)).toBe('monthly:2026-12');
    expect(buildPayoutPeriodKey('WEEKLY', date)).toMatch(/^weekly:2026-W\d{2}$/);
  });

  it('restricts auto payouts strictly to Flutterwave-verified bank transfers', () => {
    expect(resolveTherapistPayoutMethod('058')).toBe('BANK_TRANSFER');
    expect(resolveTherapistPayoutMethod('CRYPTO')).toBe('CRYPTO');
    expect(resolveTherapistPayoutMethod('MOBILE_MONEY')).toBe('MOBILE_MONEY');
    expect(resolveTherapistPayoutMethod('CASH')).toBe('CASH');

    expect(
      isTherapistAutoPayoutEligible({
        bankCode: '058',
        bankAccountNumber: '0123456789',
        bankAccountName: 'Ada Lovelace',
        bankVerifiedAt: new Date(),
      }),
    ).toBe(true);
    expect(
      isTherapistAutoPayoutEligible({
        bankCode: 'CRYPTO',
        bankAccountNumber: 'T1234567890',
        bankAccountName: 'USDT TRC20',
        bankVerifiedAt: new Date(),
      }),
    ).toBe(false);
    expect(
      isTherapistAutoPayoutEligible({
        bankCode: '058',
        bankAccountNumber: '0123456789',
        bankAccountName: 'Ada Lovelace',
        bankVerifiedAt: null,
      }),
    ).toBe(false);
  });

  it('enforces bank-change cooldown window', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    expect(isWithinBankChangeCooldown('2026-12-29T06:00:00Z', 24, now)).toBe(true);
    expect(isWithinBankChangeCooldown('2026-12-27T06:00:00Z', 24, now)).toBe(false);
    expect(isWithinBankChangeCooldown('2026-12-29T11:55:00Z', 0, now)).toBe(false);
  });

  it('detects visitor currency and converts strictly using configured FX rates', () => {
    expect(detectCurrencyFromCountry('NG', 'USD')).toBe('NGN');
    expect(detectCurrencyFromCountry('Ghana', 'NGN')).toBe('GHS');
    expect(detectCurrencyFromCountry('GB', 'NGN')).toBe('GBP');
    expect(detectCurrencyFromCountry('ZZ', 'NGN')).toBe('NGN');

    const usd = convertCurrencyAmount({
      amount: 16000,
      fromCurrency: 'NGN',
      toCurrency: 'USD',
      baseCurrency: 'NGN',
      fxRates: { USD: 1600 },
    });
    expect(usd).toEqual({ amount: 10, currency: 'USD', converted: true });

    const missing = convertCurrencyAmount({
      amount: 16000,
      fromCurrency: 'NGN',
      toCurrency: 'GBP',
      baseCurrency: 'NGN',
      fxRates: { USD: 1600 },
    });
    expect(missing.converted).toBe(false);
    expect(missing.currency).toBe('NGN');

    expect(formatSpaMoney(15000, 'NGN')).toBe('₦15,000');
    expect(formatSpaMoney(10, 'USD')).toBe('$10.00');

    expect(resolveFlutterwaveCheckoutCurrency({ detectedCountry: 'NG', baseCurrency: 'NGN' })).toBe('NGN');
    expect(resolveFlutterwaveCheckoutCurrency({ detectedCountry: 'GH', baseCurrency: 'NGN' })).toBe('GHS');
    expect(resolveFlutterwaveCheckoutCurrency({ detectedCountry: 'ZZ', baseCurrency: 'NGN' })).toBe('USD');
    expect(resolveFlutterwaveCheckoutCurrency({ requestedCurrency: 'ARS', baseCurrency: 'NGN' })).toBe('USD');
    expect(resolveFlutterwaveCheckoutCurrency({ baseCurrency: 'NGN' })).toBe('NGN');
  });
});
