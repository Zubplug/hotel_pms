import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';

import { isPwaEligiblePath, isPwaExcludedPath } from '@/lib/pwa/route-policy';
import {
  getRequestHostname,
  isHotelOnlyApiPath,
  isHotelOnlyUiPath,
  isSpaHostname,
  resolveRoleLandingPath,
} from '@/lib/domain-brand';

// Minimal edge-compatible NextAuth config for middleware
// Must include secret to avoid #missingsecret error
// NOTE: Cannot use PrismaAdapter in Edge runtime
const { auth } = NextAuth({
  providers: [],
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  pages: {
    signIn: '/login',
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.staffId = (user as any).staffId;
        token.isLodgeCoreAdmin = (user as any).isLodgeCoreAdmin;
        token.isSuperAdmin = (user as any).isSuperAdmin;
        token.role = (user as any).role;
        token.capabilities = (user as any).capabilities;
        token.selfServiceOnly = (user as any).selfServiceOnly;
        token.subscriptionExpired = (user as any).subscriptionExpired;
        token.subscriptionExpiresAt = (user as any).subscriptionExpiresAt;
      }
      return token;
    },
    async session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string;
        (session.user as any).staffId = token.staffId as string;
        (session.user as any).isLodgeCoreAdmin = token.isLodgeCoreAdmin as boolean;
        (session.user as any).isSuperAdmin = token.isSuperAdmin as boolean;
        (session.user as any).role = token.role;
        (session.user as any).capabilities = token.capabilities as string[];
        (session.user as any).selfServiceOnly = token.selfServiceOnly as boolean;
        (session.user as any).subscriptionExpired = token.subscriptionExpired as boolean;
        (session.user as any).subscriptionExpiresAt = token.subscriptionExpiresAt as string | null;
      }
      return session;
    },
  },
});

// Routes that do NOT require authentication via NextAuth cookies
const PUBLIC_PATHS = [
  '/login', '/forgot-password', '/reset-password',
  '/api/auth',
  '/api/v1/hardware', '/api/manager', '/api/mobile', '/api/desktop-update',
  '/api/v1/pos', '/api/v1/sync', '/api/v1/night-audit', '/api/v1/refund-requests',
  '/api/v1/cron/ota-reconciliation',
  // Scheduled jobs authenticate with CRON_SECRET inside their route handlers.
  '/api/v1/cron/commerce-scheduled-orders', '/api/v1/cron/commerce-sync-watchdog',
  '/api/v1/billing/webhook', '/api/v1/reach/wallet/webhook',
  '/api/v1/referrals/activation/webhook', '/api/v1/webhooks/ota', '/api/v1/webhooks/flutterwave',
  '/desktop',
  '/external-auditor/invite', '/api/v1/external-auditor/invitations/accept',
  '/employee/invite', '/api/employee/invitations/accept',
  '/room-service', '/api/v1/room-service',
  // ── Food Commerce ──────────────────────────────────────────────────────────
  // Public storefront: unauthenticated customers order food via hotel websites.
  // No LodgeCore session exists for end-customers.
  '/api/commerce/storefront',
  // POS bridge: authenticated by its own handler (requires LodgeCore staff session).
  // Listed here so the edge auth wrapper doesn't block it before the route runs.
  '/api/commerce/pos-bridge/sync',
];

