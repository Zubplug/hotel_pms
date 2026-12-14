import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCommissionAmount,
  computeTreatmentContribution,
  selectBestCommissionRule,
} from './commission-utils';

test('selectBestCommissionRule prioritizes therapist+service > therapist > service > location default', () => {
  const rules = [
    { id: 'loc', therapistId: null, spaServiceId: null, ruleType: 'PERCENTAGE', rate: 10, eligibleBasis: 'NET_SERVICE_ONLY' },
    { id: 'svc', therapistId: null, spaServiceId: 's1', ruleType: 'PERCENTAGE', rate: 15, eligibleBasis: 'NET_SERVICE_ONLY' },
    { id: 'th', therapistId: 't1', spaServiceId: null, ruleType: 'PERCENTAGE', rate: 20, eligibleBasis: 'NET_SERVICE_ONLY' },
    { id: 'exact', therapistId: 't1', spaServiceId: 's1', ruleType: 'PERCENTAGE', rate: 25, eligibleBasis: 'NET_SERVICE_ONLY' },
  ];

  assert.equal(selectBestCommissionRule(rules, { therapistId: 't1', spaServiceId: 's1' })?.id, 'exact');
  assert.equal(selectBestCommissionRule(rules, { therapistId: 't1', spaServiceId: 's2' })?.id, 'th');
  assert.equal(selectBestCommissionRule(rules, { therapistId: 't2', spaServiceId: 's1' })?.id, 'svc');
  assert.equal(selectBestCommissionRule(rules, { therapistId: 't2', spaServiceId: 's2' })?.id, 'loc');
});

test('computeCommissionAmount strips embedded VAT for NET_SERVICE_ONLY and handles fixed payouts', () => {
  const netPct = computeCommissionAmount({
    grossServicePrice: 35000,
    taxRate: 7.5,
    taxTreatment: 'STANDARD',
    rule: { id: 'r1', ruleType: 'PERCENTAGE', rate: 20, eligibleBasis: 'NET_SERVICE_ONLY' },
  });
  // 35000 / 1.075 = 32558.14 -> 20% = 6511.63
  assert.equal(netPct.eligibleRevenue, 32558.14);
  assert.equal(netPct.commissionAmount, 6511.63);

  const fixed = computeCommissionAmount({
    grossServicePrice: 35000,
    taxRate: 7.5,
    rule: { id: 'r2', ruleType: 'FIXED_AMOUNT', rate: 5000, eligibleBasis: 'GROSS_SERVICE' },
  });
  assert.equal(fixed.eligibleRevenue, 35000);
  assert.equal(fixed.commissionAmount, 5000);
});

test('computeTreatmentContribution calculates direct net margin cleanly', () => {
  assert.deepEqual(
    computeTreatmentContribution({ serviceRevenue: 35000, consumableCost: 2500, commissionCost: 7000 }),
    { serviceRevenue: 35000, directCost: 9500, netMargin: 25500, marginPercent: 72.86 },
  );
});
