export type AppSurfaceBrand = 'PMS' | 'SPA';

export const PMS_DEFAULT_HOST = 'pms.zubplug.com.ng';
export const SPA_DEFAULT_HOST = 'spa.zubplug.com.ng';
export const WEBSITE_DEFAULT_ORIGIN = 'https://lodgecore.zubplug.com.ng';

type HeaderLike = { get(name: string): string | null };
type RequestLike = {
  headers?: HeaderLike;
  nextUrl?: { hostname?: string; protocol?: string; origin?: string };
  url?: string;
};

function configuredSpaHosts(): Set<string> {
  const raw =
    process.env.NEXT_PUBLIC_SPA_HOSTS ||
    process.env.SPA_APP_HOSTS ||
    process.env.SPA_APP_URL ||
    SPA_DEFAULT_HOST;

  const hosts = new Set<string>([SPA_DEFAULT_HOST, 'spa.localhost']);
  for (const part of raw.split(',')) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed) continue;
    try {
      const normalized = trimmed.includes('://') ? new URL(trimmed).hostname : trimmed.split(':')[0];
      if (normalized) hosts.add(normalized);
    } catch {
      const bare = trimmed.split(':')[0];
      if (bare) hosts.add(bare);
    }
  }
  return hosts;
}

function configuredTrustedOrigins(): Map<string, string> {
  const map = new Map<string, string>([
    [PMS_DEFAULT_HOST, process.env.PMS_APP_URL || process.env.NEXT_PUBLIC_PMS_URL || `https://${PMS_DEFAULT_HOST}`],
    [SPA_DEFAULT_HOST, process.env.SPA_APP_URL || process.env.NEXT_PUBLIC_SPA_URL || `https://${SPA_DEFAULT_HOST}`],
  ]);
  for (const envUrl of [
    process.env.PMS_APP_URL,
    process.env.NEXT_PUBLIC_PMS_URL,
    process.env.SPA_APP_URL,
    process.env.NEXT_PUBLIC_SPA_URL,
    process.env.NEXT_PUBLIC_APP_URL,
  ]) {
    if (!envUrl) continue;
    try {
      const parsed = new URL(envUrl);
      map.set(parsed.hostname.toLowerCase(), parsed.origin);
    } catch {
      // ignore invalid URL env vars
    }
  }
  for (const spaHost of configuredSpaHosts()) {
    if (!map.has(spaHost)) {
      const proto = spaHost === 'spa.localhost' ? 'http' : 'https';
      map.set(spaHost, `${proto}://${spaHost}`);
    }
  }
  return map;
}

export function normalizeHostname(rawHost?: string | null): string {
  if (!rawHost) return '';
  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? '';
  if (!first) return '';
  if (first.startsWith('[')) {
    const end = first.indexOf(']');
    return end >= 0 ? first.slice(0, end + 1) : first;
  }
  return first.split(':')[0] ?? '';
}

export function isSpaHostname(rawHost?: string | null): boolean {
  const host = normalizeHostname(rawHost);
  if (!host) return false;
  if (configuredSpaHosts().has(host)) return true;
  return host.startsWith('spa.');
}

export function getRequestHostname(input?: RequestLike | HeaderLike | null): string {
  if (!input) return '';
  if ('get' in input && typeof input.get === 'function') {
    return normalizeHostname(input.get('x-forwarded-host') || input.get('host'));
  }
  const req = input as RequestLike;
  const headerHost = req.headers?.get('x-forwarded-host') || req.headers?.get('host');
  if (headerHost) return normalizeHostname(headerHost);
  if (req.nextUrl?.hostname) return normalizeHostname(req.nextUrl.hostname);
  if (req.url) {
    try {
      return normalizeHostname(new URL(req.url).hostname);
    } catch {
      return '';
    }
  }
  return '';
}