const MANAGEMENT_ROLES = ['CEO', 'SUPER_ADMIN', 'GENERAL_MANAGER', 'MANAGER', 'ADMIN', 'ACCOUNTANT', 'DIRECTOR'];
const POS_ROLES = ['WAITER', 'WAITRESS', 'CASHIER', 'POS', 'POS_OPERATOR', 'POOL_OPERATOR'];
const FRONT_DESK_ROLES = ['RECEPTIONIST', 'FRONT_DESK', 'FRONT_DESK_MANAGER'];
const INVENTORY_ROLES = ['STOCK_MANAGER', 'STOCK_KEEPER', 'PROCUREMENT_MANAGER', 'OUTLET_HEAD'];
const FNB_ROLES = ['FNB_MANAGER', 'RESTAURANT_MANAGER', 'BANQUET_MANAGER', 'EVENT_MANAGER', ...MANAGEMENT_ROLES];
const KITCHEN_ROLES = ['KITCHEN_STAFF', 'CHEF', 'HEAD_CHEF', 'KITCHEN_MANAGER'];
const HR_ROLES = ['HR_MANAGER', 'PAYROLL_OFFICER', 'PAYROLL_APPROVER', 'HR_OFFICER', 'HOD', 'DEPARTMENT_HEAD', 'GENERAL_CASHIER', ...MANAGEMENT_ROLES];
const SPA_ROLES = ['SPA_MANAGER', 'SPA_RECEPTIONIST', 'SPA_CASHIER', 'SPA_FRONT_DESK', 'SPA_THERAPIST', 'SPA_STOCK_KEEPER', ...MANAGEMENT_ROLES];

