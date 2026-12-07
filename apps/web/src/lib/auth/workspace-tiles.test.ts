import { describe, expect, it } from 'vitest';
import { filterWorkspaceTiles } from './workspace-tiles';

const ALL_MODULES = ['MODULE_PMS', 'MODULE_OPERATIONS', 'MODULE_ENTERPRISE'] as const;

describe('workspace-tiles role & capability visibility', () => {
  it('allows ACCOUNTANT to switch between Finance, Cash Management, and Night Audit on Hub and Switcher', () => {
    const hubHrefs = filterWorkspaceTiles({
      surface: 'hub',
      role: 'ACCOUNTANT',
      capabilities: [],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    const switcherHrefs = filterWorkspaceTiles({
      surface: 'switcher',
      role: 'ACCOUNTANT',
      capabilities: [],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    expect(hubHrefs).toEqual(expect.arrayContaining(['/accountant', '/cash-management', '/night-audit']));
    expect(switcherHrefs).toEqual(expect.arrayContaining(['/accountant', '/cash-management', '/night-audit']));
  });

  it('allows GENERAL_CASHIER to switch between Cash Management and Night Audit without exposing Accountant workspace', () => {
    const switcherHrefs = filterWorkspaceTiles({
      surface: 'switcher',
      role: 'GENERAL_CASHIER',
      capabilities: [],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    expect(switcherHrefs).toEqual(expect.arrayContaining(['/cash-management', '/night-audit']));
    expect(switcherHrefs).not.toContain('/accountant');
    expect(switcherHrefs).not.toContain('/frontdesk');
  });

  it('respects module entitlements before showing Night Audit or Accounting tiles', () => {
    const opsOnly = filterWorkspaceTiles({
      surface: 'switcher',
      role: 'ACCOUNTANT',
      capabilities: ['ACCESS_NIGHT_AUDIT'],
      enabledModules: ['MODULE_OPERATIONS'],
    }).map((tile) => tile.href);

    expect(opsOnly).toContain('/accountant');
    expect(opsOnly).not.toContain('/night-audit');
    expect(opsOnly).not.toContain('/cash-management');
  });
});
