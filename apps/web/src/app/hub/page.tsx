import React from 'react';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import prisma from '@hotel-pms/db';
import { getNavigationModules } from '@/lib/auth/navigation-entitlements';
import { getRequestHostname, isSpaHostname, resolveRoleLandingPath } from '@/lib/domain-brand';
import {
  canAccessSettingsRoute,
  formatRoleDisplay,
  resolveAutoRedirectHref,
  resolveHubWorkspaces,
} from '@/lib/hub/hub-workspaces';
import { HubWorkspaceClient } from '@/components/hub/HubWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function HubPage({
  searchParams,
}: {
  searchParams?: Promise<{ pick?: string }>;
}) {
  const session = await auth();
  if (!session?.user) {
    redirect('/login');
  }

  const [requestHeaders, resolvedSearchParams] = await Promise.all([
    headers(),
    searchParams ?? Promise.resolve(undefined),
  ]);

  const isSpaDomain = isSpaHostname(getRequestHostname(requestHeaders));
  const isPickerRequested = resolvedSearchParams?.pick === '1';

  const user = session.user as {
    id: string;
    name?: string | null;
    email?: string | null;
    role?: string | null;
    staffId?: string | null;
    capabilities?: string[];
    propertyId?: string | null;
    isLodgeCoreAdmin?: boolean;
    isSuperAdmin?: boolean;
  };

  const userId = user.id;
  const email = user.email ?? null;
  const role = user.role ?? null;
  const staffId = user.staffId ?? null;
  const capabilities = Array.isArray(user.capabilities) ? user.capabilities : [];
  const propertyId = user.propertyId ?? null;
  const isLodgeCoreAdmin = Boolean(user.isLodgeCoreAdmin);
  const isSuperAdmin = Boolean(user.isSuperAdmin);
  const userName = user.name || email?.split('@')[0] || 'User';

  // Fast path: on the dedicated Spa domain, or on initial sign-in when a clear
  // primary role landing path exists, redirect immediately with zero extra DB reads.
  const directUrl =
    isSpaDomain || !isPickerRequested
      ? resolveRoleLandingPath({ role, capabilities, isLodgeCoreAdmin, isSpaDomain })
      : null;
  if (directUrl) {
    redirect(directUrl);
  }

  const [enabledModules, property] = await Promise.all([
    getNavigationModules(userId, propertyId),
    propertyId
      ? prisma.property.findUnique({
          where: { id: propertyId },
          select: { name: true, businessDate: true },
        })
      : Promise.resolve(null),
  ]);

  const workspaces = resolveHubWorkspaces({
    role,
    capabilities,
    isLodgeCoreAdmin,
    isSuperAdmin,
    enabledModules,
    isSpaDomain,
  });

  // Always auto-redirect users who only have a single authorized workspace.
  const autoRedirectHref = resolveAutoRedirectHref({
    workspaces,
    isPickerRequested,
    isSpaDomain,
    role,
    capabilities,
    isLodgeCoreAdmin,
  });
  if (autoRedirectHref) {
    redirect(autoRedirectHref);
  }

  const effectiveDate = property?.businessDate ?? new Date();
  const businessDate = effectiveDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const settings = canAccessSettingsRoute({
    role,
    capabilities,
    isLodgeCoreAdmin,
    isSuperAdmin,
    enabledModules,
  });

  // Only show My Profile link when employee self-service is enabled for this tenant.
  const profileHref =
    enabledModules.includes('MODULE_ENTERPRISE') && staffId ? '/hr/self-service' : null;

  return (
    <HubWorkspaceClient
      userId={userId}
      userName={userName}
      userEmail={email}
      roleLabel={formatRoleDisplay(role)}
      staffId={staffId}
      propertyId={propertyId}
      propertyName={property?.name ?? null}
      businessDate={businessDate}
      profileHref={profileHref}
      settingsHref={settings.href}
      settingsLabel={settings.label}
      workspaces={workspaces}
    />
  );
}
