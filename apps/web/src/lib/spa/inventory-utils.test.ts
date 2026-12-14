import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateFefoBatches, resolveSpaUnitConversion } from './inventory-utils';

test('resolveSpaUnitConversion supports explicit stockUnits and standard metric conversions', () => {
  assert.equal(resolveSpaUnitConversion('ML', 'LITRE'), 0.001);
  assert.equal(resolveSpaUnitConversion('LITRE', 'ML'), 1000);
  assert.equal(resolveSpaUnitConversion('GRAM', 'KG'), 0.001);
  assert.equal(resolveSpaUnitConversion('BOTTLE', 'ML', [{ unit: 'BOTTLE', unitsInBase: 500 }]), 500);
  assert.equal(resolveSpaUnitConversion('EACH', 'UNIT'), 1);
});

test('allocateFefoBatches picks earliest non-expired batch first and skips expired lots', () => {
  const now = new Date('2026-12-13T12:00:00.000Z');
  const { allocations, remainingUnallocated } = allocateFefoBatches(
    [
      {
        id: 'b-expired',
        batchNumber: 'LOT-OLD',
        expiryDate: '2026-12-01',
        receivedAt: '2026-01-01T00:00:00Z',
        quantityRemaining: 100,
        unitCost: 400,
      },
      {
        id: 'b-later',
        batchNumber: 'LOT-FEB',
        expiryDate: '2027-02-15',
        receivedAt: '2026-11-01T00:00:00Z',
        quantityRemaining: 50,
        unitCost: 550,
      },
      {
        id: 'b-soon',
        batchNumber: 'LOT-JAN',
        expiryDate: '2027-01-10',
        receivedAt: '2026-12-01T00:00:00Z',
        quantityRemaining: 20,
        unitCost: 500,
      },
    ],
    35,
    now,
  );

  assert.equal(remainingUnallocated, 0);
  assert.equal(allocations.length, 2);
  assert.deepEqual(allocations[0], { batchId: 'b-soon', batchNumber: 'LOT-JAN', allocatedQty: 20, unitCost: 500 });
  assert.deepEqual(allocations[1], { batchId: 'b-later', batchNumber: 'LOT-FEB', allocatedQty: 15, unitCost: 550 });
});

test('allocateFefoBatches reports remainingUnallocated when stock falls short', () => {
  const now = new Date('2026-12-13T12:00:00.000Z');
  const { allocations, remainingUnallocated } = allocateFefoBatches(
    [
      {
        id: 'b1',
        batchNumber: 'LOT-1',
        expiryDate: null,
        receivedAt: '2026-10-01T00:00:00Z',
        quantityRemaining: 12,
        unitCost: 100,
      },
    ],
    20,
    now,
  );

  assert.equal(allocations.length, 1);
  assert.equal(allocations[0].allocatedQty, 12);
  assert.equal(remainingUnallocated, 8);
});
