/**
 * Pure helpers for auto-generating unique, readable Spa codes, SKUs,
 * valid GS1 internal EAN-13 barcodes (prefix 20), and field keys so
 * admins never have to invent identifiers manually.
 */

export function generateSpaCode(
  prefix: string,
  label: string,
  existingCodes?: Iterable<string | null | undefined>,
  maxLength = 32,
): string {
  const existing = new Set<string>();
  if (existingCodes) {
    for (const c of existingCodes) {
      if (c) existing.add(c.trim().toUpperCase());
    }
  }

  const cleanPrefix =
    (prefix || 'SPA')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'SPA';

  const slug = (label || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.slice(0, 5))
    .join('-');

  const base = (slug ? `${cleanPrefix}-${slug}` : `${cleanPrefix}-ITEM`).slice(0, maxLength - 4);
  if (!existing.has(base) && base.length >= 2) return base;

  for (let i = 1; i <= 999; i++) {
    const suffix = String(i).padStart(2, '0');
    const candidate = `${base}-${suffix}`.slice(0, maxLength);
    if (!existing.has(candidate)) return candidate;
  }

  const fallback = Math.floor(1000 + Math.random() * 8999);
  return `${base}-${fallback}`.slice(0, maxLength);
}

/**
 * Generates a readable, unique SKU prefix-matched to the stock item type:
 * - SELLABLE     -> RET-LAV-OIL
 * - CONSUMABLE   -> CON-MASS-OIL
 * - HOUSEKEEPING -> LIN-BATH-TOWE
 */
export function generateSpaSku(
  name: string,
  stockType?: string | null,
  existingSkus?: Iterable<string | null | undefined>,
  variantLabel?: string | null,
): string {
  const type = String(stockType || 'SELLABLE').toUpperCase();
  const prefix =
    type === 'CONSUMABLE'
      ? 'CON'
      : type === 'HOUSEKEEPING' || type === 'LINEN'
        ? 'LIN'
        : 'RET';
  const combined = variantLabel?.trim() ? `${name} ${variantLabel.trim()}` : name;
  return generateSpaCode(prefix, combined, existingSkus, 32);
}

/**
 * Computes the standard GS1 modulo-10 check digit for a 12-digit EAN-13 payload.
 */
export function computeEan13CheckDigit(twelveDigits: string): number {
  if (!/^\d{12}$/.test(twelveDigits)) {
    throw new Error('EAN-13 payload must be exactly 12 digits');
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(twelveDigits[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Validates whether a string is a properly checksummed 13-digit EAN-13 barcode.
 */
export function isValidEan13(code: string | null | undefined): boolean {
  if (!code || !/^\d{13}$/.test(code)) return false;
  return computeEan13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

function deterministicHashDigits(input: string, length: number): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  let digits = '';
  let state = Math.abs(h1 >>> 0);
  while (digits.length < length) {
    state = Math.abs(Math.imul(state ^ 0x9e3779b9, 1664525) + 1013904223) >>> 0;
    digits += String(state % 1_000_000).padStart(6, '0');
  }
  return digits.slice(0, length);
}

/**
 * Generates a unique, valid GS1 internal-use EAN-13 barcode starting with `20`.
 * Physical barcode scanners and thermal label printers recognize prefix 20
 * cleanly for store-assigned retail/supply barcodes without colliding with
 * global manufacturer UPC/EAN codes.
 */
export function generateEan13Barcode(
  existingBarcodes?: Iterable<string | null | undefined>,
  seed?: string,
): string {
  const existing = new Set<string>();
  if (existingBarcodes) {
    for (const b of existingBarcodes) {
      if (b) existing.add(b.trim());
    }
  }

  for (let attempt = 0; attempt < 200; attempt++) {
    const body = seed
      ? deterministicHashDigits(`${seed}:${attempt}`, 10)
      : String(Math.floor(Math.random() * 10_000_000_000)).padStart(10, '0');
    const twelve = `20${body}`;
    const candidate = `${twelve}${computeEan13CheckDigit(twelve)}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }

  // Fallback with timestamp entropy
  const fallbackBody = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-10);
  const twelve = `20${fallbackBody}`;
  return `${twelve}${computeEan13CheckDigit(twelve)}`;
}

export function generateSpaFieldKey(
  label: string,
  existingKeys?: Iterable<string | null | undefined>,
  maxLength = 50,
): string {
  const existing = new Set<string>();
  if (existingKeys) {
    for (const k of existingKeys) {
      if (k) existing.add(k.trim().toLowerCase());
    }
  }

  const raw = (label || 'field')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength - 4);

  const base = raw || 'intake_field';
  if (!existing.has(base)) return base;

  for (let i = 2; i <= 99; i++) {
    const candidate = `${base}_${i}`.slice(0, maxLength);
    if (!existing.has(candidate)) return candidate;
  }

  return `${base}_${Math.floor(100 + Math.random() * 899)}`.slice(0, maxLength);
}
