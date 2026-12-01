import { describe, expect, it } from 'vitest';
import { createPropertyEnrollmentSecret, hashEnrollmentKey, parseEnrollmentKey } from './property-licensing-keys';
import { PropertyLicenseError, requireExistingTerminalLicense, requirePropertyLicense } from './property-licensing';

describe('property POS enrollment keys', () => {
  it('creates a parseable key and a deterministic hash', () => {
    const generated = createPropertyEnrollmentSecret();

    expect(generated.rawKey).toMatch(/^LC-PROP-[a-f0-9]{16}\.[A-Za-z0-9_-]{32,}$/);
    expect(parseEnrollmentKey(generated.rawKey)).toEqual({
      rawKey: generated.rawKey,
      keyId: generated.keyId,
    });
    expect(hashEnrollmentKey(generated.rawKey)).toBe(generated.keyHash);
  });

  it('rejects malformed or incomplete keys', () => {
    expect(parseEnrollmentKey('')).toBeNull();
    expect(parseEnrollmentKey('LC-PROP-not-a-key')).toBeNull();
    expect(parseEnrollmentKey('LC-PROP-0123456789abcdef.short')).toBeNull();
    expect(parseEnrollmentKey(null)).toBeNull();
  });

  it('requires an active or trialing subscription and a property-scoped PMS entitlement', async () => {
    const now = new Date('2026-12-01T12:00:00.000Z');
    const db = {
      property: {
        findUnique: async () => ({ id: 'property-1', organizationId: 'org-1', isActive: true }),
      },
      subscription: {
        findMany: async () => [{
          status: 'PAST_DUE',
          trialEndsAt: null,
          currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
        }],
      },
      entitlement: {
        findFirst: async () => ({
          propertyId: 'property-1',
          expiresAt: null,
        }),
      },
    };

    await expect(requirePropertyLicense(db, 'property-1', now)).rejects.toMatchObject({
      code: 'SUBSCRIPTION_EXPIRED',
      name: 'PropertyLicenseError',
    } satisfies Partial<PropertyLicenseError>);
  });

  it('does not use an organization-wide PMS entitlement for POS activation', async () => {
    const now = new Date('2026-12-01T12:00:00.000Z');
    const db = {
      property: {
        findUnique: async () => ({ id: 'property-1', organizationId: 'org-1', isActive: true }),
      },
      subscription: {
        findMany: async () => [{
          status: 'ACTIVE',
          trialEndsAt: null,
          currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
        }],
      },
      entitlement: {
        findFirst: async () => null,
      },
    };

    await expect(requirePropertyLicense(db, 'property-1', now)).rejects.toMatchObject({
      code: 'PROPERTY_PMS_ENTITLEMENT_MISSING',
      name: 'PropertyLicenseError',
    } satisfies Partial<PropertyLicenseError>);
  });

  it('accepts a legacy organization-wide PMS entitlement for an existing terminal only', async () => {
    const now = new Date('2026-12-01T12:00:00.000Z');
    const db = {
      property: {
        findUnique: async () => ({ id: 'property-1', organizationId: 'org-1', isActive: true }),
      },
      subscription: {
        findMany: async () => [{
          status: 'ACTIVE',
          trialEndsAt: null,
          currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
        }],
      },
      entitlement: {
        findFirst: async ({ where }: { where: { propertyId: string | null } }) => where.propertyId === 'property-1'
          ? null
          : { propertyId: null, expiresAt: new Date('2027-01-01T00:00:00.000Z') },
      },
    };

    await expect(requireExistingTerminalLicense(db, 'property-1', 'org-1', now)).resolves.toMatchObject({
      property: { id: 'property-1' },
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });
  });

  it('rejects an existing terminal when neither property nor organization PMS entitlement is active', async () => {
    const now = new Date('2026-12-01T12:00:00.000Z');
    const db = {
      property: {
        findUnique: async () => ({ id: 'property-1', organizationId: 'org-1', isActive: true }),
      },
      subscription: {
        findMany: async () => [{
          status: 'ACTIVE',
          trialEndsAt: null,
          currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
        }],
      },
      entitlement: {
        findFirst: async () => null,
      },
    };

    await expect(requireExistingTerminalLicense(db, 'property-1', 'org-1', now)).rejects.toMatchObject({
      code: 'PROPERTY_PMS_ENTITLEMENT_MISSING',
    } satisfies Partial<PropertyLicenseError>);
  });
});
