import { describe, expect, it } from 'vitest';
import {
  DESKTOP_UPDATE_SNOOZE_MS,
  isDesktopOperationalRoute,
  isNewerVersion,
  readAppInstallerVersion,
  readUpdateManifestVersion,
  shouldShowDesktopUpdateNotice,
} from './desktop-update-policy';

describe('desktop-update-policy', () => {
  it('distinguishes launcher routes from active operational workspaces', () => {
    expect(isDesktopOperationalRoute('/desktop', 'FRONT_DESK')).toBe(false);
    expect(isDesktopOperationalRoute('/desktop/provision', 'FRONT_DESK')).toBe(false);
    expect(isDesktopOperationalRoute('/desktop/setup-sync', 'FRONT_DESK')).toBe(false);

    expect(isDesktopOperationalRoute('/desktop', 'POS')).toBe(true);
    expect(isDesktopOperationalRoute('/frontdesk', 'FRONT_DESK')).toBe(true);
    expect(isDesktopOperationalRoute('/pos', 'POS')).toBe(true);
    expect(isDesktopOperationalRoute('/night-audit', 'FRONT_DESK')).toBe(true);
  });

  it('hides only the launcher banner on X close while keeping the workspace card visible', () => {
    expect(
      shouldShowDesktopUpdateNotice({
        latestVersion: '1.2.129.0',
        isOperationalScreen: false,
        snoozedUntilMs: 0,
        launcherClosedForSession: true,
        nowMs: 1_000,
      }),
    ).toBe(false);

    expect(
      shouldShowDesktopUpdateNotice({
        latestVersion: '1.2.129.0',
        isOperationalScreen: true,
        snoozedUntilMs: 0,
        launcherClosedForSession: true,
        nowMs: 1_000,
      }),
    ).toBe(true);
  });

  it('snoozes both launcher and workspace notices for 24 hours on Remind me tomorrow and re-shows after expiry', () => {
    const startMs = 1_000_000;
    const snoozedUntilMs = startMs + DESKTOP_UPDATE_SNOOZE_MS;

    expect(
      shouldShowDesktopUpdateNotice({
        latestVersion: '1.2.129.0',
        isOperationalScreen: false,
        snoozedUntilMs,
        launcherClosedForSession: false,
        nowMs: startMs + 60_000,
      }),
    ).toBe(false);

    expect(
      shouldShowDesktopUpdateNotice({
        latestVersion: '1.2.129.0',
        isOperationalScreen: true,
        snoozedUntilMs,
        launcherClosedForSession: false,
        nowMs: startMs + 60_000,
      }),
    ).toBe(false);

    expect(
      shouldShowDesktopUpdateNotice({
        latestVersion: '1.2.129.0',
        isOperationalScreen: true,
        snoozedUntilMs,
        launcherClosedForSession: false,
        nowMs: snoozedUntilMs + 1,
      }),
    ).toBe(true);
  });

  it('parses appinstaller XML version and compares semantic versions', () => {
    const xml = '<AppInstaller Uri="https://example.com" Version="1.2.129.0"></AppInstaller>';
    expect(readAppInstallerVersion(xml)).toBe('1.2.129.0');
    expect(isNewerVersion('1.2.129.0', '1.2.128')).toBe(true);
    expect(isNewerVersion('1.2.128.0', '1.2.128')).toBe(false);
  });

  it('reads the direct MSIX update manifest version', () => {
    expect(readUpdateManifestVersion({ version: '1.2.143.0', packages: [] })).toBe('1.2.143.0');
    expect(readUpdateManifestVersion({ version: '' })).toBeNull();
  });
});
