import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DESKTOP_WORKSPACES,
  classifyOfflinePaymentMethod,
  doesOutboxEventBelongToWorkspace,
  getWorkspaceById,
  getWorkspaceForDesktopMode,
  isRoleAuthorizedForWorkspace,
  summarizeWorkspaceSync,
} from './workspaces';

const ROOT = path.resolve(__dirname, '../../../../..');

test('Desktop Workspaces: All four primary workspaces are independently registered with unique routes', () => {
  const requiredIds = ['front-desk', 'pms-pos', 'spa-pos', 'pool-pos'] as const;
  const loginRoutes = new Set<string>();
  const entryRoutes = new Set<string>();

  for (const id of requiredIds) {
    const ws = getWorkspaceById(id);
    assert.equal(ws.id, id);
    assert.equal(ws.primary, true);
    assert.ok(ws.name.length > 0);
    assert.ok(ws.subtitle.length > 0);
    assert.ok(ws.loginRoute.startsWith('/desktop/workspaces/'));
    assert.ok(ws.allowedRoles.length > 0);
    assert.ok(!loginRoutes.has(ws.loginRoute), `Duplicate login route ${ws.loginRoute}`);
    assert.ok(!entryRoutes.has(ws.entryRoute), `Duplicate entry route ${ws.entryRoute}`);
    loginRoutes.add(ws.loginRoute);
    entryRoutes.add(ws.entryRoute);
  }

  assert.equal(getWorkspaceForDesktopMode('FRONT_DESK')?.id, 'front-desk');
  assert.equal(getWorkspaceForDesktopMode('POS')?.id, 'pms-pos');
  assert.equal(getWorkspaceForDesktopMode('SPA_POS')?.id, 'spa-pos');
  assert.equal(getWorkspaceForDesktopMode('POOL_POS')?.id, 'pool-pos');
  assert.equal(getWorkspaceForDesktopMode('SPA_RECEPTION')?.id, 'spa-reception');
});

