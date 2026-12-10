'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BellRing, Download, X } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  DESKTOP_LAUNCHER_CLOSE_PREFIX,
  DESKTOP_UPDATE_DISMISS_PREFIX,
  DESKTOP_UPDATE_SNOOZE_MS,
  isDesktopOperationalRoute,
  isNewerVersion,
  readUpdateManifestVersion,
  shouldShowDesktopUpdateNotice,
} from './desktop-update-policy';

const UPDATE_FEED = 'https://pms.zubplug.com.ng/api/desktop-update/LodgeCore.update.json';

function readSnoozedUntil(version: string) {
  try {
    return Number(localStorage.getItem(`${DESKTOP_UPDATE_DISMISS_PREFIX}${version}`) || 0) || 0;
  } catch {
    return 0;
  }
}

function readLauncherClosed(version: string) {
  try {
    return sessionStorage.getItem(`${DESKTOP_LAUNCHER_CLOSE_PREFIX}${version}`) === '1';
  } catch {
    return false;
  }
}

export default function DesktopUpdateBanner() {
  const { isDesktopMode, provider } = useLodgeCoreProvider();
  const pathname = usePathname();
  const [update, setUpdate] = useState<{ current: string; latest: string } | null>(null);
  const [desktopMode, setDesktopMode] = useState<string | null>(null);
  const [snoozedUntilMs, setSnoozedUntilMs] = useState(0);
  const [launcherClosed, setLauncherClosed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktopMode) return;
    let cancelled = false;

    const check = async () => {
      try {
        const [currentResult, terminalStatus] = await Promise.all([
          provider.system?.getAppVersion?.(),
          provider.system?.getTerminalStatus?.().catch(() => null),
        ]);
        if (!cancelled && terminalStatus && typeof (terminalStatus as any).desktopMode === 'string') {
          setDesktopMode((terminalStatus as any).desktopMode);
        }
        const current = typeof currentResult?.version === 'string' ? currentResult.version : '';
        if (!current) return;
        const response = await fetch(UPDATE_FEED, { cache: 'no-store' });
        if (!response.ok) return;
        const latest = readUpdateManifestVersion(await response.json());
        if (!latest || !isNewerVersion(latest, current) || cancelled) return;
        setUpdate({ current, latest });
        setSnoozedUntilMs(readSnoozedUntil(latest));
        setLauncherClosed(readLauncherClosed(latest));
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

  const isOperationalScreen = isDesktopOperationalRoute(pathname, desktopMode);
  if (
    !update ||
    !shouldShowDesktopUpdateNotice({
      latestVersion: update.latest,
      isOperationalScreen,
      snoozedUntilMs: Math.max(snoozedUntilMs, readSnoozedUntil(update.latest)),
      launcherClosedForSession: launcherClosed || readLauncherClosed(update.latest),
    })
  ) {
    return null;
  }

  const remindLater = () => {
    const until = Date.now() + DESKTOP_UPDATE_SNOOZE_MS;
    try {
      localStorage.setItem(`${DESKTOP_UPDATE_DISMISS_PREFIX}${update.latest}`, String(until));
    } catch {
      /* ignore storage denial */
    }
    setSnoozedUntilMs(until);
  };

  // Closing the startup/launcher notice hides only the top banner for the
  // current WebView session so the compact workspace reminder remains visible.
  const closeLauncherBanner = () => {
    try {
      sessionStorage.setItem(`${DESKTOP_LAUNCHER_CLOSE_PREFIX}${update.latest}`, '1');
    } catch {
      /* ignore storage denial */
    }
    setLauncherClosed(true);
  };

  const openUpdate = async () => {
    setOpening(true);
    setUpdateError(null);
    setHandoffMessage(null);
    setDownloadProgress(0);
    const progressTimer = window.setInterval(() => {
      const statusPromise = provider.system?.getDesktopUpdateStatus?.();
      void statusPromise?.then((status) => {
        if (typeof status?.progress === 'number') setDownloadProgress(status.progress);
        if (status?.state === 'FAILED') setUpdateError(status.error || 'The package verification failed.');
      }).catch(() => undefined);
    }, 500);
    try {
      const prepare = await provider.system?.prepareDesktopUpdate?.();
      if (prepare?.safe === false) {
        setUpdateError(prepare.error || 'The desktop could not prepare the local update safely.');
        return;
      }
      const result = await provider.system?.restartDesktopForUpdate?.();
      if (result?.success === false) {
        const status = await provider.system?.getDesktopUpdateStatus?.().catch(() => null);
        setUpdateError(status?.error || result.error || 'The desktop could not start the update installer.');
      } else if (result?.installerOpened) {
        setHandoffMessage(result.message || 'Windows App Installer was opened. Complete the update in the Windows prompt.');
      } else if (!result) {
        const fallback = await provider.system?.openDesktopUpdate?.();
        if (fallback?.success === false) {
          const status = await provider.system?.getDesktopUpdateStatus?.().catch(() => null);
          setUpdateError(status?.error || 'The desktop could not start the local update installer.');
        } else if (fallback?.installerOpened) {
          setHandoffMessage(fallback.message || 'Windows App Installer was opened. Complete the update in the Windows prompt.');
        }
      }
    } catch (error) {
      const status = await provider.system?.getDesktopUpdateStatus?.().catch(() => null);
      const message = status?.error || (error instanceof Error ? error.message : null);
      setUpdateError(message || 'The update could not start. Your current operations remain available.');
    } finally {
      window.clearInterval(progressTimer);
      setOpening(false);
    }
  };

  const updateActionLabel = opening
    ? downloadProgress != null && downloadProgress < 100
      ? `Downloading update… ${downloadProgress}%`
      : 'Installing update…'
    : 'Update this terminal';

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
          {handoffMessage && <p className="mt-2 text-[11px] leading-4 text-emerald-200">{handoffMessage} LodgeCore will remain open and your offline work is protected.</p>}
          <button type="button" onClick={() => void openUpdate()} disabled={opening} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">
            <Download className="h-3.5 w-3.5" />{updateActionLabel}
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
          {handoffMessage && <p className="mt-2 text-xs leading-5 text-emerald-200">{handoffMessage} LodgeCore will remain open and your offline work is protected.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void openUpdate()} disabled={opening} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">
              <Download className="h-3.5 w-3.5" />{updateActionLabel}
            </button>
            <button type="button" onClick={remindLater} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10">Remind me tomorrow</button>
          </div>
        </div>
        <button type="button" onClick={closeLauncherBanner} aria-label="Close update notice" className="rounded-lg p-1 text-slate-500 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
