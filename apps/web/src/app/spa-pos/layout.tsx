import React from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasExplicitSpaPosPermission, requireSpaAccess } from '@/lib/spa/spa-access';
import { SpaPosTerminalShell } from '@/components/spa/workspaces/SpaPosTerminalShell';
import { WEBSITE_DEFAULT_ORIGIN } from '@/lib/domain-brand';

export default async function SpaPosLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (process.env.NEXT_PUBLIC_IS_DESKTOP === 'true') {
    return <SpaPosTerminalShell>{children}</SpaPosTerminalShell>;
  }

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const propertyId = (session?.user as { propertyId?: string | null } | undefined)?.propertyId ?? null;
  if (!userId) redirect('/login');

  let resolvedPropertyId = propertyId;
  try {
    const ctx = await requireSpaAccess(userId, { propertyId });
    resolvedPropertyId = ctx.propertyId;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.startsWith('Payment Required')) {
      const websiteOrigin = process.env.NEXT_PUBLIC_WEBSITE_URL || WEBSITE_DEFAULT_ORIGIN;
      redirect(`${websiteOrigin}/portal/subscription?required=SPA`);
    }
    redirect('/hub?pick=1');
  }

  const allowedPos = await hasExplicitSpaPosPermission(userId, resolvedPropertyId, 'operate');
  if (!allowedPos) {
    redirect('/spa');
  }

  return <SpaPosTerminalShell>{children}</SpaPosTerminalShell>;
}
