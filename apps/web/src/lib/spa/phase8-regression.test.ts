import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { allocateFefoBatches } from './inventory-utils';
import { calculateSpaCheckoutSummary, validateSpaSplitPayments } from './pos-utils';
import { validatePrepaidCreditRedemption } from './membership-utils';
import { computeCommissionAmount, computeTreatmentContribution } from './commission-utils';
import { recommendIntelligentSlots } from './scheduler-engine';

const ROOT = path.resolve(__dirname, '../../../../..');

test('Phase 8 Regression: Every DesktopDataProvider spa.* IPC call exists in MainPage.xaml.cs', () => {
  const providerSrc = fs.readFileSync(
    path.join(ROOT, 'apps/web/src/lib/desktop/DesktopDataProvider.ts'),
    'utf8',
  );
  const mainPageSrc = fs.readFileSync(
    path.join(ROOT, 'apps/desktop/LodgeCore.Desktop/MainPage.xaml.cs'),
    'utf8',
  );

  const ipcMatches = Array.from(providerSrc.matchAll(/invokeDesktop\('(spa\.[^']+)'/g)).map((m) => m[1]);
  const uniqueIpc = Array.from(new Set(ipcMatches));
  assert.ok(uniqueIpc.length >= 18, `Expected at least 18 spa IPC calls, found ${uniqueIpc.length}`);

  for (const method of uniqueIpc) {
    assert.ok(
      mainPageSrc.includes(`case "${method}":`),
      `Missing C# IPC handler in MainPage.xaml.cs for ${method}`,
    );
  }
});

test('Phase 8 Regression: Every C# LocalRepository SPA_* outbox event is handled by sync/push/spa API', () => {
  const servicesDir = path.join(ROOT, 'apps/desktop/LodgeCore.Desktop/Services');
  const spaFiles = fs.readdirSync(servicesDir).filter((f) => f.startsWith('LocalRepository.Spa') && f.endsWith('.cs'));
  assert.ok(spaFiles.length >= 4, 'Expected LocalRepository.Spa*.cs partials');

  const emittedEvents = new Set<string>();
  for (const file of spaFiles) {
    const content = fs.readFileSync(path.join(servicesDir, file), 'utf8');
    for (const m of content.matchAll(/"(SPA_[A-Z_]+)"/g)) {
      emittedEvents.add(m[1]);
    }
  }

  const syncRouteSrc = fs.readFileSync(
    path.join(ROOT, 'apps/web/src/app/api/v1/sync/push/spa/route.ts'),
    'utf8',
  );

  assert.ok(emittedEvents.size >= 12, `Expected >= 12 outbox event types, found ${emittedEvents.size}`);
  for (const ev of emittedEvents) {
    assert.ok(
      syncRouteSrc.includes(`'${ev}'`),
      `Missing server outbox handler in api/v1/sync/push/spa/route.ts for ${ev}`,
    );
  }
});

test('Phase 8 Regression: Every Spa route page avoids unsafe static-export Next.js SSR hooks', () => {
  const spaAppDir = path.join(ROOT, 'apps/web/src/app/spa');
  const pages: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'page.tsx') pages.push(full);
    }
  }
  walk(spaAppDir);
  assert.ok(pages.length >= 14, `Expected >= 14 Spa pages, found ${pages.length}`);

  for (const pagePath of pages) {
    const src = fs.readFileSync(pagePath, 'utf8');
    assert.ok(!src.includes('useSearchParams('), `Static-export hazard useSearchParams() found in ${pagePath}`);
    assert.ok(!src.includes('next/headers'), `Static-export hazard next/headers found in ${pagePath}`);
    assert.ok(!src.includes("from '@hotel-pms/db'"), `Direct Prisma import found in client page ${pagePath}`);
    assert.ok(!/fetch\(\s*['"`]\/api\//.test(src), `Direct fetch('/api/...') found in ${pagePath}; must route via DataProvider`);
  }
});

test('Phase 8 Regression: End-to-End Commercial, Inventory FEFO, Commission & Split Settlement Accounting Math', () => {
  // 1. Intelligent scheduling chooses conflict-free slot
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 10);
  const slots = recommendIntelligentSlots({
    dateStr: tomorrow,
    service: { id: 'svc-arom', name: 'Aromatherapy', durationMinutes: 60, bufferMinutes: 15, price: 40000 },
    therapists: [{ id: 't1', displayName: 'Ngozi', isActive: true }],
    rooms: [{ id: 'r1', name: 'Serenity 1', status: 'AVAILABLE', isActive: true }],
    appointments: [],
  });
  assert.ok(slots.length > 0);

  // 2. FEFO consumes earliest non-expired oil batch
  const now = new Date('2026-12-14T10:00:00Z');
  const fefo = allocateFefoBatches(
    [
      { id: 'b-expired', batchNumber: 'LOT-0', receivedAt: '2026-09-01', quantityRemaining: 500, unitCost: 10, expiryDate: new Date('2026-11-01') },
      { id: 'b-soon', batchNumber: 'LOT-1', receivedAt: '2026-10-01', quantityRemaining: 50, unitCost: 12, expiryDate: new Date('2027-01-15') },
      { id: 'b-later', batchNumber: 'LOT-2', receivedAt: '2026-11-01', quantityRemaining: 200, unitCost: 15, expiryDate: new Date('2027-08-01') },
    ],
    60,
    now,
  );
  assert.equal(fefo.remainingUnallocated, 0);
  assert.equal(fefo.allocations[0].batchId, 'b-soon');
  assert.equal(fefo.allocations[1].batchId, 'b-later');
  const consumableCost = fefo.allocations.reduce((sum, a) => sum + a.allocatedQty * a.unitCost, 0); // 50*12 + 10*15 = 750

  // 3. Commission uses Net service revenue (strips 7.5% VAT), ignores retail sale
  const comm = computeCommissionAmount({
    grossServicePrice: 43000,
    taxRate: 7.5,
    taxTreatment: 'STANDARD',
    rule: { id: 'rule-1', ruleType: 'PERCENTAGE', rate: 20, eligibleBasis: 'NET_SERVICE_ONLY' },
  });
  assert.equal(comm.eligibleRevenue, 40000);
  assert.equal(comm.commissionAmount, 8000);

  // 4. Net contribution margin
  const margin = computeTreatmentContribution({
    serviceRevenue: 40000,
    consumableCost,
    commissionCost: comm.commissionAmount,
  });
  assert.equal(margin.netMargin, 31250);

  // 5. Combined Service + Retail checkout + Hotel vs Standalone validation
  const checkout = calculateSpaCheckoutSummary({
    items: [
      { kind: 'SERVICE', name: 'Aromatherapy', quantity: 1, unitPrice: 40000, taxRate: 7.5 },
      { kind: 'RETAIL', name: 'Essential Oil 100ml', quantity: 1, unitPrice: 15000, taxRate: 7.5 },
    ],
    discountAmount: 5000,
  });
  assert.equal(checkout.serviceSubtotal, 40000);
  assert.equal(checkout.retailSubtotal, 15000);
  assert.equal(checkout.netTotal, 50000);

  const hotelSplitOk = validateSpaSplitPayments({
    netTotal: 50000,
    payments: [
      { method: 'CASH', amount: 20000 },
      { method: 'ROOM_CHARGE', amount: 30000 },
    ],
    operatingMode: 'HOTEL_INTEGRATED',
    hasFolioId: true,
  });
  assert.equal(hotelSplitOk.paidSum, 50000);

  assert.throws(
    () =>
      validateSpaSplitPayments({
        netTotal: 50000,
        payments: [{ method: 'ROOM_CHARGE', amount: 50000 }],
        operatingMode: 'STANDALONE',
        hasFolioId: false,
      }),
    /only available for Hotel-integrated/i,
  );

  // 6. Prepaid credit redemption releases exact liability (2350 -> 4150)
  const creditRelease = validatePrepaidCreditRedemption({
    source: {
      id: 'pkg-1',
      status: 'ACTIVE',
      remainingCredits: 4,
      unitAllocatedValue: 30000,
      expiresAt: '2027-06-01T00:00:00.000Z',
    },
    creditsRequested: 1,
    now,
  });
  assert.equal(creditRelease.recognizedRevenueAmount, 30000);
  assert.equal(creditRelease.nextRemaining, 3);
});

