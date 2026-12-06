'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BellRing, Download, X } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

const UPDATE_FEED = 'https://pms.zubplug.com.ng/api/desktop-update/LodgeCore.appinstaller';
const DISMISS_PREFIX = 'lodgecore-desktop-update-dismissed:';

function versionParts(value: string) {
  return value.split('.').map((part) => Number.parseInt(part, 10) || 0);
}

function isNewer(candidate: string, current: string) {
  const next = versionParts(candidate);
  const installed = versionParts(current);
  for (let index = 0; index < Math.max(next.length, installed.length); index += 1) {
    if ((next[index] ?? 0) !== (installed[index] ?? 0)) {
      return (next[index] ?? 0) > (installed[index] ?? 0);
    }
  }
  return false;
}

function readFeedVersion(xml: string) {
  return xml.match(/<AppInstaller\b[^>]*\bVersion=["']([^"']+)["']/i)?.[1] ?? null;
}

export default function DesktopUpdateBanner() {
  const { isDesktopMode, provider } = useLodgeCoreProvider();
  const pathname = usePathname();
  const [update, setUpdate] = useState<{ current: string; latest: string } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktopMode) return;
    let cancelled = false;

    const check = async () => {
      try {
        const currentResult = await provider.system?.getAppVersion?.();
        const current = typeof currentResult?.version === 'string' ? currentResult.version : '';
        if (!current) return;
        const response = await fetch(UPDATE_FEED, { cache: 'no-store' });
        if (!response.ok) return;
        const latest = readFeedVersion(await response.text());
        if (!latest || !isNewer(latest, current) || cancelled) return;
        setUpdate({ current, latest });
        const snoozedUntil = Number(localStorage.getItem(`${DISMISS_PREFIX}${latest}`) || 0);
        setDismissed(snoozedUntil > Date.now());
      } catch {
        // Update discovery is advisory. It must never affect offline startup.
      }
    };

    void check();
    const timer = window.setInterval(() => void check(), 6 * 60 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isDesktopMode, provider]);

  const isOperationalScreen = pathname.startsWith('/frontdesk') || pathname.startsWith('/pos');
  if (!update || dismissed) return null;

  const remindLater = () => {
    localStorage.setItem(`${DISMISS_PREFIX}${update.latest}`, String(Date.now() + 24 * 60 * 60 * 1000));
    setDismissed(true);
  };

  const openUpdate = async () => {
    setOpening(true);
    setUpdateError(null);
    try {
      const prepare = await provider.system?.prepareDesktopUpdate?.();
      if (prepare?.safe === false) {
        setUpdateError(prepare.error || 'The desktop could not prepare the local update safely.');
        return;
      }
      const result = await provider.system?.restartDesktopForUpdate?.();
      if (result?.success === false) {
        setUpdateError(result.error || 'The desktop could not start the update installer.');
      } else if (!result) {
        const fallback = await provider.system?.openDesktopUpdate?.();
        if (fallback?.success === false) window.open(UPDATE_FEED, '_blank', 'noopener,noreferrer');
      }
    } catch {
      setUpdateError('The update could not start. Your current operations remain available.');
    } finally {
      setOpening(false);
    }
  };

  if (isOperationalScreen) {
    return (
      <div className="pointer-events-none fixed right-3 bottom-3 z-[100] max-w-[280px]" role="status" aria-live="polite">
        <div className="pointer-events-auto rounded-xl border border-cyan-300/25 bg-slate-950/95 p-3 shadow-xl shadow-cyan-950/25 backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-cyan-400/15 p-1.5 text-cyan-300"><BellRing className="h-3.5 w-3.5" /></div>
            <p className="min-w-0 flex-1 text-xs font-semibold text-white">Update available · {update.latest}</p>
            <button type="button" onClick={remindLater} aria-label="Remind me tomorrow" className="rounded-md p-1 text-slate-500 hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
          </div>
          <p className="mt-2 text-[11px] leading-4 text-slate-400">You can continue working. Update this terminal when it is convenient. Windows may ask you to confirm.</p>
          {updateError && <p className="mt-2 text-[11px] leading-4 text-amber-200">{updateError}</p>}
          <button type="button" onClick={() => void openUpdate()} disabled={opening} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">
            <Download className="h-3.5 w-3.5" />{opening ? 'Preparing update…' : 'Update this terminal'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-x-4 top-4 z-[100] mx-auto max-w-3xl rounded-2xl border border-cyan-300/30 bg-slate-950/95 p-4 shadow-2xl shadow-cyan-950/30 backdrop-blur-xl" role="status" aria-live="polite">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-xl bg-cyan-400/15 p-2 text-cyan-300"><BellRing className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">LodgeCore update available</p>
          <p className="mt-1 text-xs leading-5 text-slate-300">
            Version {update.latest} is ready. You can continue working, or update this terminal when it is convenient. LodgeCore will protect your work during the restart, and Windows may ask you to confirm the installation.
          </p>
          {updateError && <p className="mt-2 text-xs leading-5 text-amber-200">{updateError}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void openUpdate()} disabled={opening} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">
              <Download className="h-3.5 w-3.5" />{opening ? 'Preparing update…' : 'Update this terminal'}
            </button>
            <button type="button" onClick={remindLater} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10">Remind me tomorrow</button>
          </div>
        </div>
        <button type="button" onClick={remindLater} aria-label="Dismiss update notice" className="rounded-lg p-1 text-slate-500 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
