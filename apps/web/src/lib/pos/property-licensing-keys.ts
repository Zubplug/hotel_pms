import { createHash, randomBytes, timingSafeEqual } from 'crypto';

export const ENROLLMENT_PREFIX = 'LC-PROP-';

export function createPropertyEnrollmentSecret() {
  const keyId = randomBytes(8).toString('hex');
  const secret = randomBytes(32).toString('base64url');
  const rawKey = `${ENROLLMENT_PREFIX}${keyId}.${secret}`;
  return { keyId, rawKey, keyHash: hashEnrollmentKey(rawKey) };
}

export function hashEnrollmentKey(rawKey: string) {
  return createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function parseEnrollmentKey(rawKey: unknown) {
  if (typeof rawKey !== 'string') return null;
  const value = rawKey.trim();
  const match = /^LC-PROP-([a-f0-9]{16})\.([A-Za-z0-9_-]{32,})$/i.exec(value);
  return match ? { rawKey: value, keyId: match[1] } : null;
}

export function enrollmentKeyMatches(expectedHash: string, rawKey: string) {
  const actual = Buffer.from(hashEnrollmentKey(rawKey), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
