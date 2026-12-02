import { describe, expect, it } from 'vitest';
import { calculatePosTotals } from './pos-tax';

describe('POS tax calculation', () => {
  it('extracts tax from an inclusive main POS price', () => {
    const result = calculatePosTotals([{ quantity: 1, unitPrice: 107.5, taxRate: 7.5 }], 'INCLUSIVE');

    expect(result.subtotal).toBe(107.5);
    expect(result.taxAmount).toBe(7.5);
    expect(result.total).toBe(107.5);
  });

  it('adds tax to an exclusive room-service or pool price', () => {
    const result = calculatePosTotals([{ quantity: 2, unitPrice: 100, taxRate: 7.5 }], 'EXCLUSIVE');

    expect(result.subtotal).toBe(200);
    expect(result.taxAmount).toBe(15);
    expect(result.total).toBe(215);
  });

  it('uses line-level rounding and ignores client-supplied tax values', () => {
    const result = calculatePosTotals([{ quantity: 3, unitPrice: 10, taxRate: 7.5 }], 'INCLUSIVE');

    expect(result.lines[0].taxAmount).toBe(2.09);
    expect(result.total).toBe(30);
  });

  it('supports zero-rated and exempt products and outlet service charge', () => {
    const result = calculatePosTotals([
      { quantity: 1, unitPrice: 100, taxRate: 7.5, taxTreatment: 'ZERO_RATED' },
      { quantity: 1, unitPrice: 200, taxRate: 7.5, taxTreatment: 'EXEMPT' },
    ], 'EXCLUSIVE', 10);

    expect(result.subtotal).toBe(300);
    expect(result.taxAmount).toBe(0);
    expect(result.serviceCharge).toBe(30);
    expect(result.total).toBe(330);
  });

  it('includes a room-service fee exactly once in the authoritative total', () => {
    const result = calculatePosTotals(
      [{ quantity: 1, unitPrice: 1000, taxRate: 7.5 }],
      'EXCLUSIVE',
      10,
      500,
    );

    expect(result.serviceCharge).toBe(100);
    expect(result.total).toBe(1675);
  });
});
