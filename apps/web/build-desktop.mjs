import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const desktopApiUrl = process.env.NEXT_PUBLIC_API_URL;
if (!desktopApiUrl) {
  throw new Error('Desktop builds require NEXT_PUBLIC_API_URL so the packaged client cannot silently target itself.');
}

let parsedDesktopApiUrl;
try {
  parsedDesktopApiUrl = new URL(desktopApiUrl);
} catch {
  throw new Error(`Desktop build received an invalid NEXT_PUBLIC_API_URL: ${desktopApiUrl}`);
}

if (!['http:', 'https:'].includes(parsedDesktopApiUrl.protocol) || /localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(parsedDesktopApiUrl.hostname)) {
  throw new Error(`Desktop build cannot use a local or unsupported NEXT_PUBLIC_API_URL: ${desktopApiUrl}`);
}

const dirsToHide = [
  { src: path.join(process.cwd(), 'src/app/(admin)'), dest: path.join(process.cwd(), 'src/app/_admin_group') },
  { src: path.join(process.cwd(), 'src/app/(dashboard)'), dest: path.join(process.cwd(), 'src/app/_dashboard') },
  { src: path.join(process.cwd(), 'src/app/(cash-management)'), dest: path.join(process.cwd(), 'src/app/_cash-management') },
  { src: path.join(process.cwd(), 'src/app/(inventory)'), dest: path.join(process.cwd(), 'src/app/_inventory') },
  { src: path.join(process.cwd(), 'src/app/(fnb)'), dest: path.join(process.cwd(), 'src/app/_fnb') },
  { src: path.join(process.cwd(), 'src/app/(hq)'), dest: path.join(process.cwd(), 'src/app/_hq') },
  { src: path.join(process.cwd(), 'src/app/hq'), dest: path.join(process.cwd(), 'src/app/_hq_flat') },
  { src: path.join(process.cwd(), 'src/app/hub'), dest: path.join(process.cwd(), 'src/app/_hub') },
  // The kitchen display uses a server-authenticated layout and cannot be
  // prerendered as part of the desktop static export.
  { src: path.join(process.cwd(), 'src/app/fnb/kitchen'), dest: path.join(process.cwd(), 'src/app/_fnb_kitchen') },
  // Food Commerce management is a web-only authenticated workspace. The POS
  // desktop uses its local Online Orders workspace instead and must not try to
  // prerender this route, whose layout reads request headers/session state.
  { src: path.join(process.cwd(), 'src/app/fnb/commerce'), dest: path.join(process.cwd(), 'src/app/_fnb_commerce') },
  // The housekeeping manager owns its own authenticated shell and must not be
  // prerendered into the desktop static shell.
  { src: path.join(process.cwd(), 'src/app/housekeeping-manager'), dest: path.join(process.cwd(), 'src/app/_housekeeping-manager') },
  { src: path.join(process.cwd(), 'src/app/admin'), dest: path.join(process.cwd(), 'src/app/_admin') },
  { src: path.join(process.cwd(), 'src/app/night-audit'), dest: path.join(process.cwd(), 'src/app/_night-audit') },
  { src: path.join(process.cwd(), 'src/app/(external-auditor)'), dest: path.join(process.cwd(), 'src/app/_external-auditor_group') },
  { src: path.join(process.cwd(), 'src/app/external-auditor'), dest: path.join(process.cwd(), 'src/app/_external-auditor') },
  // The HR & Payroll workspace uses server-authenticated layouts and is excluded from desktop static export.
  { src: path.join(process.cwd(), 'src/app/hr'), dest: path.join(process.cwd(), 'src/app/_hr') },
  { src: path.join(process.cwd(), 'src/app/(hr)'), dest: path.join(process.cwd(), 'src/app/_hr_group') },
  // Employee invitation links are web-only dynamic HR routes and cannot be
  // prerendered into the desktop static shell.
  { src: path.join(process.cwd(), 'src/app/employee'), dest: path.join(process.cwd(), 'src/app/_employee') },
  // Portal integrations require an online session and provider credentials; never package them in offline desktop builds.
  { src: path.join(process.cwd(), 'src/app/portal'), dest: path.join(process.cwd(), 'src/app/_portal') },
  { src: path.join(process.cwd(), 'src/app/(portal)'), dest: path.join(process.cwd(), 'src/app/_portal_group') },
  // Password reset links contain arbitrary tokens and are web-only; they cannot
  // be prerendered into the desktop static export.
  { src: path.join(process.cwd(), 'src/app/reset-password'), dest: path.join(process.cwd(), 'src/app/_reset-password') },
  // Subscription expired page is server-rendered (reads session) and is web-only.
  { src: path.join(process.cwd(), 'src/app/subscription-expired'), dest: path.join(process.cwd(), 'src/app/_subscription-expired') },
  // The Therapist / Practitioner workspace is online-only (uses server-authenticated
  // layouts and dynamic routes) and is excluded from the desktop static export.
  { src: path.join(process.cwd(), 'src/app/spa/therapist'), dest: path.join(process.cwd(), 'src/app/_spa_therapist') },
];

