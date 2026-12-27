import React from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getNavigationModules } from '@/lib/auth/navigation-entitlements';
import { getEnabledSpaModules, getSpaOperatingMode, requireSpaAccess } from '@/lib/spa/spa-access';
import { getRequestHostname, isSpaHostname, PMS_DEFAULT_HOST, WEBSITE_DEFAULT_ORIGIN } from '@/lib/domain-brand';
import { SpaLayout } from '@/components/layout/SpaLayout';

export default async function SpaWorkspaceLayout({ children }: { children: React.ReactNode }) {
  // Desktop static export resolves auth, property scope, and entitlements
  // via the native/local provider rather than NextAuth/Prisma on the server.
  if (process.env.NEXT_PUBLIC_IS_DESKTOP === 'true') {
    return (
      <SpaLayout
        enabledModules={[
          'MODULE_SPA_CORE',
          'MODULE_SPA_PACKAGES',
          'MODULE_SPA_COMMISSIONS',
          'MODULE_SPA_CONSUMABLES',
          'MODULE_SPA_ONLINE_BOOKING',
          'MODULE_SPA_MULTI_BRANCH',
        ]}
      >
        {children}
      </SpaLayout>
    );
  }

  const requestHeaders = await headers();
  const requestPathname = requestHeaders.get('x-lodgecore-pathname') || '';
  if (requestPathname === '/spa/therapist' || requestPathname.startsWith('/spa/therapist/')) {
    return <>{children}</>;
  }
  const isSpaDomain = isSpaHostname(getRequestHostname(requestHeaders));

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const propertyId = (session?.user as { propertyId?: string | null } | undefined)?.propertyId ?? null;
  if (!userId) redirect('/login');

  let resolvedOrganizationId = '';
  let resolvedPropertyId = propertyId;
  try {
    const ctx = await requireSpaAccess(userId, { propertyId });
    resolvedOrganizationId = ctx.organizationId;
    resolvedPropertyId = ctx.propertyId;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const websiteOrigin = process.env.NEXT_PUBLIC_WEBSITE_URL || WEBSITE_DEFAULT_ORIGIN;
    if (message.startsWith('Payment Required')) {
      redirect(`${websiteOrigin}/portal/subscription?required=SPA`);
    }
    if (isSpaDomain) {
      const pmsOrigin = process.env.PMS_APP_URL || process.env.NEXT_PUBLIC_PMS_URL || `https://${PMS_DEFAULT_HOST}`;
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#08101c] px-4 py-12 text-slate-100">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0b1525] p-7 shadow-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-rose-300">LodgeCore Spa &amp; Wellness</p>
            <h1 className="mt-2 text-xl font-bold text-white">Spa access is not active for this account</h1>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              Your account does not currently have an active Spa &amp; Wellness workspace on this property. Activate a Spa plan in the billing portal or sign in on the Hotel PMS portal if this is a hotel-only account.
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <a
                href={`${websiteOrigin}/portal/subscription?required=SPA`}
                className="inline-flex items-center justify-center rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-400"
              >
                Manage Spa Subscription
              </a>
              <a
                href={`${pmsOrigin}/login`}
                className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/[0.08]"
              >
                Open Hotel PMS ({PMS_DEFAULT_HOST})
              </a>
            </div>
          </div>
        </main>
      );
    }
    redirect('/hub?pick=1');
  }

  const [enabledModules, spaModules, operatingMode] = await Promise.all([
    getNavigationModules(userId, resolvedPropertyId),
    resolvedOrganizationId ? getEnabledSpaModules(resolvedOrganizationId, resolvedPropertyId) : Promise.resolve([]),
    resolvedPropertyId ? getSpaOperatingMode(resolvedPropertyId) : Promise.resolve('STANDALONE' as const),
  ]);

  return (
    <SpaLayout
      enabledModules={Array.from(new Set([...enabledModules, ...spaModules]))}
      operatingMode={operatingMode}
      isSpaDomain={isSpaDomain}
    >
      {children}
    </SpaLayout>
  );
}
