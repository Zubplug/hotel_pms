import { describe, expect, it } from 'vitest';
import { filterWorkspaceTiles } from './workspace-tiles';

const ALL_MODULES = ['MODULE_PMS', 'MODULE_OPERATIONS', 'MODULE_ENTERPRISE'] as const;

describe('workspace-tiles role & capability visibility', () => {
  it('limits ACCOUNTANT on Hub and Switcher to Finance, HR and Night Audit', () => {
    const hubHrefs = filterWorkspaceTiles({
      surface: 'hub',
      role: 'ACCOUNTANT',
      capabilities: ['ACCESS_FRONT_DESK', 'ACCESS_POS', 'ACCESS_CASH_MANAGEMENT', 'ACCESS_REPORTS'],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    const switcherHrefs = filterWorkspaceTiles({
      surface: 'switcher',
      role: 'ACCOUNTANT',
      capabilities: ['ACCESS_FRONT_DESK', 'ACCESS_POS', 'ACCESS_CASH_MANAGEMENT', 'ACCESS_REPORTS'],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    expect(hubHrefs).toEqual(['/accountant', '/hr', '/night-audit']);
    expect(switcherHrefs).toEqual(['/accountant', '/hr', '/night-audit']);
  });

  it('limits GENERAL_CASHIER on Hub and Switcher to Cash Management, HR and Night Audit', () => {
    const hubHrefs = filterWorkspaceTiles({
      surface: 'hub',
      role: 'GENERAL_CASHIER',
      capabilities: ['ACCESS_INVENTORY', 'ACCESS_REPORTS', 'ACCESS_FRONT_DESK'],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    const switcherHrefs = filterWorkspaceTiles({
      surface: 'switcher',
      role: 'GENERAL_CASHIER',
      capabilities: ['ACCESS_INVENTORY', 'ACCESS_REPORTS', 'ACCESS_FRONT_DESK'],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    expect(hubHrefs).toEqual(['/cash-management', '/hr', '/night-audit']);
    expect(switcherHrefs).toEqual(['/cash-management', '/hr', '/night-audit']);
  });

  it('limits NIGHT_AUDITOR on Hub and Switcher to Cash Management and Night Audit', () => {
    const hubHrefs = filterWorkspaceTiles({
      surface: 'hub',
      role: 'NIGHT_AUDITOR',
      capabilities: ['ACCESS_FRONT_DESK', 'ACCESS_POS', 'ACCESS_CASH_MANAGEMENT', 'ACCESS_NIGHT_AUDIT'],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    const switcherHrefs = filterWorkspaceTiles({
      surface: 'switcher',
      role: 'NIGHT_AUDITOR',
      capabilities: ['ACCESS_FRONT_DESK', 'ACCESS_POS', 'ACCESS_CASH_MANAGEMENT', 'ACCESS_NIGHT_AUDIT'],
      enabledModules: ALL_MODULES,
    }).map((tile) => tile.href);

    expect(hubHrefs).toEqual(['/cash-management', '/night-audit']);
    expect(switcherHrefs).toEqual(['/cash-management', '/night-audit']);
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
