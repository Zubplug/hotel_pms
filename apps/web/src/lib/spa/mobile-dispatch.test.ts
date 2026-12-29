import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MOBILE_TRAVEL_BUFFER_MINUTES,
  extractSpaMobileDispatchConfig,
  extractSpaOperatingMode,
  resolveMobileTravelFee,
  resolveTravelBufferMinutes,
} from '@hotel-pms/types';
import {
  buildMapsNavigationUrl,
  generateArrivalPin,
  hashArrivalPin,
  isValidDispatchTransition,
  parseAppointmentDispatchNotes,
  redactDispatchForClient,
  serializeAppointmentDispatchNotes,
  verifyArrivalPin,
} from './mobile-dispatch';

describe('Mobile Spa dispatch helpers', () => {
  it('defaults operating mode to HYBRID, travel buffer to 45 minutes, and travel fee mode to ALL_INCLUSIVE', () => {
    expect(extractSpaOperatingMode(null)).toBe('HYBRID');
    expect(extractSpaOperatingMode({ operatingMode: 'MOBILE_ONLY' })).toBe('MOBILE_ONLY');
    const config = extractSpaMobileDispatchConfig(null);
    expect(config.defaultTravelBufferMinutes).toBe(DEFAULT_MOBILE_TRAVEL_BUFFER_MINUTES);
    expect(config.defaultTravelBufferMinutes).toBe(45);
    expect(config.requireArrivalPin).toBe(false);
    expect(config.coverageMode).toBe('ZONES');
    expect(config.travelFeeMode).toBe('ALL_INCLUSIVE');
    expect(config.flatCalloutFee).toBe(0);
  });

  it('resolves mobile travel fee accurately for ALL_INCLUSIVE, FLAT, and ZONE_BASED models', () => {
    expect(
      resolveMobileTravelFee({
        config: { mobileDispatch: { travelFeeMode: 'ALL_INCLUSIVE', flatCalloutFee: 5000 } },
        zone: { deliveryFee: 3000 },
        baseSurcharge: 2000,
      }),
    ).toBe(0);
    expect(
      resolveMobileTravelFee({
        config: { mobileDispatch: { travelFeeMode: 'FLAT', flatCalloutFee: 5000 } },
        zone: { deliveryFee: 3000 },
        baseSurcharge: 2000,
      }),
    ).toBe(5000);
    expect(
      resolveMobileTravelFee({
        config: { mobileDispatch: { travelFeeMode: 'ZONE_BASED', flatCalloutFee: 5000 } },
        zone: { deliveryFee: 3000 },
        baseSurcharge: 2000,
      }),
    ).toBe(5000);
  });

  it('prefers per-zone travel buffer override over default', () => {
    const config = { mobileDispatch: { defaultTravelBufferMinutes: 45, requireArrivalPin: true } };
    expect(resolveTravelBufferMinutes(config, { travelBufferMinutes: 75 })).toBe(75);
    expect(resolveTravelBufferMinutes(config, { travelBufferMinutes: null })).toBe(45);
    expect(resolveTravelBufferMinutes(config, null)).toBe(45);
  });

  it('enforces strict dispatch stage transitions SCHEDULED -> EN_ROUTE -> ARRIVED', () => {
    expect(isValidDispatchTransition('SCHEDULED', 'EN_ROUTE')).toBe(true);
    expect(isValidDispatchTransition('SCHEDULED', 'ARRIVED')).toBe(false);
    expect(isValidDispatchTransition('EN_ROUTE', 'ARRIVED')).toBe(true);
    expect(isValidDispatchTransition('ARRIVED', 'EN_ROUTE')).toBe(false);
  });

  it('hashes, verifies, and redacts arrival PIN safely inside appointment notes', () => {
    const pin = generateArrivalPin();
    expect(pin).toMatch(/^\d{6}$/);
    const appointmentId = 'appt-123';
    const hash = hashArrivalPin(pin, appointmentId);

    expect(verifyArrivalPin(pin, hash, appointmentId)).toBe(true);
    expect(verifyArrivalPin('000000', hash, appointmentId)).toBe(false);

    const savedNotes = serializeAppointmentDispatchNotes('Client prefers lavender oil', {
      stage: 'SCHEDULED',
      landmark: 'Opposite Fidelity Bank',
      requireArrivalPin: true,
      pinHash: hash,
      travelBufferMinutes: 45,
    });
    const parsed = parseAppointmentDispatchNotes(savedNotes);
    expect(parsed.cleanNotes).toBe('Client prefers lavender oil');
    expect(parsed.dispatch?.landmark).toBe('Opposite Fidelity Bank');
    expect(parsed.dispatch?.pinHash).toBe(hash);

    const redacted = redactDispatchForClient(parsed.dispatch);
    expect(redacted).not.toHaveProperty('pinHash');
    expect(redacted?.pinRequired).toBe(true);
    expect(redacted?.pinVerified).toBe(false);
  });

  it('builds a Google Maps navigation link from address and landmark', () => {
    expect(buildMapsNavigationUrl('12 Wuse II Street, Abuja', 'Near Banex Plaza')).toContain(
      'https://www.google.com/maps/search/?api=1&query=',
    );
    expect(buildMapsNavigationUrl(null, null)).toBeNull();
  });
});
