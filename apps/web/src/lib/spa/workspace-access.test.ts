import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDesktopCapabilities,
  resolveSpaDesktopPostLoginRoute,
  resolveSpaWorkspaceAccess,
} from './workspace-access';

test('Config 1: Receptionist only -> Reception Desk only', () => {
  const a = resolveSpaWorkspaceAccess({
    role: 'SPA_RECEPTIONIST',
    capabilities: ['ACCESS_SPA', 'spa.appointments.view', 'spa.appointments.manage'],
  });
  assert.equal(a.canAccessDesk, true);
  assert.equal(a.canAccessPos, false);
  assert.equal(a.isCombinedDeskAndPos, false);
  assert.equal(a.defaultWorkspaceHref, '/spa-desk');
  assert.deepEqual(a.workspaces.map((w) => w.id), ['desk']);
});

test('Config 2: Cashier only -> Cashier POS only', () => {
  const a = resolveSpaWorkspaceAccess({
    role: 'SPA_CASHIER',
    capabilities: ['ACCESS_SPA', 'ACCESS_POS', 'spa.pos.operate'],
  });
  assert.equal(a.canAccessDesk, false);
  assert.equal(a.canAccessPos, true);
  assert.equal(a.isCombinedDeskAndPos, false);
  assert.equal(a.canRefund, false);
  assert.equal(a.defaultWorkspaceHref, '/spa-pos');
  assert.deepEqual(a.workspaces.map((w) => w.id), ['pos']);
});

test('Config 3: Receptionist + Cashier -> Combined Terminal default', () => {
  const combinedByRole = resolveSpaWorkspaceAccess({
    role: 'SPA_FRONT_DESK',
    capabilities: ['ACCESS_SPA', 'ACCESS_POS', 'spa.appointments.view', 'spa.appointments.manage', 'spa.pos.operate'],
  });
  assert.equal(combinedByRole.isCombinedDeskAndPos, true);
  assert.equal(combinedByRole.defaultWorkspaceHref, '/spa-pos');
  assert.equal(combinedByRole.workspaces[0]?.label, 'Combined Terminal');

  const combinedByPerms = resolveSpaWorkspaceAccess({
    role: 'SPA_RECEPTIONIST',
    capabilities: ['ACCESS_SPA', 'spa.appointments.manage', 'spa.pos.operate'],
  });
  assert.equal(combinedByPerms.isCombinedDeskAndPos, true);
  assert.equal(combinedByPerms.defaultWorkspaceHref, '/spa-pos');
  assert.equal(combinedByPerms.workspaces[0]?.label, 'Combined Terminal');
});

test('Config 4: Manager with reception permissions only -> Admin + Desk, NO POS', () => {
  const a = resolveSpaWorkspaceAccess({
    role: 'SPA_MANAGER',
    capabilities: ['ACCESS_SPA', 'spa.appointments.manage', 'spa.reports.view'],
  });
  assert.equal(a.canAccessAdmin, true);
  assert.equal(a.canAccessDesk, true);
  assert.equal(a.canAccessPos, false);
});

test('Config 5: Manager with cashier permissions only -> explicitly granted POS', () => {
  const a = resolveSpaWorkspaceAccess({
    role: 'SPA_MANAGER',
    capabilities: ['ACCESS_SPA', 'spa.pos.operate', 'spa.reports.view'],
  });
  assert.equal(a.canAccessAdmin, true);
  assert.equal(a.canAccessPos, true);
  assert.equal(a.canRefund, false);
});

test('Config 6: Manager with BOTH reception and cashier permissions -> Combined Terminal + Desk + Admin', () => {
  const a = resolveSpaWorkspaceAccess({
    role: 'SPA_MANAGER',
    capabilities: ['ACCESS_SPA', 'spa.appointments.manage', 'spa.pos.operate', 'spa.pos.refund'],
  });
  assert.equal(a.canAccessAdmin, true);
  assert.equal(a.canAccessDesk, true);
  assert.equal(a.canAccessPos, true);
  assert.equal(a.canRefund, true);
  assert.equal(a.isCombinedDeskAndPos, true);
  assert.equal(a.workspaces[0]?.label, 'Combined Terminal');
});

