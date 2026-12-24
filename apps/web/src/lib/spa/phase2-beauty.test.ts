import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpaStepTimeline,
  computeSpaServiceSelectionPricing,
  selectSpaResourceRequirements,
  selectSpaStepsForSelection,
  spaStepTotalDurationMinutes,
} from '@hotel-pms/types';
import { selectBestCommissionRule, type CommissionRuleLike } from './commission-utils';
import {
  isSpaServiceEligibleForMembership,
  isSpaServiceEligibleForPackage,
} from './membership-utils';

const baseRule: CommissionRuleLike = {
  id: 'r',
  ruleType: 'PERCENTAGE',
  rate: 10,
  eligibleBasis: 'NET_SERVICE_ONLY',
  isActive: true,
};

test('Spa variant/add-on pricing: variant replaces base price and add-ons add price and time', () => {
  const pricing = computeSpaServiceSelectionPricing({
    basePrice: 10000,
    baseDurationMinutes: 60,
    baseBufferMinutes: 15,
    variant: { id: 'v1', name: 'Long hair', price: 15000, durationMinutes: 90, bufferMinutes: 15 },
    addons: [
      { id: 'a1', name: 'Treatment', price: 5000, durationMinutes: 20, bufferMinutes: 0 },
      { id: 'a2', name: 'Blow dry', price: 2000, durationMinutes: 10, bufferMinutes: 5 },
    ],
  });
  assert.equal(pricing.basePrice, 15000);
  assert.equal(pricing.addonsTotal, 7000);
  assert.equal(pricing.unitPrice, 22000);
  assert.equal(pricing.durationMinutes, 120);
  assert.equal(pricing.bufferMinutes, 20);
  assert.equal(pricing.addonCount, 2);
});

test('Spa variant pricing: 0 variant price falls back to parent service price, free services stay 0', () => {
  const paidWithZeroVariant = computeSpaServiceSelectionPricing({
    basePrice: 30000,
    baseDurationMinutes: 60,
    variant: { id: 'v0', name: '60', price: 0, durationMinutes: 60, bufferMinutes: 15 },
  });
  assert.equal(paidWithZeroVariant.basePrice, 30000);
  assert.equal(paidWithZeroVariant.unitPrice, 30000);

  const freeConsultation = computeSpaServiceSelectionPricing({
    basePrice: 0,
    baseDurationMinutes: 30,
    variant: { id: 'vf', name: 'Initial', price: 0, durationMinutes: 30, bufferMinutes: 0 },
  });
  assert.equal(freeConsultation.basePrice, 0);
  assert.equal(freeConsultation.unitPrice, 0);
});

test('Commission rules: old rules keep the same result', () => {
  const rules: CommissionRuleLike[] = [
    { ...baseRule, id: 'loc' },
    { ...baseRule, id: 'svc', spaServiceId: 'S1' },
    { ...baseRule, id: 'th', therapistId: 'T1' },
    { ...baseRule, id: 'th-svc', therapistId: 'T1', spaServiceId: 'S1' },
  ];
  const picked = selectBestCommissionRule(rules, { therapistId: 'T1', spaServiceId: 'S1' });
  assert.equal(picked?.id, 'th-svc');

  const therapistOnly = selectBestCommissionRule(
    rules.filter((r) => r.id !== 'th-svc'),
    { therapistId: 'T1', spaServiceId: 'S1' },
  );
  assert.equal(therapistOnly?.id, 'th');
});

test('Commission rules: new scopes follow variant > service > type > department > therapist', () => {
  const rules: CommissionRuleLike[] = [
    { ...baseRule, id: 'th', therapistId: 'T1' },
    { ...baseRule, id: 'dept', department: 'SALON' },
    { ...baseRule, id: 'type', serviceType: 'HAIR' },
    { ...baseRule, id: 'svc', spaServiceId: 'S1' },
    { ...baseRule, id: 'var', spaServiceId: 'S1', variantId: 'V1' },
  ];
  const target = {
    therapistId: 'T1',
    spaServiceId: 'S1',
    variantId: 'V1',
    serviceType: 'HAIR',
    department: 'SALON',
  };
  assert.equal(selectBestCommissionRule(rules, target)?.id, 'var');
  assert.equal(selectBestCommissionRule(rules.filter((r) => r.id !== 'var'), target)?.id, 'svc');
  assert.equal(
    selectBestCommissionRule(rules.filter((r) => !['var', 'svc'].includes(r.id)), target)?.id,
    'type',
  );
  assert.equal(
    selectBestCommissionRule(rules.filter((r) => ['dept', 'th'].includes(r.id)), target)?.id,
    'dept',
  );
});

