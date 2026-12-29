import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateSpaPointsEarned,
  calculateSpaPointsRedemption,
  resolveLoyaltyTier,
  SPA_LOYALTY_TIERS,
} from '../src/spa-loyalty';

test('resolveLoyaltyTier resolves tier multipliers and progression thresholds', () => {
  assert.equal(SPA_LOYALTY_TIERS.length, 4);

  const bronze = resolveLoyaltyTier(0);
  assert.equal(bronze.name, 'BRONZE');
  assert.equal(bronze.multiplier, 1.0);
  assert.equal(bronze.nextTier, 'SILVER');
  assert.equal(bronze.pointsToNextTier, 1000);

  const silver = resolveLoyaltyTier(1250);
  assert.equal(silver.name, 'SILVER');
  assert.equal(silver.multiplier, 1.25);
  assert.equal(silver.nextTier, 'GOLD');
  assert.equal(silver.pointsToNextTier, 3750);

  const gold = resolveLoyaltyTier(5000);
  assert.equal(gold.name, 'GOLD');
  assert.equal(gold.multiplier, 1.5);
  assert.equal(gold.nextTier, 'PLATINUM');

  const plat = resolveLoyaltyTier(16000);
  assert.equal(plat.name, 'PLATINUM');
  assert.equal(plat.multiplier, 2.0);
  assert.equal(plat.nextTier, null);
  assert.equal(plat.pointsToNextTier, 0);
});

test('calculateSpaPointsRedemption reduces bill on partial points and keeps surplus on 100% payoff', () => {
  const program = {
    isEnabled: true,
    nairaPerPoint: 10,
    minRedeemPoints: 50,
    maxRedeemPercentOfBill: 100,
  };

  // Partial reduction: ₦35,000 bill, customer has 1,000 pts (worth ₦10,000) -> pays ₦25,000 remainder
  const partial = calculateSpaPointsRedemption({
    billTotal: 35000,
    pointsBalance: 1000,
    program,
  });
  assert.equal(partial.eligible, true);
  assert.equal(partial.pointsUsed, 1000);
  assert.equal(partial.discountAmount, 10000);
  assert.equal(partial.remainingPayable, 25000);

  // Full 100% coverage with surplus preserved: ₦35,000 bill, wallet has 5,000 pts (₦50,000) -> deducts 3,500 pts, 1,500 remain
  const fullCover = calculateSpaPointsRedemption({
    billTotal: 35000,
    pointsBalance: 5000,
    program,
  });
  assert.equal(fullCover.eligible, true);
  assert.equal(fullCover.pointsUsed, 3500);
  assert.equal(fullCover.discountAmount, 35000);
  assert.equal(fullCover.remainingPayable, 0);

  // Custom partial selection: customer chooses to use only 500 pts out of 5,000 pts
  const custom = calculateSpaPointsRedemption({
    billTotal: 35000,
    pointsBalance: 5000,
    requestedPoints: 500,
    program,
  });
  assert.equal(custom.pointsUsed, 500);
  assert.equal(custom.discountAmount, 5000);
  assert.equal(custom.remainingPayable, 30000);
});

test('calculateSpaPointsRedemption enforces minimum threshold and max % of bill cap', () => {
  const capped = calculateSpaPointsRedemption({
    billTotal: 20000,
    pointsBalance: 5000,
    program: {
      isEnabled: true,
      nairaPerPoint: 10,
      minRedeemPoints: 50,
      maxRedeemPercentOfBill: 50,
    },
  });
  assert.equal(capped.discountAmount, 10000);
  assert.equal(capped.pointsUsed, 1000);
  assert.equal(capped.remainingPayable, 10000);

  const belowMin = calculateSpaPointsRedemption({
    billTotal: 10000,
    pointsBalance: 40,
    program: {
      isEnabled: true,
      nairaPerPoint: 10,
      minRedeemPoints: 50,
      maxRedeemPercentOfBill: 100,
    },
  });
  assert.equal(belowMin.eligible, false);
  assert.equal(belowMin.pointsUsed, 0);
  assert.equal(belowMin.remainingPayable, 10000);
});

test('calculateSpaPointsEarned awards tier-scaled points strictly on eligible paid Naira', () => {
  const baseEarn = calculateSpaPointsEarned({
    eligibleNetPaid: 25000,
    lifetimePointsEarned: 0,
    program: { isEnabled: true, earnCurrencyUnit: 1000, earnPointsPerUnit: 10 },
  });
  assert.equal(baseEarn.tierName, 'BRONZE');
  assert.equal(baseEarn.pointsEarned, 250);

  const goldEarn = calculateSpaPointsEarned({
    eligibleNetPaid: 25000,
    lifetimePointsEarned: 6000,
    program: { isEnabled: true, earnCurrencyUnit: 1000, earnPointsPerUnit: 10 },
  });
  assert.equal(goldEarn.tierName, 'GOLD');
  assert.equal(goldEarn.pointsEarned, 375);

  // Zero earned when bill was covered 100% by points (remainingPayable = 0)
  const zeroCash = calculateSpaPointsEarned({
    eligibleNetPaid: 0,
    lifetimePointsEarned: 6000,
    program: { isEnabled: true, earnCurrencyUnit: 1000, earnPointsPerUnit: 10 },
  });
  assert.equal(zeroCash.pointsEarned, 0);
});

test('calculateSpaPointsEarned enforces minEarnSpend, per-item overrides, FEE exclusion, and order cap', () => {
  const program = { isEnabled: true, earnCurrencyUnit: 1000, earnPointsPerUnit: 2 };

  // ₦200 order below ₦5,000 minimum earns 0 points
  const tinyOrder = calculateSpaPointsEarned({
    eligibleNetPaid: 200,
    lifetimePointsEarned: 0,
    program,
    minEarnSpend: 5000,
  });
  assert.equal(tinyOrder.pointsEarned, 0);

  // Per-item rules: FIXED (40 * 2 = 80), MULTIPLIER (10k/1k*2*2 = 40), EXCLUDED (0), FEE (0)
  const mixed = calculateSpaPointsEarned({
    eligibleNetPaid: 45000,
    lifetimePointsEarned: 0,
    program,
    minEarnSpend: 5000,
    maxPointsPerOrder: 100,
    itemRules: {
      'svc-massage': { mode: 'FIXED', value: 40 },
      'svc-vip': { mode: 'MULTIPLIER', value: 2 },
      'prod-clearance': { mode: 'EXCLUDED' },
    },
    items: [
      { id: 'svc-massage', kind: 'SERVICE', netPaid: 20000, quantity: 2 },
      { id: 'svc-vip', kind: 'SERVICE', netPaid: 10000, quantity: 1 },
      { id: 'prod-clearance', kind: 'RETAIL', netPaid: 15000, quantity: 1 },
      { id: 'travel-fee', kind: 'FEE', netPaid: 8500, quantity: 1 },
    ],
  });
  // 80 + 40 = 120 capped to 100
  assert.equal(mixed.pointsEarned, 100);
});
