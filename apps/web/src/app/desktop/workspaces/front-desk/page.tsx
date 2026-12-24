'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { WorkspacePinLogin } from '@/components/desktop/WorkspacePinLogin';
import { getWorkspaceById, rememberActiveWorkspace } from '@/lib/desktop/workspaces';

export default function FrontDeskWorkspaceLoginPage() {
  const router = useRouter();
  const [nextRoute, setNextRoute] = useState('/frontdesk');
  const [workspaceId, setWorkspaceId] = useState<'front-desk' | 'laundry'>('front-desk');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('next');
    if (requested && requested.startsWith('/')) {
      setNextRoute(requested);
      if (requested.startsWith('/laundry')) {
        setWorkspaceId('laundry');
      }
    }
  }, []);

  return (
    <WorkspacePinLogin
      workspaceId={workspaceId}
      onAuthenticated={() => {
        rememberActiveWorkspace(workspaceId);
        const fallback = getWorkspaceById(workspaceId).entryRoute;
        router.push(nextRoute || fallback);
      }}
    />
  );
}
