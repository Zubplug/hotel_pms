export const SPA_MODULE_CODES = [
  'MODULE_SPA_CORE',
  'MODULE_SPA_PACKAGES',
  'MODULE_SPA_COMMISSIONS',
  'MODULE_SPA_CONSUMABLES',
  'MODULE_SPA_ONLINE_BOOKING',
  'MODULE_SPA_MULTI_BRANCH',
  'MODULE_SPA_MOBILE_ONLY',
  'MODULE_SPA_MOBILE_DISPATCH',
] as const;

export const SPA_ADDON_CODES = [
  'ADDON_HOTEL_SPA_STARTER',
  'ADDON_HOTEL_SPA_PRO',
  'ADDON_HOTEL_SPA_BUSINESS',
  'ADDON_HOTEL_SPA_ENTERPRISE',
  'ADDON_SPA_MOBILE_DISPATCH',
] as const;

export const SPA_PLAN_CODES = [
  'SPA_STARTER_2026',
  'SPA_MOBILE_2026',
  'SPA_PROFESSIONAL_2026',
  'SPA_BUSINESS_2026',
  'SPA_ENTERPRISE_2026',
] as const;

export const SPA_ENTITLEMENT_CODES = [
  'MODULE_SPA_CORE',
  'ADDON_HOTEL_SPA_STARTER',
  'ADDON_HOTEL_SPA_PRO',
  'ADDON_HOTEL_SPA_BUSINESS',
  'ADDON_HOTEL_SPA_ENTERPRISE',
] as const;

export type SpaModuleCode = (typeof SPA_MODULE_CODES)[number];

export function isSpaPlanCode(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = code.toUpperCase();
  return normalized.startsWith('SPA_') || normalized.startsWith('PLAN_SPA_');
}

export function isSpaAddOnCode(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = code.toUpperCase();
  return normalized.startsWith('ADDON_HOTEL_SPA_') || normalized === 'ADDON_SPA_MOBILE_DISPATCH';
}
