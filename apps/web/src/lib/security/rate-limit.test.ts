import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { checkRateLimit, resetRateLimitsForTests } from './rate-limit';

beforeEach(() => resetRateLimitsForTests());

test('blocks after limit and recovers after the window', () => {
  for (let i = 0; i < 3; i++) assert.equal(checkRateLimit('k', 3, 1000, 0).allowed, true);
  const blocked = checkRateLimit('k', 3, 1000, 10);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(checkRateLimit('k', 3, 1000, 1001).allowed, true);
});

test('keys are independent', () => {
  checkRateLimit('a', 1, 1000, 0);
  assert.equal(checkRateLimit('a', 1, 1000, 1).allowed, false);
  assert.equal(checkRateLimit('b', 1, 1000, 1).allowed, true);
});
