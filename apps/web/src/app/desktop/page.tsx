'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLodgeCoreProvider as useLodgeCore } from '@/lib/desktop/DataProviderContext';
import { Button } from '@/components/ui/button';
import PosApp from '@/components/pos/PosApp';
import { WorkspaceHub } from '@/components/desktop/WorkspaceHub';
import { WorkspacePinLogin } from '@/components/desktop/WorkspacePinLogin';
import { getWorkspaceForDesktopMode, rememberActiveWorkspace } from '@/lib/desktop/workspaces';
import {
  extractDesktopCapabilities,
  resolveSpaDesktopPostLoginRoute,
} from '@/lib/spa/workspace-access';
import { AlertTriangle, ServerOff, ShieldAlert, Loader2 } from 'lucide-react';

type TerminalState = {
  registrationState: 'UNREGISTERED' | 'ACTIVE' | 'CORRUPTED' | 'UNKNOWN';
  desktopMode?: 'FRONT_DESK' | 'POS' | 'POOL_POS' | 'SPA_RECEPTION' | 'SPA_POS' | 'UNKNOWN';
  enabledModules?: string[];
  error?: string;
  terminalId?: string;
  name?: string;
};

export default function DesktopEntryPage() {
  const router = useRouter();
  const { provider } = useLodgeCore();
  const [terminalState, setTerminalState] = useState<TerminalState | null>(null);
  const [forceHub, setForceHub] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('hub') === '1') {
        setForceHub(true);
      }
    }
    async function checkTerminal() {
      try {
        const res = await provider.system?.getTerminalStatus?.();
        if (!res) {
          setTerminalState({ registrationState: 'UNREGISTERED' });
          return;
        }
        setTerminalState(res as TerminalState);
      } catch (e: any) {
        console.error('[Desktop] Failed to get terminal status:', e);
        setTerminalState({ registrationState: 'UNREGISTERED', error: e?.message });
      }
    }
    checkTerminal();
  }, [provider]);

  // ── Loading ──────────────────────────────────────────────────────────────
  if (!terminalState) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-slate-50">
        <Loader2 className="h-10 w-10 animate-spin text-indigo-600" />
        <p className="text-slate-500 text-sm font-medium">Starting LodgeCore…</p>
      </div>
    );
  }

  // ── Not yet provisioned ──────────────────────────────────────────────────
  if (
    terminalState.registrationState === 'UNREGISTERED' ||
    terminalState.registrationState === 'UNKNOWN'
  ) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-6 p-8 bg-slate-50">
        <div className="flex flex-col items-center gap-3 max-w-md text-center">
          <div className="w-16 h-16 rounded-full bg-blue-50 flex items-center justify-center">
            <ServerOff className="h-8 w-8 text-blue-600" />
          </div>
          <h1 className="text-2xl font-bold text-slate-800">Terminal Not Set Up</h1>
          <p className="text-slate-500 text-sm leading-relaxed">
            This device has not been registered with LodgeCore Cloud yet.
            An administrator needs to provision it before use.
          </p>
          {terminalState.error && (
            <p className="text-xs text-slate-400 font-mono bg-slate-100 rounded px-3 py-1">
              {terminalState.error}
            </p>
          )}
        </div>
        <Button onClick={() => router.push('/desktop/provision')} size="lg" className="min-w-[200px]">
          Set Up This Terminal
        </Button>
      </div>
    );
  }

  // ── Corrupted credentials ────────────────────────────────────────────────
  if (terminalState.registrationState === 'CORRUPTED') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-6 p-8 bg-slate-50">
        <div className="flex flex-col items-center gap-3 max-w-md text-center">
          <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center">
            <ShieldAlert className="h-8 w-8 text-amber-500" />
          </div>
          <h1 className="text-2xl font-bold text-slate-800">Terminal Credential Lost</h1>
          <p className="text-slate-500 text-sm leading-relaxed">
            This terminal was previously registered but its security credential is missing —
            likely due to a reinstall or system reset. Re-provision the device to restore access.
          </p>
        </div>
        <div className="flex flex-col gap-3 min-w-[200px]">
          <Button onClick={() => router.push('/desktop/provision')} size="lg">
            Re-Provision Terminal
          </Button>
          <Button variant="outline" size="sm" onClick={() => setTerminalState(null)}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  // ── Outlet not configured ────────────────────────────────────────────────
  if (terminalState.desktopMode === 'UNKNOWN') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-6 p-8 bg-slate-50">
        <div className="flex flex-col items-center gap-3 max-w-md text-center">
          <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center">
            <AlertTriangle className="h-8 w-8 text-red-500" />
          </div>
          <h1 className="text-2xl font-bold text-slate-800">Outlet Not Configured</h1>
          <p className="text-slate-500 text-sm leading-relaxed">
            This terminal is registered but its outlet type is not recognised.
            Contact your LodgeCore administrator to assign the correct outlet.
          </p>
        </div>
        <Button variant="outline" onClick={() => router.push('/desktop/provision')} size="lg">
          Re-Provision
        </Button>
      </div>
    );
  }

  // Explicit hub request (?hub=1)
  if (forceHub) {
    return (
      <WorkspaceHub
        terminalName={terminalState.name}
        terminalMode={terminalState.desktopMode}
        enabledModules={Array.isArray(terminalState.enabledModules) ? terminalState.enabledModules : []}
      />
    );
  }

  // Preserve zero-regression in-place boot for provisioned Restaurant/Bar POS
  // terminals (avoids WebView2 routing stall and double PIN prompts). Staff can
  // still switch to any authorized workspace via "Workspaces" in PosSidebar.
  if (terminalState.desktopMode === 'POS') {
    return <PosApp />;
  }

  // Provisioned FRONT_DESK, SPA_POS, SPA_RECEPTION, and POOL_POS terminals open
  // directly into their own branded offline PIN login screen (with the Workspaces
  // switcher button in the header).
  const matchedWorkspace = getWorkspaceForDesktopMode(terminalState.desktopMode);
  if (matchedWorkspace) {
    return (
      <WorkspacePinLogin
        workspaceId={matchedWorkspace.id}
        showHubLink={true}
        onAuthenticated={async (staff) => {
          const isSpaTerminal =
            matchedWorkspace.id === 'spa-pos' || matchedWorkspace.id === 'spa-reception';
          if (isSpaTerminal) {
            let rawSession: unknown = null;
            try {
              const sessionRes = await provider.auth.getSession();
              const parsed =
                typeof sessionRes === 'string' ? JSON.parse(sessionRes) : sessionRes;
              rawSession = parsed?.data || parsed;
            } catch {
              rawSession = null;
            }
            const s = (rawSession && typeof rawSession === 'object'
              ? (rawSession as Record<string, unknown>)
              : {}) as Record<string, unknown>;
            const role = String(
              s.role || s.Role || staff?.role || staff?.position || '',
            );
            const capabilities = extractDesktopCapabilities(rawSession);
            const target = resolveSpaDesktopPostLoginRoute({
              role,
              capabilities,
              terminalWorkspace: matchedWorkspace.id as 'spa-pos' | 'spa-reception',
            });
            rememberActiveWorkspace(target.workspaceId);
            router.push(target.href);
            return;
          }
          rememberActiveWorkspace(matchedWorkspace.id);
          router.push(matchedWorkspace.entryRoute);
        }}
      />
    );
  }

  // Fallback → Independent Workspace Selection Hub
  return (
    <WorkspaceHub
      terminalName={terminalState.name}
      terminalMode={terminalState.desktopMode}
      enabledModules={Array.isArray(terminalState.enabledModules) ? terminalState.enabledModules : []}
    />
  );
}

