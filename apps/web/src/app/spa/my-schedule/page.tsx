'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';

/**
 * Legacy route retired in favor of the dedicated `/spa/therapist` workspace.
 * Redirects practitioners to `/spa/therapist/treatments` and managers/staff to `/spa/live`.
 */
export default function LegacySpaMyScheduleRedirect() {
  const router = useRouter();
  const { data: session, status } = useLodgeCoreSession();

  useEffect(() => {
    if (status === 'loading') return;
    const role = String((session?.user as { role?: string } | undefined)?.role || '').toUpperCase();
    if (role === 'SPA_THERAPIST') {
      router.replace('/spa/therapist/treatments');
    } else {
      router.replace('/spa/live');
    }
  }, [router, session, status]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center p-6 text-sm text-slate-400">
      Redirecting to the appropriate workspace…
    </div>
  );
}
