import { NightAuditLayout } from '@/components/layout/NightAuditLayout';
import React from 'react';
import { auth } from '@/lib/auth';
import { getNavigationModules } from '@/lib/auth/navigation-entitlements';

export default async function NightAuditRouteLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const navigationModules = session?.user
    ? await getNavigationModules(session.user.id, (session.user as any).propertyId)
    : [];
  return (
    <NightAuditLayout enabledModules={navigationModules}>
      {children}
    </NightAuditLayout>
  );
}
