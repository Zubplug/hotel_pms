import { describe, expect, it } from 'vitest';
import {
  computeEan13CheckDigit,
  generateEan13Barcode,
  generateSpaCode,
  generateSpaSku,
  isValidEan13,
} from './code-gen';

describe('Spa SKU & EAN-13 barcode generators', () => {
  it('computes and validates standard GS1 EAN-13 check digits', () => {
    expect(computeEan13CheckDigit('400638133393')).toBe(1);
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
    expect(isValidEan13('12345')).toBe(false);
  });

  it('generates unique valid prefix-20 EAN-13 barcodes avoiding collisions', () => {
    const first = generateEan13Barcode([], 'item-1');
    const second = generateEan13Barcode([first], 'item-1');

    expect(first).toMatch(/^20\d{11}$/);
    expect(second).toMatch(/^20\d{11}$/);
    expect(isValidEan13(first)).toBe(true);
    expect(isValidEan13(second)).toBe(true);
    expect(second).not.toBe(first);
  });

  it('generates type-prefixed unique SKUs avoiding existing collisions', () => {
    const sku1 = generateSpaSku('Lavender Body Oil', 'SELLABLE', []);
    const sku2 = generateSpaSku('Lavender Body Oil', 'SELLABLE', [sku1]);
    const conSku = generateSpaSku('Massage Oil 5L', 'CONSUMABLE', []);
    const linSku = generateSpaSku('Bath Towel White', 'HOUSEKEEPING', []);

    expect(sku1).toBe('RET-LAVEN-BODY');
    expect(sku2).toBe('RET-LAVEN-BODY-01');
    expect(conSku.startsWith('CON-')).toBe(true);
    expect(linSku.startsWith('LIN-')).toBe(true);
  });

  it('preserves existing generateSpaCode behavior', () => {
    const code = generateSpaCode('SPA', 'Deep Tissue', ['SPA-DEEP-TISSU']);
    expect(code).toBe('SPA-DEEP-TISSU-01');
  });
});
