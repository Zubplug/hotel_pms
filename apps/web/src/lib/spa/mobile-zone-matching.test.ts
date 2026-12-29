import { describe, expect, it } from 'vitest';
import { filterTherapistsByZone, therapistMatchesServiceZone } from './mobile-zone-matching';
import { buildPayoutPeriodKey } from './mobile-payout-service';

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
});
