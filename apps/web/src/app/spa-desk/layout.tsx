import React from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { requireSpaAccess } from '@/lib/spa/spa-access';
import { SpaReceptionDeskShell } from '@/components/spa/workspaces/SpaReceptionDeskShell';
import { WEBSITE_DEFAULT_ORIGIN } from '@/lib/domain-brand';

export default async function SpaDeskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (process.env.NEXT_PUBLIC_IS_DESKTOP === 'true') {
    return <SpaReceptionDeskShell>{children}</SpaReceptionDeskShell>;
  }

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const propertyId = (session?.user as { propertyId?: string | null } | undefined)?.propertyId ?? null;
  if (!userId) redirect('/login');

  try {
    await requireSpaAccess(userId, { propertyId });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.startsWith('Payment Required')) {
      const websiteOrigin = process.env.NEXT_PUBLIC_WEBSITE_URL || WEBSITE_DEFAULT_ORIGIN;
      redirect(`${websiteOrigin}/portal/subscription?required=SPA`);
    }
    redirect('/hub?pick=1');
  }

  return <SpaReceptionDeskShell>{children}</SpaReceptionDeskShell>;
}
