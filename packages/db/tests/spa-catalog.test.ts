import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogProducts } from '../prisma/catalog';
import { phase2Products } from '../prisma/catalog-phase2';
import { SPA_CATALOG_VERSION, spaPlans, spaPrices, spaProducts } from '../prisma/catalog-spa';
import { isSpaAddOnCode, isSpaPlanCode, SPA_ADDON_CODES, SPA_MODULE_CODES, SPA_PLAN_CODES } from '../src/spa-billing';

test('Spa catalog codes are unique and isolated from legacy and Phase 2 hotel products', () => {
  const existingCodes = new Set([
    ...catalogProducts.map((p) => p.code),
    ...phase2Products.map((p) => p.code),
  ]);
  for (const product of spaProducts) {
    assert.equal(existingCodes.has(product.code), false, `Collision on ${product.code}`);
  }
  assert.equal(SPA_CATALOG_VERSION, 1);
});

test('All non-enterprise Spa plans and Hotel Spa add-ons follow 10x annual pricing', () => {
  const billableProducts = spaProducts.filter(
    (p) => (p.metadata.family === 'PLAN' || p.metadata.family === 'SPA_ADDON') && p.metadata.customPricing !== true,
  );
  for (const product of billableProducts) {
    const monthly = spaPrices.find((p) => p.productCode === product.code && p.interval === 'month');
    const annual = spaPrices.find((p) => p.productCode === product.code && p.interval === 'year');
    assert.ok(monthly && monthly.amount > 0, `Missing monthly price for ${product.code}`);
    assert.ok(annual && annual.amount === monthly.amount * 10, `Annual must equal 10x monthly for ${product.code}`);
  }
});

test('Spa plans expose expected capacity limits and required capability modules', () => {
  const codes = spaPlans.map((p) => p.code);
  for (const expected of SPA_PLAN_CODES) {
    assert.ok(codes.includes(expected), `Missing Spa plan ${expected}`);
  }
  const starter = spaPlans.find((p) => p.code === 'SPA_STARTER_2026')!;
  assert.equal(starter.metadata.maxTherapists, 3);
  assert.equal(starter.metadata.maxTreatmentRooms, 2);

  const pro = spaPlans.find((p) => p.code === 'SPA_PROFESSIONAL_2026')!;
  const proProductCodes = pro.products.map((p) => p.code);
  assert.ok(proProductCodes.includes('MODULE_SPA_CORE'));
  assert.ok(proProductCodes.includes('MODULE_SPA_PACKAGES'));
  assert.ok(proProductCodes.includes('MODULE_SPA_COMMISSIONS'));
});

test('Hotel Spa add-ons reference valid module codes and helpers classify Spa SKUs', () => {
  const moduleSet = new Set<string>(SPA_MODULE_CODES);
  for (const code of SPA_ADDON_CODES) {
    const product = spaProducts.find((p) => p.code === code);
    assert.ok(product, `Missing add-on ${code}`);
    assert.equal(isSpaAddOnCode(code), true);
    const included = product.metadata.includedModules as string[];
    assert.ok(Array.isArray(included) && included.includes('MODULE_SPA_CORE'));
    for (const mod of included) {
      assert.ok(moduleSet.has(mod), `Unknown module ${mod} in ${code}`);
    }
  }
  assert.equal(isSpaPlanCode('SPA_PROFESSIONAL_2026'), true);
  assert.equal(isSpaPlanCode('PROFESSIONAL_LAUNCH_2026'), false);
});
