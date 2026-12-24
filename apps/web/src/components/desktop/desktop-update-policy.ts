export const DESKTOP_UPDATE_DISMISS_PREFIX = 'lodgecore-desktop-update-dismissed:';
export const DESKTOP_LAUNCHER_CLOSE_PREFIX = 'lodgecore-desktop-launcher-closed:';
export const DESKTOP_UPDATE_SNOOZE_MS = 24 * 60 * 60 * 1000;

export function versionParts(value: string) {
  return value.split('.').map((part) => Number.parseInt(part, 10) || 0);
}

export function isNewerVersion(candidate: string, current: string) {
  const next = versionParts(candidate);
  const installed = versionParts(current);
  for (let index = 0; index < Math.max(next.length, installed.length); index += 1) {
    if ((next[index] ?? 0) !== (installed[index] ?? 0)) {
      return (next[index] ?? 0) > (installed[index] ?? 0);
    }
  }
  return false;
}

export function readAppInstallerVersion(xml: string) {
  return xml.match(/<AppInstaller\b[^>]*\bVersion=["']([^"']+)["']/i)?.[1] ?? null;
}

export function readUpdateManifestVersion(payload: unknown) {
  if (!payload || typeof payload !== 'object') return null;
  const version = (payload as { version?: unknown }).version;
  return typeof version === 'string' && version.trim() ? version : null;
}

/**
 * Operational workspaces use the compact bottom-right update card instead of the
 * full-width top launcher banner so active Front Desk, POS, Cash, and Night Audit
 * headers remain unobstructed.
 */
export function isDesktopOperationalRoute(pathname: string, desktopMode?: string | null) {
  if (pathname === '/desktop' && String(desktopMode || '').toUpperCase() === 'POS') {
    return true;
  }
  return (
    pathname.startsWith('/frontdesk') ||
    pathname.startsWith('/pos') ||
    pathname.startsWith('/desktop/pos') ||
    pathname.startsWith('/desktop/workspaces') ||
    pathname.startsWith('/spa') ||
    pathname.startsWith('/housekeeping') ||
    pathname.startsWith('/maintenance') ||
    pathname.startsWith('/cash-management') ||
    pathname.startsWith('/accountant') ||
    pathname.startsWith('/night-audit') ||
    pathname.startsWith('/hub')
  );
}

export function shouldShowDesktopUpdateNotice(params: {
  latestVersion: string;
  isOperationalScreen: boolean;
  snoozedUntilMs: number;
  launcherClosedForSession: boolean;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  if (params.snoozedUntilMs > nowMs) {
    return false;
  }
  if (!params.isOperationalScreen && params.launcherClosedForSession) {
    return false;
  }
  return true;
}
