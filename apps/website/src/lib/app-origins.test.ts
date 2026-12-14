import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOrganizationAppTarget } from './app-origins';

test('resolveOrganizationAppTarget routes STANDALONE_SPA orgs to spa.zubplug.com.ng', async () => {
  const db = {
    property: {
      findMany: async () => [{ propertyType: 'STANDALONE_SPA' }],
    },
  } as unknown as Parameters<typeof resolveOrganizationAppTarget>[0];

  const target = await resolveOrganizationAppTarget(db, { organizationId: 'org-spa' });
  assert.equal(target.brand, 'SPA');
  assert.equal(target.origin, 'https://spa.zubplug.com.ng');
  assert.equal(target.productLabel, 'LodgeCore Spa & Wellness');
});

test('resolveOrganizationAppTarget routes HOTEL and hybrid orgs to pms.zubplug.com.ng', async () => {
  const hotelDb = {
    property: {
      findMany: async () => [{ propertyType: 'HOTEL' }, { propertyType: 'STANDALONE_SPA' }],
    },
  } as unknown as Parameters<typeof resolveOrganizationAppTarget>[0];

  const target = await resolveOrganizationAppTarget(hotelDb, { organizationId: 'org-hybrid' });
  assert.equal(target.brand, 'PMS');
  assert.equal(target.origin, 'https://pms.zubplug.com.ng');
  assert.equal(target.productLabel, 'LodgeCore');
});
