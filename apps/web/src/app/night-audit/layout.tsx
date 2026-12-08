import { NightAuditLayout } from '@/components/layout/NightAuditLayout';
import React from 'react';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { requireModuleAccess } from '@/lib/auth/module-access';
import { getNavigationModules } from '@/lib/auth/navigation-entitlements';

const NIGHT_AUDIT_ROLES = new Set([
  'NIGHT_AUDITOR',
  'ACCOUNTANT',
  'GENERAL_CASHIER',
  'FINANCE_MANAGER',
  'HOTEL_MANAGER',
  'GENERAL_MANAGER',
  'MANAGER',
  'DIRECTOR',
  'ADMIN',
  'CEO',
  'SUPER_ADMIN',
]);

export default async function NightAuditRouteLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const role = String((session.user as any).role || '').toUpperCase();
  const isSuperAdmin = Boolean((session.user as any).isSuperAdmin) || role === 'SUPER_ADMIN';
  if (!isSuperAdmin && !NIGHT_AUDIT_ROLES.has(role)) redirect('/hub');

  try {
    await requireModuleAccess(session.user.id, 'MODULE_PMS', (session.user as any).propertyId);
  } catch {
    redirect(`${process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://lodgecore.zubplug.com.ng'}/portal/subscription?required=MODULE_PMS`);
  }

  const navigationModules = await getNavigationModules(session.user.id, (session.user as any).propertyId);
  return (
    <NightAuditLayout enabledModules={navigationModules}>
      {children}
    </NightAuditLayout>
  );
}