export function getRequestProtocol(input?: RequestLike | HeaderLike | null): 'http' | 'https' {
  if (!input) return 'https';
  const headers = 'get' in input && typeof input.get === 'function' ? input : (input as RequestLike).headers;
  const forwardedProto = headers?.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto === 'http' || forwardedProto === 'https') return forwardedProto;
  const rawProto = (input as RequestLike).nextUrl?.protocol?.replace(':', '').toLowerCase();
  if (rawProto === 'http' || rawProto === 'https') return rawProto;
  const host = getRequestHostname(input);
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost') ? 'http' : 'https';
}

export function getAppSurfaceBrand(input?: RequestLike | HeaderLike | string | null): AppSurfaceBrand {
  const host = typeof input === 'string' ? normalizeHostname(input) : getRequestHostname(input);
  return isSpaHostname(host) ? 'SPA' : 'PMS';
}

/**
 * Resolves a safe public origin for emailed links (password reset, invitations)
 * so Spa domain requests generate https://spa.zubplug.com.ng links and PMS
 * domain requests generate https://pms.zubplug.com.ng links, while rejecting
 * untrusted spoofed Host headers.
 */
export function resolveTrustedRequestOrigin(input?: RequestLike | HeaderLike | null): string {
  const headers = input && 'get' in input && typeof input.get === 'function'
    ? input
    : (input as RequestLike | undefined)?.headers;
  const rawAuthority = (headers?.get('x-forwarded-host') || headers?.get('host') || '').split(',')[0]?.trim() ?? '';
  const host = getRequestHostname(input);
  const proto = getRequestProtocol(input);
  const trustedOrigins = configuredTrustedOrigins();

  if (host && trustedOrigins.has(host)) {
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) {
      return `${proto}://${rawAuthority || host}`;
    }
    return trustedOrigins.get(host)!;
  }

  if (isSpaHostname(host)) {
    if (host.endsWith('.localhost')) {
      return `${proto}://${rawAuthority || host}`;
    }
    return trustedOrigins.get(SPA_DEFAULT_HOST)!;
  }

  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) {
    return `${proto}://${rawAuthority || host}`;
  }

  return process.env.PMS_APP_URL || process.env.NEXT_PUBLIC_PMS_URL || `https://${PMS_DEFAULT_HOST}`;
}

