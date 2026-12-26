import { describe, expect, it } from 'vitest';
import {
  canAccessSettingsRoute,
  formatRoleDisplay,
  getFirstName,
  getInitials,
  resolveAutoRedirectHref,
  resolveHubWorkspaces,
  sortHubWorkspaces,
} from './hub-workspaces';

const ALL_MODULES = [
  'MODULE_PMS',
  'MODULE_OPERATIONS',
  'MODULE_ENTERPRISE',
  'MODULE_ADVANCED_INVENTORY',
  'MODULE_SPA_CORE',
] as const;

describe('hub-workspaces online web resolution and routing', () => {
  it('auto-redirects any user with exactly one authorized workspace even if pick=1', () => {
    const workspaces = resolveHubWorkspaces({
      role: 'HOUSEKEEPER',
      capabilities: ['ACCESS_HOUSEKEEPING'],
      enabledModules: ['MODULE_OPERATIONS'],
    });

    expect(workspaces).toHaveLength(1);
    expect(workspaces[0].href).toBe('/housekeeping');
    expect(workspaces[0].isDefault).toBe(true);
    expect(
      resolveAutoRedirectHref({
        workspaces,
        isPickerRequested: true,
        isSpaDomain: false,
        role: 'HOUSEKEEPER',
        capabilities: ['ACCESS_HOUSEKEEPING'],
      }),
    ).toBe('/housekeeping');
  });

  it('honors RECEPTIONIST initial-login redirect while allowing ?pick=1 when multiple tiles match', () => {
    const workspaces = resolveHubWorkspaces({
      role: 'RECEPTIONIST',
      capabilities: ['ACCESS_FRONT_DESK'],
      enabledModules: ['MODULE_PMS'],
    });

    expect(workspaces.map((w) => w.href)).toEqual(['/frontdesk', '/sync-center']);
    expect(workspaces[0].isDefault).toBe(true);
    expect(
      resolveAutoRedirectHref({
        workspaces,
        isPickerRequested: false,
        isSpaDomain: false,
        role: 'RECEPTIONIST',
        capabilities: ['ACCESS_FRONT_DESK'],
      }),
    ).toBe('/frontdesk');
    expect(
      resolveAutoRedirectHref({
        workspaces,
        isPickerRequested: true,
        isSpaDomain: false,
        role: 'RECEPTIONIST',
        capabilities: ['ACCESS_FRONT_DESK'],
      }),
    ).toBeNull();
  });

  it('shows multi-workspace selector for ACCOUNTANT with default marked on Finance & Accounting', () => {
    const workspaces = resolveHubWorkspaces({
      role: 'ACCOUNTANT',
      capabilities: ['ACCESS_ACCOUNTING', 'ACCESS_NIGHT_AUDIT'],
      enabledModules: ALL_MODULES,
    });

    expect(workspaces.map((w) => w.href)).toEqual(['/accountant', '/hr', '/night-audit']);
    expect(workspaces.find((w) => w.href === '/accountant')?.isDefault).toBe(true);
    expect(
      resolveAutoRedirectHref({
        workspaces,
        isPickerRequested: false,
        isSpaDomain: false,
        role: 'ACCOUNTANT',
        capabilities: ['ACCESS_ACCOUNTING', 'ACCESS_NIGHT_AUDIT'],
      }),
    ).toBeNull();
  });

  it('keeps Spa as a single clean workspace tile for multi-role administrators', () => {
    const workspaces = resolveHubWorkspaces({
      role: 'GENERAL_MANAGER',
      capabilities: ['ACCESS_MANAGEMENT', 'ACCESS_SPA'],
      enabledModules: ['MODULE_PMS', 'MODULE_SPA_CORE'],
    });

    const spaTiles = workspaces.filter((w) => w.id === 'spa');
    expect(spaTiles).toHaveLength(1);
    expect(spaTiles[0].href).toBe('/spa');
    expect(spaTiles[0].label).toBe('Spa & Wellness');
  });

  it('preserves direct landing route for specialized single-role Spa staff', () => {
    const therapist = resolveHubWorkspaces({
      role: 'SPA_THERAPIST',
      capabilities: ['spa.sessions.execute'],
      enabledModules: ['MODULE_SPA_CORE'],
    });
    expect(therapist.map((w) => w.href)).toEqual(['/spa/my-schedule']);

    const receptionist = resolveHubWorkspaces({
      role: 'SPA_RECEPTIONIST',
      capabilities: ['ACCESS_SPA', 'spa.appointments.view'],
      enabledModules: ['MODULE_SPA_CORE'],
    });
    expect(receptionist.map((w) => w.href)).toEqual(['/spa-desk']);
  });

  it('resolves hub picker access for platform admins with HQ and marks HQ default on initial login', () => {
    const workspaces = resolveHubWorkspaces({
      role: 'SUPER_ADMIN',
      capabilities: ['ACCESS_MANAGEMENT'],
      isLodgeCoreAdmin: true,
      enabledModules: ['MODULE_PMS'],
    });

    expect(workspaces[0].href).toBe('/hq');
    expect(workspaces[0].isDefault).toBe(true);
    expect(
      resolveAutoRedirectHref({
        workspaces,
        isPickerRequested: false,
        isSpaDomain: false,
        role: 'SUPER_ADMIN',
        isLodgeCoreAdmin: true,
      }),
    ).toBe('/hq');
    expect(
      resolveAutoRedirectHref({
        workspaces,
        isPickerRequested: true,
        isSpaDomain: false,
        role: 'SUPER_ADMIN',
        isLodgeCoreAdmin: true,
      }),
    ).toBeNull();
  });

  it('sorts default first and last-used second without modifying isDefault', () => {
    const workspaces = resolveHubWorkspaces({
      role: 'ACCOUNTANT',
      capabilities: ['ACCESS_ACCOUNTING'],
      enabledModules: ALL_MODULES,
    });
    const sorted = sortHubWorkspaces(workspaces, '/night-audit');

    expect(sorted.map((w) => w.href)).toEqual(['/accountant', '/night-audit', '/hr']);
    expect(sorted[0].isDefault).toBe(true);
    expect(sorted[1].isDefault).toBe(false);
  });

  it('resolves settings links strictly to authorized routes', () => {
    expect(
      canAccessSettingsRoute({
        role: 'GENERAL_MANAGER',
        enabledModules: ['MODULE_PMS'],
      }),
    ).toEqual({ href: '/settings', label: 'Account Settings' });

    expect(
      canAccessSettingsRoute({
        role: 'SPA_MANAGER',
        enabledModules: ['MODULE_SPA_CORE'],
      }),
    ).toEqual({ href: '/spa/settings', label: 'Spa Settings' });

    expect(
      canAccessSettingsRoute({
        role: 'ACCOUNTANT',
        enabledModules: ['MODULE_PMS', 'MODULE_OPERATIONS'],
      }).href,
    ).toBeNull();
  });

  it('formats greeting names, initials, and role labels cleanly', () => {
    expect(getFirstName('Adaeze Okafor', 'ada@example.com')).toBe('Adaeze');
    expect(getFirstName('', 'tunde.balogun@example.com')).toBe('Tunde');
    expect(getInitials('Adaeze Okafor')).toBe('AO');
    expect(getInitials('Solo')).toBe('SO');
    expect(formatRoleDisplay('SPA_FRONT_DESK')).toBe('Reception + Cashier');
    expect(formatRoleDisplay('GENERAL_CASHIER')).toBe('General Cashier');
  });
});