test('Config 7: Administrator WITHOUT POS permissions -> Admin only, NO POS', () => {
  const a = resolveSpaWorkspaceAccess({
    role: 'SUPER_ADMIN',
    isLodgeCoreAdmin: true,
    capabilities: ['ACCESS_SPA', 'spa.dashboard.view', 'spa.settings.manage'],
  });
  assert.equal(a.canAccessAdmin, true);
  assert.equal(a.canAccessPos, false);
  assert.equal(a.canRefund, false);
  assert.ok(!a.workspaces.some((w) => w.id === 'pos'));
});

test('Desktop extracts camelCase and PascalCase permissions into capabilities', () => {
  assert.deepEqual(
    extractDesktopCapabilities({ Permissions: ['ACCESS_SPA', 'spa.pos.operate', ''] }),
    ['ACCESS_SPA', 'spa.pos.operate'],
  );
  assert.deepEqual(
    extractDesktopCapabilities({ permissions: ['spa.appointments.manage', 'spa.pos.refund'] }),
    ['spa.appointments.manage', 'spa.pos.refund'],
  );
  assert.equal(extractDesktopCapabilities({ permissions: [] }), undefined);
  assert.equal(extractDesktopCapabilities(null), undefined);
});

test('Desktop post-PIN routing handles built-in and custom combined roles', () => {
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_FRONT_DESK',
      capabilities: undefined,
      terminalWorkspace: 'spa-reception',
    }),
    { workspaceId: 'spa-pos', href: '/spa-pos' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_RECEPTIONIST',
      capabilities: ['ACCESS_SPA', 'spa.appointments.manage', 'spa.pos.operate'],
      terminalWorkspace: 'spa-reception',
    }),
    { workspaceId: 'spa-pos', href: '/spa-pos' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_RECEPTIONIST',
      capabilities: ['ACCESS_SPA', 'spa.appointments.manage', 'spa.pos.operate'],
      terminalWorkspace: 'spa-pos',
    }),
    { workspaceId: 'spa-pos', href: '/spa-pos' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_RECEPTIONIST',
      capabilities: ['ACCESS_SPA', 'spa.appointments.manage'],
      terminalWorkspace: 'spa-pos',
    }),
    { workspaceId: 'spa-reception', href: '/spa-desk' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_CASHIER',
      capabilities: undefined,
      terminalWorkspace: 'spa-reception',
    }),
    { workspaceId: 'spa-pos', href: '/spa-pos' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_MANAGER',
      capabilities: ['ACCESS_SPA', 'spa.appointments.manage'],
      terminalWorkspace: 'spa-pos',
    }),
    { workspaceId: 'spa-reception', href: '/spa-desk' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_MANAGER',
      capabilities: ['ACCESS_SPA', 'spa.appointments.manage', 'spa.pos.operate'],
      terminalWorkspace: 'spa-pos',
    }),
    { workspaceId: 'spa-pos', href: '/spa-pos' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_MANAGER',
      capabilities: ['ACCESS_SPA', 'spa.appointments.manage', 'spa.pos.operate'],
      terminalWorkspace: 'spa-reception',
    }),
    { workspaceId: 'spa-reception', href: '/spa-desk' },
  );
  // Offline terminals stay strictly on operational routes (/spa-pos or /spa-desk),
  // never falling back to online management/staff pages (/spa, /spa/my-schedule, /spa/inventory).
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_MANAGER',
      capabilities: ['ACCESS_SPA', 'spa.dashboard.view', 'spa.settings.manage'],
      terminalWorkspace: 'spa-pos',
    }),
    { workspaceId: 'spa-reception', href: '/spa-desk' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_THERAPIST',
      capabilities: ['spa.sessions.execute'],
      terminalWorkspace: 'spa-reception',
    }),
    { workspaceId: 'spa-reception', href: '/spa-desk' },
  );
  assert.deepEqual(
    resolveSpaDesktopPostLoginRoute({
      role: 'SPA_STOCK_KEEPER',
      capabilities: ['spa.inventory.manage'],
      terminalWorkspace: 'spa-pos',
    }),
    { workspaceId: 'spa-pos', href: '/spa-pos' },
  );
});
