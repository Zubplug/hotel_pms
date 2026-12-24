/**
 * Pure client-side helpers for auto-generating unique, readable Spa codes and field keys
 * so admins never have to invent codes manually.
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

  const cleanPrefix = (prefix || 'SPA')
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

  for (let i = 1; i <= 99; i++) {
    const candidate = `${base}-${String(i).padStart(2, '0')}`.slice(0, maxLength);
    if (!existing.has(candidate)) return candidate;
  }

  const suffix = Math.floor(100 + Math.random() * 899);
  return `${base}-${suffix}`.slice(0, maxLength);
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
