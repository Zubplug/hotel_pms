import assert from 'node:assert/strict';
import test from 'node:test';
import { SPA_DEPARTMENTS, SPA_SERVICE_TYPES } from '@hotel-pms/types';
import { STARTER_PACKS, STARTER_PACK_BY_KEY, STARTER_PRESETS, buildRetailItemCode } from './starter-catalog';

test('starter catalog has unique keys, codes, and valid departments/service types', () => {
  const validDepts = new Set<string>(SPA_DEPARTMENTS);
  const validTypes = new Set<string>(SPA_SERVICE_TYPES);
  const serviceCodes = new Set<string>();
  const addonCodes = new Set<string>();
  const retailSkus = new Set<string>();

  for (const pack of STARTER_PACKS) {
    assert.ok(pack.key && pack.label);
    for (const svc of pack.services) {
      assert.equal(serviceCodes.has(svc.code), false, `duplicate service code ${svc.code}`);
      serviceCodes.add(svc.code);
      assert.ok(validDepts.has(svc.department), `invalid department ${svc.department}`);
      assert.ok(validTypes.has(svc.serviceType), `invalid serviceType ${svc.serviceType}`);
      assert.ok(validTypes.has(svc.treatmentType), `invalid treatmentType ${svc.treatmentType}`);
      assert.ok(svc.price > 0, `service ${svc.code} must have positive starter price`);
      assert.ok(svc.durationMinutes >= 10);

      const varCodes = new Set<string>();
      for (const v of svc.variants ?? []) {
        assert.equal(varCodes.has(v.code), false, `duplicate variant ${svc.code}/${v.code}`);
        varCodes.add(v.code);
        assert.ok(v.price > 0, `variant ${svc.code}/${v.code} must have positive price`);
      }
    }
    for (const addon of pack.addons) {
      assert.equal(addonCodes.has(addon.code), false, `duplicate addon code ${addon.code}`);
      addonCodes.add(addon.code);
      assert.ok(addon.price > 0);
    }
    for (const rp of pack.retailProducts) {
      assert.equal(retailSkus.has(rp.sku), false, `duplicate retail sku ${rp.sku}`);
      retailSkus.add(rp.sku);
      assert.ok(rp.price > 0);
    }
  }

  for (const preset of STARTER_PRESETS) {
    for (const k of preset.packKeys) {
      assert.ok(STARTER_PACK_BY_KEY.has(k), `preset ${preset.key} references unknown pack ${k}`);
    }
  }

  assert.equal(serviceCodes.size, 71);
  assert.equal(addonCodes.size, 14);
  assert.equal(retailSkus.size, 20);
  assert.equal(
    buildRetailItemCode('c94d523f-cab1-4cba-a675-6e10223c803f', 'OIL-LAV-250'),
    'SPAR-C94D523F-OIL-LAV-250',
  );
});
