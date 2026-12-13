import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import React from 'react';
import { CashManagementLayout } from '@/components/layout/CashManagementLayout';
import { requireModuleAccess } from '@/lib/auth/module-access';
import { getNavigationModules } from '@/lib/auth/navigation-entitlements';

const ALLOWED = ['ADMIN', 'CEO', 'SUPER_ADMIN', 'GENERAL_MANAGER', 'MANAGER', 'DIRECTOR', 'GENERAL_CASHIER', 'ACCOUNTANT', 'FINANCE_MANAGER', 'HOTEL_MANAGER', 'NIGHT_AUDITOR'];

export default async function CashierRootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const role = (session?.user as any)?.role;
  const isSuperAdmin = (session?.user as any)?.isSuperAdmin;
  
  if (!session?.user || (!isSuperAdmin && !ALLOWED.includes(role))) {
    redirect('/management');
  }
  try {
    await requireModuleAccess(session.user.id, 'MODULE_PMS', (session.user as any).propertyId);
  } catch {
    redirect(`${process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://lodgecore.zubplug.com.ng'}/portal/subscription?required=MODULE_PMS`);
  }

  const navigationModules = await getNavigationModules(session.user.id, (session.user as any).propertyId);

  return (
    <CashManagementLayout enabledModules={navigationModules}>
      {children}
    </CashManagementLayout>
  );
}