// These cashier pages reuse admin POS screens. When the admin route group is
// hidden for static export, temporarily point their wrappers at its private
// build-time location so TypeScript can still resolve them.
const buildTimeImportBridges = [
  // Accountant shell pages reuse the live cash-management workflows. During
  // static export the route groups are temporarily renamed, so bridge these
  // wrappers to the temporary build-time paths as well.
  path.join(process.cwd(), 'src/app/(dashboard)/accountant/cash-bank/deposits/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/accountant/cash-bank/expenses/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/accountant/cash-bank/handovers/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/accountant/expenses/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cashier/menu/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cashier/price-approvals/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/frontdesk-settlement/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/receivables/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/shifts/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/cashier-summary/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/departures-arrivals/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/detailed-revenue/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/exceptions-report/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/in-house-guests/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/managers-flash/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/payment-reconciliation/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/pos-reconciliation/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/room-charge-detail/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/transaction-journal/page.tsx'),
  path.join(process.cwd(), 'src/app/(cash-management)/cash-management/night-audit/reports/print/trial-balance/page.tsx'),
  path.join(process.cwd(), 'src/app/(fnb)/fnb/recipes/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/handovers/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/cash-management/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/cash-management/cashier-shifts/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/cash-management/frontdesk-settlement/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/cash-management/receivables/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/fnb/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/history/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reconciliation/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reports/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reports/print/cashier-summary/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reports/print/departures-arrivals/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reports/print/detailed-revenue/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reports/print/in-house-guests/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reports/print/managers-flash/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/reports/print/trial-balance/page.tsx'),
  path.join(process.cwd(), 'src/app/(dashboard)/management/night-audit/rooms/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/city-ledger/[id]/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/city-ledger/accounts/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/city-ledger/credits/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/city-ledger/invoices/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/city-ledger/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/city-ledger/payments/page.tsx'),
  path.join(process.cwd(), 'src/app/night-audit/guest-credits/page.tsx'),
];
const originalBridgeContents = new Map();

try {
  for (const file of buildTimeImportBridges) {
    if (fs.existsSync(file)) originalBridgeContents.set(file, fs.readFileSync(file, 'utf8'));
  }

  for (const { src, dest } of dirsToHide) {
    if (fs.existsSync(src)) {
      fs.renameSync(src, dest);
      console.log(`Successfully hid ${path.basename(src)} directory for static export.`);
    }
  }

  for (const [file, contents] of originalBridgeContents) {
    let bridgedContents = contents.replaceAll("@/app/(admin)/admin/pos/", "@/app/_admin_group/admin/pos/");
    bridgedContents = bridgedContents.replaceAll("@/app/(cash-management)/", "@/app/_cash-management/");
    bridgedContents = bridgedContents.replaceAll("@/app/(fnb)/", "@/app/_fnb/");
    bridgedContents = bridgedContents.replaceAll("@/app/(inventory)/", "@/app/_inventory/");
    bridgedContents = bridgedContents.replaceAll("@/app/night-audit/", "@/app/_night-audit/");
    bridgedContents = bridgedContents.replaceAll("@/app/(dashboard)/", "@/app/_dashboard/");
    
    let buildFile = file;
    buildFile = buildFile.replace(`${path.sep}app${path.sep}(cash-management)${path.sep}`, `${path.sep}app${path.sep}_cash-management${path.sep}`);
    buildFile = buildFile.replace(`${path.sep}app${path.sep}night-audit${path.sep}`, `${path.sep}app${path.sep}_night-audit${path.sep}`);
    buildFile = buildFile.replace(`${path.sep}app${path.sep}(dashboard)${path.sep}`, `${path.sep}app${path.sep}_dashboard${path.sep}`);
    buildFile = buildFile.replace(`${path.sep}app${path.sep}(fnb)${path.sep}`, `${path.sep}app${path.sep}_fnb${path.sep}`);
    
    if (bridgedContents !== contents) fs.writeFileSync(buildFile, bridgedContents);
  }

  // Run the workspace-local Next binary. Using pnpm exec is important on the
  // Windows runner: npx can resolve a workspace package as apps/next instead
  // of the actual apps/web dependency when pnpm's links are installed.
  execSync('pnpm exec next build --webpack', {
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_PUBLIC_IS_DESKTOP: 'true',
    },
  });

} catch (error) {
  console.error('Build failed.', error);
  process.exitCode = 1;
} finally {
  // Always restore the directory, even if the build fails
  for (const { src, dest } of dirsToHide) {
    if (fs.existsSync(dest)) {
      fs.renameSync(dest, src);
      console.log(`Successfully restored ${path.basename(src)} directory after static export.`);
    }
  }

  for (const [file, contents] of originalBridgeContents) fs.writeFileSync(file, contents);
}
