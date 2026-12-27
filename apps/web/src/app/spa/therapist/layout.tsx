import React from 'react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';
import { WEBSITE_DEFAULT_ORIGIN } from '@/lib/domain-brand';
import { SpaTherapistShell } from '@/components/spa/therapist/SpaTherapistShell';

export default async function SpaTherapistLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (process.env.NEXT_PUBLIC_IS_DESKTOP === 'true') {
    return <SpaTherapistShell>{children}</SpaTherapistShell>;
  }

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    redirect('/login?callbackUrl=/spa/therapist');
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.dashboard', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
    allowManagerOverride: true,
  });

  if ('error' in authRes) {
    const status = authRes.error.status;
    if (status === 401) {
      redirect('/login?callbackUrl=/spa/therapist');
    }
    if (status === 402) {
      const websiteOrigin = process.env.NEXT_PUBLIC_WEBSITE_URL || WEBSITE_DEFAULT_ORIGIN;
      redirect(`${websiteOrigin}/portal/subscription?required=SPA`);
    }
    redirect('/hub?pick=1');
  }

  const { ctx } = authRes;
  const operatingMode = await getSpaOperatingMode(ctx.propertyId).catch(
    () => 'STANDALONE' as const,
  );

  return (
    <SpaTherapistShell
      practitionerName={ctx.therapist?.displayName || (session?.user?.name as string | undefined) || null}
      locationName={ctx.therapist?.spaLocationName ?? null}
      operatingMode={operatingMode}
      canAccessConsultations={ctx.canAccessConsultations}
      isConsultant={Boolean(ctx.therapist?.isConsultant)}
      acceptingWalkIns={ctx.therapist?.acceptingWalkIns ?? true}
    >
      {children}
    </SpaTherapistShell>
  );
}