function hasModuleAccess(req: any, pathname: string): { allowed: boolean; redirectTo?: string } {
  const user = req.auth?.user as any;
  if (!user) return { allowed: false, redirectTo: '/login' };
  const employeeSelfServiceApi = [
    '/api/hr/attendance',
    '/api/hr/attendance/missed-punch',
    '/api/hr/benefits',
    '/api/hr/documents',
    '/api/hr/leave',
    '/api/hr/policies',
    '/api/hr/service-desk',
    '/api/hr/expense-reimbursements',
    '/api/hr/self-service/referral',
  ];
  const isEmployeePortalPath = pathname === '/hr/self-service' || pathname.startsWith('/hr/self-service/') || pathname === '/api/hr/self-service' || pathname.startsWith('/api/hr/self-service/') || employeeSelfServiceApi.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  if (user.selfServiceOnly && !isEmployeePortalPath) {
    return { allowed: false, redirectTo: '/hr/self-service' };
  }
  const role = String(user.role || '').toUpperCase();
  const capabilities = Array.isArray(user.capabilities) ? user.capabilities : [];
  if (pathname === '/spa-pos' || pathname.startsWith('/spa-pos/')) {
    const explicitPosAllowed =
      role === 'SPA_CASHIER' ||
      role === 'SPA_FRONT_DESK' ||
      capabilities.includes('spa.pos.operate') ||
      capabilities.includes('spa.pos.refund');
    if (explicitPosAllowed) return { allowed: true };
    if (role === 'SPA_RECEPTIONIST' || capabilities.includes('spa.appointments.view') || capabilities.includes('spa.appointments.manage')) {
      return { allowed: false, redirectTo: '/spa-desk' };
    }
    return { allowed: false, redirectTo: MANAGEMENT_ROLES.includes(role) || user.isLodgeCoreAdmin ? '/spa' : '/hub' };
  }
  if (user.isLodgeCoreAdmin) return { allowed: true };

  const can = (moduleCapability: string, roles: string[]) =>
    roles.includes(role) || capabilities.includes(moduleCapability);

  if (role === 'EXTERNAL_AUDITOR') {
    if (pathname === '/external-auditor' || pathname.startsWith('/external-auditor/')) {
      return { allowed: true };
    }
    if (pathname.startsWith('/api/v1/external-auditor/')) {
      return { allowed: true };
    }
    if (pathname.startsWith('/api/')) {
      return { allowed: false };
    }
    return { allowed: false, redirectTo: '/external-auditor' };
  }

  if (pathname === '/external-auditor' || pathname.startsWith('/external-auditor/')) {
    // Other users like Super Admin can potentially look at it if needed
    return can('ACCESS_MANAGEMENT', MANAGEMENT_ROLES)
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }

  if (pathname === '/cash-management' || pathname.startsWith('/cash-management/')) {
    return can('ACCESS_CASH_MANAGEMENT', [...MANAGEMENT_ROLES, 'GENERAL_CASHIER', 'NIGHT_AUDITOR'])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/pos' || pathname.startsWith('/pos/')) {
    return can('ACCESS_POS', [...POS_ROLES, ...MANAGEMENT_ROLES])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/frontdesk' || pathname.startsWith('/frontdesk/')) {
    return can('ACCESS_FRONT_DESK', [...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/inventory' || pathname.startsWith('/inventory/')) {
    return (can('ACCESS_INVENTORY', [...INVENTORY_ROLES, ...MANAGEMENT_ROLES, 'GENERAL_CASHIER']) ||
      capabilities.some((value: string) => value.startsWith('inventory.')))
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/management' || pathname.startsWith('/management/')) {
    return can('ACCESS_MANAGEMENT', MANAGEMENT_ROLES)
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/fnb' || pathname.startsWith('/fnb/')) {
    if (pathname === '/fnb/reports' || pathname.startsWith('/fnb/reports/')) {
      return can('ACCESS_FNB', [...FNB_ROLES, 'OUTLET_HEAD', 'OUTLET_MANAGER']) || capabilities.some((value: string) => value.startsWith('fnb.'))
        ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
    }
    if (pathname === '/fnb/kitchen' || pathname.startsWith('/fnb/kitchen/')) {
      return can('ACCESS_KITCHEN', [...KITCHEN_ROLES, ...MANAGEMENT_ROLES]) ||
        capabilities.some((value: string) => value === 'ACCESS_KITCHEN' || value.startsWith('kitchen.'))
        ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
    }
    return can('ACCESS_FNB', FNB_ROLES) || capabilities.some((value: string) => value.startsWith('fnb.'))
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/') ||
      pathname === '/properties' || pathname.startsWith('/properties/') ||
      pathname === '/rooms' || pathname.startsWith('/rooms/') ||
      pathname === '/room-types' || pathname.startsWith('/room-types/') ||
      pathname === '/amenities' || pathname.startsWith('/amenities/') ||
      pathname === '/staff' || pathname.startsWith('/staff/') ||
      pathname === '/settings' || pathname.startsWith('/settings/')) {
    return can('ACCESS_MANAGEMENT', MANAGEMENT_ROLES) ||
      capabilities.some((value: string) => value.startsWith('MANAGE_'))
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/reports' || pathname.startsWith('/reports/')) {
    return can('ACCESS_REPORTS', [...MANAGEMENT_ROLES, 'GENERAL_CASHIER', 'NIGHT_AUDITOR'])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/refunds' || pathname.startsWith('/refunds/')) {
    return can('ACCESS_REFUNDS', [...MANAGEMENT_ROLES, 'FINANCE_MANAGER'])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/night-audit' || pathname.startsWith('/night-audit/')) {
    return can('ACCESS_NIGHT_AUDIT', [...MANAGEMENT_ROLES, 'NIGHT_AUDITOR', 'GENERAL_CASHIER'])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/reservations' || pathname.startsWith('/reservations/')) {
    return can('ACCESS_FRONT_DESK', [...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES, 'GENERAL_CASHIER'])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/sync-center' || pathname.startsWith('/sync-center/')) {
    return can('ACCESS_SYNC_CENTER', [...POS_ROLES, ...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/housekeeping' || pathname.startsWith('/housekeeping/')) {
    return can('ACCESS_HOUSEKEEPING', ['HOUSEKEEPER', 'HOUSEKEEPING', ...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/maintenance' || pathname.startsWith('/maintenance/')) {
    return can('ACCESS_MAINTENANCE', ['MAINTENANCE', ...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES])
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/housekeeping-manager' || pathname.startsWith('/housekeeping-manager/')) {
    return (capabilities.includes('ACCESS_HOUSEKEEPING') && capabilities.includes('ACCESS_MAINTENANCE')) ||
      role === 'HOUSEKEEPING_MAINTENANCE_MANAGER'
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/spa-desk' || pathname.startsWith('/spa-desk/')) {
    const canDesk =
      can('spa.appointments.manage', [...MANAGEMENT_ROLES, 'SPA_RECEPTIONIST', 'SPA_FRONT_DESK', 'SPA_SUPERVISOR']) ||
      capabilities.includes('spa.appointments.view');
    if (canDesk) return { allowed: true };
    if (role === 'SPA_CASHIER' || capabilities.includes('spa.pos.operate')) {
      return { allowed: false, redirectTo: '/spa-pos' };
    }
    return { allowed: false, redirectTo: role === 'SPA_THERAPIST' ? '/spa/therapist' : '/hub' };
  }
  if (pathname === '/spa/therapist' || pathname.startsWith('/spa/therapist/')) {
    const canTherapist =
      role === 'SPA_THERAPIST' ||
      MANAGEMENT_ROLES.includes(role) ||
      capabilities.includes('spa.therapist.dashboard.view') ||
      capabilities.includes('spa.sessions.execute') ||
      capabilities.includes('spa.therapists.manage');
    return canTherapist ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/spa' || pathname.startsWith('/spa/') || pathname === '/api/v1/spa' || pathname.startsWith('/api/v1/spa/')) {
    const isTherapistOnly =
      role === 'SPA_THERAPIST' &&
      !capabilities.some((c: string) =>
        [
          'spa.dashboard.view',
          'spa.appointments.manage',
          'spa.pos.operate',
          'spa.pos.refund',
          'spa.services.manage',
          'spa.therapists.manage',
          'spa.rooms.manage',
          'spa.inventory.manage',
          'spa.settings.manage',
          'spa.reports.view',
        ].includes(c),
      );
    if (isTherapistOnly) {
      const isAllowedTherapistRoute =
        pathname === '/spa/therapist' ||
        pathname.startsWith('/spa/therapist/') ||
        /^\/spa\/consultations\/[^/]+\/room(\/|$)/.test(pathname) ||
        pathname.startsWith('/api/v1/spa/therapist/') ||
        pathname === '/api/v1/spa/therapist' ||
        pathname.startsWith('/api/v1/spa/sessions/') ||
        pathname.startsWith('/api/v1/spa/consultations') ||
        pathname === '/api/v1/spa/commissions';
      return isAllowedTherapistRoute
        ? { allowed: true }
        : { allowed: false, redirectTo: '/spa/therapist' };
    }
    return can('ACCESS_SPA', SPA_ROLES) || capabilities.some((value: string) => value.startsWith('spa.'))
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  if (pathname === '/hr' || pathname.startsWith('/hr/')) {
    // Employee self-service sub-route is accessible to any authenticated employee
    if (pathname === '/hr/self-service' || pathname.startsWith('/hr/self-service/')) {
      return { allowed: true };
    }
    if (pathname === '/hr/referral' || pathname.startsWith('/hr/referral/')) {
      return can('ACCESS_HR', HR_ROLES) || capabilities.some((value: string) => value.startsWith('hr.'))
        ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
    }
    return can('ACCESS_HR', HR_ROLES) || capabilities.some((value: string) => value.startsWith('hr.'))
      ? { allowed: true } : { allowed: false, redirectTo: '/hub' };
  }
  return { allowed: true };
}

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p));
}

export default auth((req) => {
  const { nextUrl } = req;
  const isLoggedIn = !!req.auth;
  const isDesktop = process.env.NEXT_PUBLIC_IS_DESKTOP === 'true';
  const requestHost = getRequestHostname(req);
  const isSpaDomain = !isDesktop && isSpaHostname(requestHost);
  const domainBrandHeader = isSpaDomain ? 'spa' : 'pms';

  // Allow static assets through
  if (
    nextUrl.pathname.startsWith('/_next') ||
    nextUrl.pathname.startsWith('/favicon') ||
    nextUrl.pathname === '/manifest.webmanifest' ||
    nextUrl.pathname === '/sw.js' ||
    nextUrl.pathname.match(/\.(svg|png|jpg|jpeg|ico|webp)$/)
  ) {
    return;
  }

  // Keep existing management bookmarks and emailed links working on PMS;
  // on the standalone Spa domain, keep users inside /spa.
  if (nextUrl.pathname === '/general-manager' || nextUrl.pathname.startsWith('/general-manager/')) {
    const targetUrl = nextUrl.clone();
    targetUrl.pathname = isSpaDomain
      ? '/spa'
      : `/management${nextUrl.pathname.slice('/general-manager'.length)}`;
    return NextResponse.redirect(targetUrl, isSpaDomain ? 307 : 308);
  }

  // Dedicated workspace login entry routes (reuse existing online email/password
  // /login UI and existing offline BCrypt PIN /desktop/workspaces/spa-pos UI)
  const spaOnlineLoginMap: Record<string, string> = {
    '/spa/login': '/spa',
    '/spa-desk/login': '/spa-desk',
    '/spa-pos/login': '/spa-pos',
  };
  if (spaOnlineLoginMap[nextUrl.pathname]) {
    const loginUrl = new URL('/login', nextUrl);
    loginUrl.searchParams.set('callbackUrl', spaOnlineLoginMap[nextUrl.pathname]);
    return NextResponse.redirect(loginUrl, 307);
  }
  const spaOfflineLoginMap: Record<string, string> = {
    '/spa/offline/login': '/spa',
    '/spa-desk/offline/login': '/spa-desk',
    '/spa-pos/offline/login': '/spa-pos',
  };
  if (spaOfflineLoginMap[nextUrl.pathname]) {
    const pinUrl = new URL('/desktop/workspaces/spa-pos', nextUrl);
    pinUrl.searchParams.set('mode', 'offline');
    pinUrl.searchParams.set('next', spaOfflineLoginMap[nextUrl.pathname]);
    return NextResponse.redirect(pinUrl, 307);
  }

  // Legacy Spa POS URL compatibility: redirect /spa/pos/* to the dedicated /spa-pos workspace
  if (nextUrl.pathname === '/spa/pos' || nextUrl.pathname.startsWith('/spa/pos/')) {
    const targetUrl = nextUrl.clone();
    targetUrl.pathname = '/spa-pos/register';
    return NextResponse.redirect(targetUrl, 307);
  }

  if (isSpaDomain && isHotelOnlyApiPath(nextUrl.pathname)) {
    return NextResponse.json(
      { error: 'Hotel PMS endpoint is disabled on the standalone Spa domain.' },
      { status: 403, headers: { 'X-LodgeCore-Domain-Brand': domainBrandHeader } },
    );
  }

  // Public routes — no auth needed
  if (isPublic(nextUrl.pathname)) {
    // Public device/sync paths must not become a back door for a browser
    // session belonging to an external auditor.
    if (isLoggedIn && String((req.auth?.user as any)?.role || '').toUpperCase() === 'EXTERNAL_AUDITOR' &&
      !nextUrl.pathname.startsWith('/api/auth') && nextUrl.pathname !== '/login') {
      return new Response('Forbidden', { status: 403 });
    }
    if (nextUrl.pathname === '/login' && isLoggedIn) {
      const loginExpired = Boolean((req.auth?.user as any)?.subscriptionExpired)
        || ((req.auth?.user as any)?.subscriptionExpiresAt
          ? new Date((req.auth?.user as any).subscriptionExpiresAt).getTime() <= Date.now()
          : false);
      if (loginExpired) {
        return Response.redirect(new URL('/subscription-expired', nextUrl));
      }
      if (isSpaDomain) {
        const spaDest = resolveRoleLandingPath({
          role: (req.auth?.user as any)?.role,
          capabilities: (req.auth?.user as any)?.capabilities,
          isLodgeCoreAdmin: (req.auth?.user as any)?.isLodgeCoreAdmin,
          isSpaDomain: true,
        }) || '/spa';
        return Response.redirect(new URL(spaDest, nextUrl));
      }
      if ((req.auth?.user as any)?.isLodgeCoreAdmin) {
        return Response.redirect(new URL('/hq', nextUrl));
      }
      if ((req.auth?.user as any)?.selfServiceOnly) {
        return Response.redirect(new URL('/hr/self-service', nextUrl));
      }
      if (String((req.auth?.user as any)?.role || '').toUpperCase() === 'EXTERNAL_AUDITOR') {
        return Response.redirect(new URL('/external-auditor', nextUrl));
      }
      return Response.redirect(new URL('/hub', nextUrl));
    }
    const publicResponse = NextResponse.next();
    publicResponse.headers.set('X-LodgeCore-Domain-Brand', domainBrandHeader);
    return publicResponse;
  }

  // Protected route — redirect to login if not authenticated
  if (!isLoggedIn) {
    // API callers expect JSON. Redirecting them to the HTML login page makes
    // clients fail with: Unexpected token '<' while parsing the response.
    if (nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // If we are on the desktop app, auth is handled by client-side guards (useLodgeCoreSession)
    // because NextAuth cookies do not exist in the WebView2 session.
    if (isDesktop) {
      return;
    }

    const loginUrl = new URL('/login', nextUrl);
    const isRootOrDefaultEntry =
      nextUrl.pathname === '/' ||
      nextUrl.pathname === '/hub' ||
      (isSpaDomain && (nextUrl.pathname === '/spa' || isHotelOnlyUiPath(nextUrl.pathname)));
    if (!isRootOrDefaultEntry) {
      loginUrl.searchParams.set('callbackUrl', nextUrl.pathname);
    }
    return Response.redirect(loginUrl);
  }

  if (isSpaDomain && (nextUrl.pathname === '/' || nextUrl.pathname === '/hub' || isHotelOnlyUiPath(nextUrl.pathname))) {
    const spaDest = resolveRoleLandingPath({
      role: (req.auth?.user as any)?.role,
      capabilities: (req.auth?.user as any)?.capabilities,
      isLodgeCoreAdmin: (req.auth?.user as any)?.isLodgeCoreAdmin,
      isSpaDomain: true,
    }) || '/spa';
    return Response.redirect(new URL(spaDest, nextUrl));
  }

  // Night Auditors must stay inside the Night Audit shell for City Ledger
  // work. Redirect legacy Accountant links before the dashboard layout mounts
  // to avoid a visible Accountant-shell flash.
  const role = String((req.auth?.user as any)?.role || '').toUpperCase();
  if (role === 'NIGHT_AUDITOR' && (
    nextUrl.pathname === '/accountant/city-ledger' || nextUrl.pathname.startsWith('/accountant/city-ledger/') ||
    nextUrl.pathname === '/accountant/guest-credits' || nextUrl.pathname.startsWith('/accountant/guest-credits/')
  )) {
    const target = new URL(`/night-audit${nextUrl.pathname.slice('/accountant'.length)}`, nextUrl);
    target.search = nextUrl.search;
    return Response.redirect(target);
  }

  const userForSubscription = req.auth?.user as any;
  const subscriptionExpired = Boolean(userForSubscription?.subscriptionExpired)
    || (userForSubscription?.subscriptionExpiresAt
      ? new Date(userForSubscription.subscriptionExpiresAt).getTime() <= Date.now()
      : false);

  // Keep expired accounts on the dedicated recovery page instead of the app.
  if (subscriptionExpired && nextUrl.pathname !== '/subscription-expired') {
    if (nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Subscription expired' }, { status: 402 });
    }
    return Response.redirect(new URL('/subscription-expired', nextUrl));
  }

  const moduleAccess = hasModuleAccess(req, nextUrl.pathname);
  if (!moduleAccess.allowed) {
    if (nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    return Response.redirect(new URL(moduleAccess.redirectTo || '/hub', nextUrl));
  }

  // Make the PWA boundary explicit at the edge. The service worker also
  // enforces this boundary client-side, but this header makes the decision
  // observable in production and prevents future navigation-shell code from
  // accidentally treating desktop-owned routes as PWA routes.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-lodgecore-pathname', nextUrl.pathname);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('X-LodgeCore-Domain-Brand', domainBrandHeader);
  if (isPwaExcludedPath(nextUrl.pathname)) {
    response.headers.set('X-LodgeCore-PWA-Route', 'excluded');
    response.headers.set('Cache-Control', 'no-store');
  } else if (isPwaEligiblePath(nextUrl.pathname)) {
    response.headers.set('X-LodgeCore-PWA-Route', 'online');
  }
  return response;
});

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/auth).*)'],
};
