'use client';

import React, { useEffect, useState } from 'react';
import { WorkspaceHub } from '@/components/desktop/WorkspaceHub';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';

export default function DesktopWorkspacesHubPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();
  const [meta, setMeta] = useState<{
    terminalName?: string;
    terminalMode?: string;
    propertyName?: string;
    enabledModules?: string[];
  }>({});

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [status, propsRes] = await Promise.all([
          provider.system?.getTerminalStatus?.().catch(() => null),
          isDesktopMode ? provider.properties.list().catch(() => null) : Promise.resolve(null),
        ]);
        if (!active) return;
        const propList = Array.isArray(propsRes?.data)
          ? propsRes.data
          : Array.isArray(propsRes)
            ? propsRes
            : [];
        const matched = propList.find((p: any) => p.id === (status as any)?.propertyId) ?? propList[0];
        setMeta({
          terminalName: (status as any)?.name,
          terminalMode: (status as any)?.desktopMode,
          propertyName: matched?.name,
          enabledModules: Array.isArray((status as any)?.enabledModules)
            ? (status as any).enabledModules
            : [],
        });
      } catch {
        // Safe offline fallback
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [provider, isDesktopMode]);

  const role = (session?.user as any)?.role ?? null;

  return (
    <WorkspaceHub
      terminalName={meta.terminalName}
      terminalMode={meta.terminalMode}
      propertyName={meta.propertyName}
      enabledModules={meta.enabledModules}
      activeUserRole={role}
    />
  );
}
