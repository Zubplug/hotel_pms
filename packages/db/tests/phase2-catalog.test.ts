import assert from 'node:assert/strict';
import test from 'node:test';
import { phase2Plans, phase2Prices, phase2Products, PHASE2_CATALOG_VERSION } from '../prisma/catalog-phase2';
import { addOnPrices, catalogProducts } from '../prisma/catalog';

test('Phase 2 uses new versioned codes and preserves legacy catalog identity', () => {
  assert.equal(PHASE2_CATALOG_VERSION, 5);
  assert.ok(phase2Plans.every((plan) => plan.code.endsWith('_LAUNCH_2026')));
  assert.ok(phase2Products.every((product) => product.metadata.launchCatalog === true));
  assert.equal(phase2Plans.find((plan) => plan.name === 'Professional')?.metadata.maxTerminals, 8);
});

test('Phase 2 prices preserve the approved annual ten-month equivalent', () => {
  for (const code of ['PLAN_STARTER_LAUNCH_2026', 'PLAN_PROFESSIONAL_LAUNCH_2026', 'PLAN_BUSINESS_LAUNCH_2026']) {
    const month = phase2Prices.find((price) => price.productCode === code && price.interval === 'month')!;
    const year = phase2Prices.find((price) => price.productCode === code && price.interval === 'year')!;
    assert.equal(year.amount, month.amount * 10);
  }
});

test('unfinished standalone add-ons are not added by the Phase 2 catalog', () => {
  assert.equal(phase2Products.some((product) => ['CHANNEL_MANAGER', 'SMARTCALL', 'ADVANCED_HR'].some((name) => product.code.includes(name))), false);
});

test('core hotel operations are included in every launch plan and paid services remain optional', () => {
  for (const plan of phase2Plans) {
    assert.ok(Array.isArray(plan.metadata.includedCore));
    assert.ok(plan.products.some((item) => item.code === 'MODULE_PMS' && item.required));
    assert.ok(plan.products.some((item) => item.code === 'MODULE_OPERATIONS' && item.required));
  }
  for (const product of phase2Products.filter((item) => item.code.startsWith('SERVICE_'))) {
    assert.equal(product.metadata.requiresApproval, true);
    assert.equal(product.metadata.sellable, true);
  }
});

test('verified public add-ons are available for launch commerce', () => {
  const bookingEngine = catalogProducts.find((product) => product.code === 'ADDON_BOOKING_ENGINE');
  const customDomain = catalogProducts.find((product) => product.code === 'ADDON_CUSTOM_DOMAIN');
  assert.equal(bookingEngine?.metadata.sellable, true);
  assert.equal(customDomain?.metadata.sellable, true);
  assert.equal(customDomain?.metadata.requiresApproval, true);
});

test('every legacy product marked sellable has a defined price source', () => {
  const pricedCodes = new Set([
    ...addOnPrices.map((price) => price.code),
    'ADDON_CUSTOM_WEBSITE_API',
    'ADDON_CUSTOM_WEBSITE_PMS',
    'ADDON_REACH',
  ]);
  for (const product of catalogProducts.filter((item) => item.metadata.sellable === true)) {
    assert.ok(pricedCodes.has(product.code), `Missing price source for ${product.code}`);
  }
});