test('Phase 8 Regression: Pro/Business Spa module gates and Standalone trial defaults stay wired', () => {
  const checks: Array<[string, string]> = [
    ['apps/web/src/app/api/v1/spa/memberships/route.ts', 'MODULE_SPA_PACKAGES'],
    ['apps/web/src/app/api/v1/spa/memberships/redeem/route.ts', 'MODULE_SPA_PACKAGES'],
    ['apps/web/src/app/api/v1/spa/commissions/route.ts', 'MODULE_SPA_COMMISSIONS'],
    ['apps/web/src/app/api/v1/spa/inventory/bom/route.ts', 'MODULE_SPA_CONSUMABLES'],
    ['apps/web/src/app/api/v1/spa/inventory/batches/route.ts', 'MODULE_SPA_CONSUMABLES'],
    ['apps/web/src/app/api/v1/spa/inventory/transfer/route.ts', 'MODULE_SPA_MULTI_BRANCH'],
    ['apps/web/src/app/api/v1/spa/locations/route.ts', 'MODULE_SPA_MULTI_BRANCH'],
    ['apps/web/src/app/api/v1/spa/locations/route.ts', 'MODULE_SPA_ONLINE_BOOKING'],
    ['packages/db/src/trials.ts', 'DEFAULT_SPA_TRIAL_PLAN_CODE'],
    ['apps/website/src/app/portal/register/page.tsx', "params.get('track')"],
    ['apps/website/src/middleware.ts', '/spa-book/'],
    ['apps/website/src/app/api/internal/booking-domain/resolve/route.ts', 'propertyType'],
    ['apps/web/src/app/api/v1/spa/domain/route.ts', 'VERIFY_DNS'],
    ['apps/website/src/app/api/public/spa/[slug]/checkout/route.ts', 'initializeSpaOnlineCheckout'],
    ['apps/website/src/app/api/public/spa/[slug]/checkout/verify/route.ts', 'verifyAndFulfillSpaCheckout'],
    ['apps/website/src/app/api/v1/public/payment/webhook/route.ts', 'SPA_ONLINE_CHECKOUT'],
    ['apps/web/src/app/api/v1/spa/payment-account/route.ts', 'encryptPaymentCredential'],
    ['apps/website/src/app/api/public/spa/[slug]/auth/route.ts', 'VERIFY_OTP'],
    ['apps/website/src/app/api/public/spa/[slug]/portal/route.ts', 'readCustomerSessionFromRequest'],
    ['apps/website/src/app/api/public/spa/[slug]/portal/appointments/[id]/cancel/route.ts', 'CANCELLED'],
    ['apps/web/src/app/api/v1/spa/loyalty/route.ts', 'updateSpaLoyaltyProgram'],
    ['apps/web/src/app/spa/loyalty/page.tsx', 'previewSpaPointsRedemption'],
    ['apps/web/src/lib/spa/loyalty-service.ts', 'redeemSpaPointsInTx'],
    ['apps/web/src/app/api/v1/sync/pull/route.ts', 'spaLoyaltyProgram'],
    ['apps/web/src/app/api/v1/sync/push/spa/route.ts', 'SPA_LOYALTY_ADJUSTED'],
    ['apps/website/src/lib/spa-online-checkout.ts', 'instantPaidByPoints'],
  ];

  for (const [relPath, expectedToken] of checks) {
    const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(src.includes(expectedToken), `Expected ${expectedToken} in ${relPath}`);
  }
});
