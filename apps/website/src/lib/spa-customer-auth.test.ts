import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCustomerSessionToken,
  createOtpChallengeToken,
  verifyCustomerSessionToken,
  verifyOtpChallengeToken,
} from './spa-customer-auth';

test('OTP challenge tokens validate exact email, tenant property, code, and expiry', () => {
  const now = 1_765_000_000_000;
  const { token } = createOtpChallengeToken({
    email: 'Guest@Example.com',
    organizationId: 'org-1',
    propertyId: 'prop-1',
    code: '482913',
    nowMs: now,
  });

  assert.equal(
    verifyOtpChallengeToken({
      token,
      email: 'guest@example.com',
      organizationId: 'org-1',
      propertyId: 'prop-1',
      code: '482913',
      nowMs: now + 60_000,
    }),
    true,
  );

  // Wrong code
  assert.equal(
    verifyOtpChallengeToken({
      token,
      email: 'guest@example.com',
      organizationId: 'org-1',
      propertyId: 'prop-1',
      code: '000000',
      nowMs: now + 60_000,
    }),
    false,
  );

  // Cross-property isolation
  assert.equal(
    verifyOtpChallengeToken({
      token,
      email: 'guest@example.com',
      organizationId: 'org-1',
      propertyId: 'prop-other',
      code: '482913',
      nowMs: now + 60_000,
    }),
    false,
  );

  // Expired after 10 minutes
  assert.equal(
    verifyOtpChallengeToken({
      token,
      email: 'guest@example.com',
      organizationId: 'org-1',
      propertyId: 'prop-1',
      code: '482913',
      nowMs: now + 11 * 60_000,
    }),
    false,
  );
});

test('Customer session tokens isolate tenant property and reject expired cookies', () => {
  const now = 1_765_000_000_000;
  const { token } = createCustomerSessionToken({
    email: 'Amaka@Example.com',
    organizationId: 'org-spa',
    propertyId: 'prop-spa',
    nowMs: now,
  });

  const valid = verifyCustomerSessionToken(token, 'org-spa', 'prop-spa', now + 3_600_000);
  assert.equal(valid?.email, 'amaka@example.com');

  assert.equal(verifyCustomerSessionToken(token, 'org-spa', 'prop-other', now + 3_600_000), null);
  assert.equal(verifyCustomerSessionToken(token, 'org-spa', 'prop-spa', now + 31 * 24 * 60 * 60_000), null);
});
