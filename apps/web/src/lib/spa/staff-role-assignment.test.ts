import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSpaRoleMeta, SPA_STAFF_ROLE_OPTIONS } from './staff-role-assignment';

test('SPA_STAFF_ROLE_OPTIONS covers all six core Spa operational roles with matching landing paths', () => {
  const codes = SPA_STAFF_ROLE_OPTIONS.map((r) => r.code);
  assert.deepEqual(codes, [
    'SPA_RECEPTIONIST',
    'SPA_CASHIER',
    'SPA_FRONT_DESK',
    'SPA_STOCK_KEEPER',
    'SPA_THERAPIST',
    'SPA_MANAGER',
  ]);
  assert.equal(resolveSpaRoleMeta('spa_receptionist')?.landingPath, '/spa-desk');
  assert.equal(resolveSpaRoleMeta('SPA_CASHIER')?.landingPath, '/spa-pos');
  assert.equal(resolveSpaRoleMeta('SPA_FRONT_DESK')?.landingPath, '/spa-pos');
  assert.equal(resolveSpaRoleMeta('SPA_STOCK_KEEPER')?.landingPath, '/spa/inventory');
  assert.equal(resolveSpaRoleMeta('SPA_THERAPIST')?.landingPath, '/spa/my-schedule');
  assert.equal(resolveSpaRoleMeta('SPA_MANAGER')?.landingPath, '/spa');
});