test('Desktop Workspaces: Role authorization isolates staff access per workspace', () => {
  const frontDesk = getWorkspaceById('front-desk');
  const pmsPos = getWorkspaceById('pms-pos');
  const spaPos = getWorkspaceById('spa-pos');
  const poolPos = getWorkspaceById('pool-pos');

  assert.equal(isRoleAuthorizedForWorkspace('RECEPTIONIST', frontDesk), true);
  assert.equal(isRoleAuthorizedForWorkspace('Front Desk', frontDesk), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_CASHIER', frontDesk), false);
  assert.equal(isRoleAuthorizedForWorkspace('POOL_ATTENDANT', frontDesk), false);

  assert.equal(isRoleAuthorizedForWorkspace('WAITER', pmsPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('POS Cashier', pmsPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('GENERAL_CASHIER', pmsPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('HOTEL_MANAGER', pmsPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_THERAPIST', pmsPos), false);

  const spaReception = getWorkspaceById('spa-reception');

  assert.equal(isRoleAuthorizedForWorkspace('SPA_CASHIER', spaPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('Spa Cashier', spaPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_CASHIER', spaReception), false);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_RECEPTIONIST', spaReception), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_RECEPTIONIST', spaPos), false);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_FRONT_DESK', spaPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_FRONT_DESK', spaReception), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_SUPERVISOR', spaPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_SUPERVISOR', spaReception), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_MANAGER', spaPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_MANAGER', spaReception), true);
  assert.equal(isRoleAuthorizedForWorkspace('WAITER', spaPos), false);

  for (const excludedSpaRole of [
    'SPA_THERAPIST',
    'SPA_STOCK_KEEPER',
    'HOTEL_MANAGER',
    'MANAGER',
    'GENERAL_MANAGER',
    'SUPER_ADMIN',
    'OWNER',
    'ADMIN',
    'DIRECTOR',
    'CEO',
  ]) {
    assert.equal(isRoleAuthorizedForWorkspace(excludedSpaRole, spaPos), false);
    assert.equal(isRoleAuthorizedForWorkspace(excludedSpaRole, spaReception), false);
  }

  assert.equal(isRoleAuthorizedForWorkspace('POOL_ATTENDANT', poolPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('LIFEGUARD', poolPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('POS_CASHIER', poolPos), true);
  assert.equal(isRoleAuthorizedForWorkspace('SPA_THERAPIST', poolPos), false);

  // Hotel/PMS managers & owners can still switch across non-Spa workspaces;
  // null roles are denied everywhere.
  for (const ws of DESKTOP_WORKSPACES) {
    assert.equal(isRoleAuthorizedForWorkspace(null, ws), false);
    if (ws.id === 'spa-pos' || ws.id === 'spa-reception') continue;
    assert.equal(isRoleAuthorizedForWorkspace('GENERAL_MANAGER', ws), true);
    assert.equal(isRoleAuthorizedForWorkspace('SUPER_ADMIN', ws), true);
    assert.equal(isRoleAuthorizedForWorkspace('OWNER', ws), true);
  }
});

test('Desktop Workspaces: Outbox sync queues are strictly isolated by workspace domain', () => {
  const events = [
    { aggregateType: 'RESERVATION', eventType: 'CHECK_IN', status: 'PENDING' },
    { aggregateType: 'FOLIO', eventType: 'FOLIO_PAYMENT', status: 'PENDING' },
    { aggregateType: 'POS_ORDER', eventType: 'POS_ORDER_CREATED', status: 'PENDING' },
    { aggregateType: 'SPA', eventType: 'SPA_POS_CHECKOUT', status: 'FAILED' },
    { aggregateType: 'SPA', eventType: 'SPA_APPOINTMENT_CREATED', status: 'PENDING' },
    { aggregateType: 'POOL', eventType: 'POOL_SALE_CREATED', status: 'CONFLICT' },
  ];

  const fd = summarizeWorkspaceSync(events, getWorkspaceById('front-desk'), true, 'UP_TO_DATE');
  assert.equal(fd.workspacePending, 2);
  assert.equal(fd.workspaceFailed, 0);
  assert.equal(fd.workspaceConflict, 0);
  assert.equal(fd.state, 'PENDING');
  assert.equal(fd.totalPending, 4);

  const pms = summarizeWorkspaceSync(events, getWorkspaceById('pms-pos'), true, 'UP_TO_DATE');
  assert.equal(pms.workspacePending, 1);
  assert.equal(pms.workspaceFailed, 0);
  assert.equal(pms.state, 'PENDING');

  const spa = summarizeWorkspaceSync(events, getWorkspaceById('spa-pos'), true, 'UP_TO_DATE');
  assert.equal(spa.workspacePending, 1);
  assert.equal(spa.workspaceFailed, 1);
  assert.equal(spa.state, 'FAILED');

  const pool = summarizeWorkspaceSync(events, getWorkspaceById('pool-pos'), false, 'OFFLINE');
  assert.equal(pool.workspaceConflict, 1);
  assert.equal(pool.state, 'CONFLICT');

  assert.equal(
    doesOutboxEventBelongToWorkspace({ aggregateType: 'SPA', eventType: 'SPA_POS_CHECKOUT' }, getWorkspaceById('pms-pos')),
    false,
  );
  assert.equal(
    doesOutboxEventBelongToWorkspace({ aggregateType: 'POS_ORDER', eventType: 'POS_ORDER_CREATED' }, getWorkspaceById('front-desk')),
    false,
  );
});

test('Desktop Workspaces: Offline payment classification does not falsely settle external tenders', () => {
  const cash = classifyOfflinePaymentMethod('CASH');
  assert.equal(cash.classification, 'LOCAL_FINAL');
  assert.equal(cash.settledOffline, true);

  const card = classifyOfflinePaymentMethod('CARD');
  assert.equal(card.classification, 'PENDING_TERMINAL_CONFIRMATION');
  assert.equal(card.settledOffline, false);

  const transfer = classifyOfflinePaymentMethod('TRANSFER');
  assert.equal(transfer.classification, 'PENDING_BANK_VERIFICATION');
  assert.equal(transfer.settledOffline, false);

  const room = classifyOfflinePaymentMethod('ROOM_CHARGE');
  assert.equal(room.classification, 'ROOM_FOLIO_POSTING');
  assert.equal(room.settledOffline, true);
});

test('Desktop Workspaces: All new desktop workspace pages are static-export & offline safe (zero direct fetch/API)', () => {
  const files = [
    'apps/web/src/app/desktop/page.tsx',
    'apps/web/src/app/desktop/workspaces/page.tsx',
    'apps/web/src/app/desktop/workspaces/front-desk/page.tsx',
    'apps/web/src/app/desktop/workspaces/pms-pos/page.tsx',
    'apps/web/src/app/desktop/workspaces/spa-pos/page.tsx',
    'apps/web/src/app/desktop/workspaces/pool-pos/page.tsx',
    'apps/web/src/components/desktop/WorkspaceHub.tsx',
    'apps/web/src/components/desktop/WorkspacePinLogin.tsx',
    'apps/web/src/components/desktop/WorkspaceSyncPill.tsx',
    'apps/web/src/components/desktop/WorkspaceDashboardFrame.tsx',
  ];

  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!src.includes('useSearchParams('), `Unsafe useSearchParams() found in ${rel}`);
    assert.ok(!src.includes('next/headers'), `Unsafe next/headers found in ${rel}`);
    assert.ok(!/fetch\(\s*['"`]\/api\//.test(src), `Direct fetch('/api/...') found in ${rel}`);
    assert.ok(!src.includes('spa.zubplug.com.ng'), `Hardcoded online Spa API found in ${rel}`);
  }
});

test('Desktop C# Bootstrap exposes POOL_POS desktopMode cleanly', () => {
  const cs = fs.readFileSync(
    path.join(ROOT, 'apps/desktop/LodgeCore.Desktop/Services/TerminalBootstrapService.cs'),
    'utf8',
  );
  assert.ok(cs.includes('desktopMode = "POOL_POS";'));
  assert.ok(cs.includes('? "SPA_POS"'));
  assert.ok(cs.includes('desktopMode = "FRONT_DESK"'));
});

test('Desktop Shifts: Spa POS & Pool POS use SQLite LocalPosSession + SyncEngine outbox (no localStorage shift/sales ledgers)', () => {
  const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

  const spaRepo = read('apps/desktop/LodgeCore.Desktop/Services/LocalRepository.Spa.Pos.cs');
  const spaInterop = read('apps/desktop/LodgeCore.Desktop/OfflinePMSInterop.Spa.cs');
  const mainPage = read('apps/desktop/LodgeCore.Desktop/MainPage.xaml.cs');
  const spaPushRoute = read('apps/web/src/app/api/v1/sync/push/spa/route.ts');

  for (const eventType of ['SPA_SHIFT_OPENED', 'SPA_SHIFT_CASH_MOVEMENT', 'SPA_SHIFT_CLOSED']) {
    assert.ok(spaRepo.includes(`"${eventType}"`), `Missing ${eventType} emission in LocalRepository.Spa.Pos.cs`);
    assert.ok(spaPushRoute.includes(`'${eventType}'`), `Missing ${eventType} handler in api/v1/sync/push/spa/route.ts`);
  }

  for (const ipc of ['spa.getShiftOverview', 'spa.manageShift']) {
    assert.ok(mainPage.includes(`case "${ipc}":`), `Missing IPC case ${ipc} in MainPage.xaml.cs`);
  }
  assert.ok(spaInterop.includes('SpaGetShiftOverviewAsync'));
  assert.ok(spaInterop.includes('SpaManageShiftAsync'));

  for (const ui of [
    'apps/web/src/components/spa/pos/PosShiftModal.tsx',
    'apps/web/src/components/spa/pos/SpaPosRegisterView.tsx',
    'apps/web/src/app/spa-pos/shift/page.tsx',
    'apps/web/src/app/desktop/workspaces/spa-pos/page.tsx',
    'apps/web/src/app/desktop/workspaces/pool-pos/page.tsx',
    'apps/web/src/lib/desktop/workspaces.ts',
  ]) {
    const src = read(ui);
    assert.ok(!src.includes('lc_offline_shift_'), `Legacy localStorage shift key found in ${ui}`);
    assert.ok(!src.includes('lc_pool_pos_local_sales_v1'), `Legacy localStorage Pool sales ledger found in ${ui}`);
  }
});