test('Resource requirements: variant rows replace base rows and add-on rows follow selection', () => {
  const requirements = [
    { id: 'base', resourceKind: 'HAIR_CHAIR', variantId: null, addonId: null, quantity: 1, allowFallback: false },
    { id: 'long', resourceKind: 'HAIR_CHAIR', variantId: 'V-LONG', addonId: null, quantity: 1, allowFallback: false },
    { id: 'addon-wash', resourceKind: 'WASH_BASIN', variantId: null, addonId: 'A-WASH', quantity: 1, allowFallback: false },
    { id: 'other-variant', resourceKind: 'NAIL_STATION', variantId: 'V-SHORT', addonId: null, quantity: 1, allowFallback: false },
  ];
  const baseOnly = selectSpaResourceRequirements(requirements, { variantId: null, addonIds: [] });
  assert.deepEqual(baseOnly.map((req) => req.id), ['base']);

  const longWithAddon = selectSpaResourceRequirements(requirements, { variantId: 'V-LONG', addonIds: ['A-WASH'] });
  assert.deepEqual(longWithAddon.map((req) => req.id).sort(), ['addon-wash', 'long']);

  const shortNoAddon = selectSpaResourceRequirements(requirements, { variantId: 'V-SHORT', addonIds: [] });
  assert.deepEqual(shortNoAddon.map((req) => req.id).sort(), ['base', 'other-variant']);
});

test('Processing steps: variant steps replace base steps and timeline keeps total duration', () => {
  const steps = [
    { id: 'b1', name: 'Apply', durationMinutes: 30, holdsTherapist: true, holdsResource: true, variantId: null, sequence: 1 },
    { id: 'b2', name: 'Process', durationMinutes: 30, holdsTherapist: false, holdsResource: true, variantId: null, sequence: 2 },
    { id: 'v1', name: 'Long apply', durationMinutes: 45, holdsTherapist: true, holdsResource: true, variantId: 'V-LONG', sequence: 1 },
  ];
  assert.deepEqual(
    selectSpaStepsForSelection(steps, { variantId: null }).map((step) => step.id),
    ['b1', 'b2'],
  );
  assert.deepEqual(
    selectSpaStepsForSelection(steps, { variantId: 'V-LONG' }).map((step) => step.id),
    ['v1'],
  );
  assert.equal(spaStepTotalDurationMinutes(steps, { variantId: null }), 60);

  const timeline = buildSpaStepTimeline({
    steps,
    variantId: null,
    start: '2026-12-24T10:00:00.000Z',
    fallbackName: 'Hair Colour',
    fallbackDurationMinutes: 60,
  });
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].scheduledEnd, '2026-12-24T10:30:00.000Z');
  assert.equal(timeline[1].holdsTherapist, false);
  assert.equal(timeline[1].holdsResource, true);
  assert.equal(timeline[1].scheduledEnd, '2026-12-24T11:00:00.000Z');

  const fallback = buildSpaStepTimeline({
    steps: [],
    start: '2026-12-24T10:00:00.000Z',
    fallbackName: 'Massage',
    fallbackDurationMinutes: 60,
  });
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].holdsTherapist, true);
  assert.equal(fallback[0].durationMinutes, 60);
});

test('Membership eligibility: empty list allows all, restricted list checks service type and department', () => {
  assert.equal(isSpaServiceEligibleForMembership({ serviceType: 'HAIR' }, { eligibleServiceTypes: [] }), true);
  assert.equal(
    isSpaServiceEligibleForMembership({ serviceType: 'HAIR' }, { eligibleServiceTypes: ['HAIR'] }),
    true,
  );
  assert.equal(
    isSpaServiceEligibleForMembership({ serviceType: 'FACIAL' }, { eligibleServiceTypes: ['HAIR'] }),
    false,
  );
  // Department-level list: NAILS type default department covers other nail services.
  assert.equal(
    isSpaServiceEligibleForMembership(
      { serviceType: 'NAIL', department: 'NAILS' },
      { eligibleServiceTypes: ['NAIL'] },
    ),
    true,
  );
});

test('Package eligibility: variant and department scopes restrict redemption', () => {
  assert.equal(isSpaServiceEligibleForPackage({ serviceId: 'S1' }, [], null), true);
  assert.equal(isSpaServiceEligibleForPackage({ serviceId: 'S1' }, [], 'S2'), false);
  assert.equal(
    isSpaServiceEligibleForPackage(
      { serviceId: 'S1', variantId: 'V2' },
      [{ serviceId: 'S1', variantId: 'V1' }],
      null,
    ),
    false,
  );
  assert.equal(
    isSpaServiceEligibleForPackage(
      { serviceId: 'S1', serviceType: 'HAIR', department: 'SALON' },
      [{ department: 'SALON' }],
      null,
    ),
    true,
  );
});