export function resolveRoleLandingPath(params: {
  role?: string | null;
  capabilities?: readonly string[] | null;
  isLodgeCoreAdmin?: boolean;
  isSpaDomain?: boolean;
}): string | null {
  const role = String(params.role || '').toUpperCase();
  const capabilities = params.capabilities ?? [];

  const hasPosCap =
    role === 'SPA_CASHIER' ||
    role === 'SPA_FRONT_DESK' ||
    capabilities.includes('spa.pos.operate') ||
    capabilities.includes('spa.pos.refund');
  const hasDeskCap =
    role === 'SPA_RECEPTIONIST' ||
    role === 'SPA_FRONT_DESK' ||
    capabilities.includes('spa.appointments.view') ||
    capabilities.includes('spa.appointments.manage');

  if (params.isSpaDomain) {
    if (hasPosCap && hasDeskCap && role !== 'SPA_MANAGER') return '/spa-pos';
    if (role === 'SPA_RECEPTIONIST') return hasPosCap ? '/spa-pos' : '/spa-desk';
    if (role === 'SPA_FRONT_DESK') return '/spa-pos';
    if (role === 'SPA_CASHIER') return '/spa-pos';
    if (role === 'SPA_THERAPIST') return '/spa/my-schedule';
    if (role === 'SPA_STOCK_KEEPER') return '/spa/inventory';
    return '/spa';
  }

  if (params.isLodgeCoreAdmin) {
    return '/hq';
  }

  if (['CEO', 'SUPER_ADMIN', 'GENERAL_MANAGER', 'MANAGER', 'DIRECTOR'].includes(role)) {
    if (
      capabilities.includes('ACCESS_SPA') &&
      !capabilities.includes('ACCESS_FRONT_DESK') &&
      !capabilities.includes('ACCESS_MANAGEMENT')
    ) {
      return '/spa';
    }
    return '/management';
  }

  if (role === 'SPA_MANAGER') return '/spa';
  if (role === 'SPA_FRONT_DESK') return '/spa-pos';
  if (role === 'SPA_RECEPTIONIST') return hasPosCap ? '/spa-pos' : '/spa-desk';
  if (role === 'SPA_CASHIER') return '/spa-pos';
  if (role === 'SPA_THERAPIST') return '/spa/my-schedule';
  if (role === 'SPA_STOCK_KEEPER') return '/spa/inventory';

  if (['RECEPTIONIST', 'FRONT_DESK'].includes(role)) {
    return '/frontdesk';
  }

  if (['ACCOUNTANT', 'GENERAL_CASHIER', 'NIGHT_AUDITOR'].includes(role)) {
    return null;
  }

  if (['HR_MANAGER', 'PAYROLL_OFFICER', 'PAYROLL_APPROVER', 'HR_OFFICER'].includes(role)) {
    return '/hr';
  }

  if (['STOCK_MANAGER', 'STOCK_KEEPER', 'PROCUREMENT_MANAGER', 'OUTLET_HEAD'].includes(role)) {
    return '/inventory';
  }

  if (role === 'POOL_OPERATOR') {
    return '/pos/swimming-pool';
  }

  if (
    role === 'HOUSEKEEPING_MAINTENANCE_MANAGER' ||
    (capabilities.includes('ACCESS_HOUSEKEEPING') && capabilities.includes('ACCESS_MAINTENANCE'))
  ) {
    return '/housekeeping-manager';
  }

  if (['FNB_MANAGER', 'RESTAURANT_MANAGER', 'BANQUET_MANAGER', 'EVENT_MANAGER'].includes(role)) {
    return '/fnb/dashboard';
  }

  if (
    ['KITCHEN_STAFF', 'CHEF', 'HEAD_CHEF', 'KITCHEN_MANAGER'].includes(role) ||
    capabilities.includes('ACCESS_KITCHEN')
  ) {
    return '/fnb/kitchen';
  }

  if (capabilities.length === 1) {
    const singleCapMap: Record<string, string> = {
      ACCESS_FRONT_DESK: '/frontdesk',
      ACCESS_HOUSEKEEPING: '/housekeeping',
      ACCESS_POS: '/pos',
      ACCESS_CASH_MANAGEMENT: '/cash-management',
      ACCESS_INVENTORY: '/inventory',
      ACCESS_MAINTENANCE: '/maintenance',
      ACCESS_NIGHT_AUDIT: '/night-audit',
    };
    return singleCapMap[capabilities[0]] ?? null;
  }

  return null;
}

export const HOTEL_ONLY_UI_PREFIXES = [
  '/frontdesk',
  '/reservations',
  '/rooms',
  '/room-types',
  '/amenities',
  '/buildings',
  '/night-audit',
  '/housekeeping',
  '/housekeeping-manager',
  '/maintenance',
  '/laundry',
  '/fnb',
  '/pos',
  '/settlement',
  '/cash-management',
  '/cashier',
  '/deposits',
  '/expenses',
  '/handovers',
  '/general-cashier',
  '/management',
  '/general-manager',
  '/accountant',
  '/inventory',
  '/reports',
  '/refunds',
  '/admin',
  '/properties',
  '/payments',
  '/external-auditor',
  '/hq',
  '/sync-center',
  '/room-service',
  '/hr',
  '/integrations',
  '/subscription',
] as const;

export const HOTEL_ONLY_API_PREFIXES = [
  '/api/hq',
  '/api/commerce',
  '/api/fnb',
  '/api/v1/night-audit',
  '/api/v1/housekeeping',
  '/api/v1/rooms',
  '/api/v1/reservations',
  '/api/v1/external-auditor',
  '/api/v1/room-service',
  '/api/v1/webhooks/ota',
  '/api/v1/cron/ota-reconciliation',
  '/api/v1/cron/commerce-scheduled-orders',
  '/api/v1/cron/commerce-sync-watchdog',
] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isHotelOnlyUiPath(pathname: string): boolean {
  return HOTEL_ONLY_UI_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

export function isHotelOnlyApiPath(pathname: string): boolean {
  return HOTEL_ONLY_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}
