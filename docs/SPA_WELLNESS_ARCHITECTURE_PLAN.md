# LodgeCore Spa & Wellness — Architecture & Implementation Plan

> **Scope**: Dual-mode architecture supporting **Standalone Spa & Wellness** (independent SaaS subscription) and **Hotel PMS + Spa Add-on** (integrated hotel outlet) on a single shared codebase across `apps/web`, `apps/website`, `apps/desktop`, and `packages/db`.

---

## 1. Executive Architectural Assessment

Your product direction fits LodgeCore's existing platform architecture well, with one decisive structural pattern already proven in the repository: **Food Commerce** (`ADDON_FOOD_COMMERCE` vs. `ADDON_FOOD_STANDALONE` in `packages/db/prisma/catalog.ts`, gated via `apps/web/src/lib/commerce/public-access.ts` and served outside `(fnb)` at `/fnb/commerce`).

Inspecting the live codebase reveals **six critical architectural constraints** that shape the design from Day 1:

1. **Non-null `propertyId` on Core Engines**: In `packages/db/prisma/schema.prisma`, `PosOutlet`, `PosOrder`, `PosPayment`, `PosSession`, `PosTerminal`, `Warehouse`, `StockItem`, `StockTransaction`, `ChartOfAccount`, `JournalEntry`, `AccountingPeriod`, and `Tax` all require a non-null `propertyId`. Making those nullable for standalone spas would destabilize PMS, Night Audit, and Desktop sync.
   - **Solution**: Keep `propertyId` non-null across POS/Inventory/Accounting, and add `Property.propertyType` (`HOTEL` | `STANDALONE_SPA` | `HYBRID`). A standalone spa automatically receives a lightweight `STANDALONE_SPA` property container during onboarding—with **no** `MODULE_PMS` entitlement, no hotel rooms, and no Night Audit blockers.
2. **Portal Registration Assumes Hotel PMS**: `apps/website/src/app/api/portal/register/route.ts` currently creates a hotel `Property` and `ImplementationProject` with hotel checklists (`roomTypesAndRooms`, `Front Desk and Reservations`, `Night Audit and Financial Controls`). Standalone Spa registration needs a product-aware onboarding flow (`productTrack: 'HOTEL' | 'SPA'`).
3. **Accounting & Night Audit Revenue Gaps**:
   - `FolioItemSource.SPA` already exists in `packages/db/prisma/schema.prisma`, but `packages/db/prisma/seed_accounting_codes.cjs` has **no** Spa Revenue GL codes (only `4100` Pool, `4200` Laundry, `4250` F&B, `4300` Event, `4400` Other).
   - `apps/web/src/lib/services/gl-mapping-service.ts` and `apps/web/src/lib/services/pos-payment-accounting-service.ts` route non-pool `OTHER` items in POS to `FOOD` (`4250`), and `apps/web/src/lib/night-audit-accounting.ts` maps `FolioItemSource.SPA` to `4400 Other Operating Revenue`.
   - Separate **Spa Service Revenue**, **Spa Retail Revenue**, and **Spa Prepaid/Package Liability** accounts are needed before POS/Folio posting goes live.
4. **No Batch/Lot or Expiry Tracking in Inventory**: `StockItem`, `GoodsReceivedNoteItem`, and `StockTransaction` do not store batch/lot numbers or expiry dates (only `AdjustmentReason.EXPIRY` exists for write-offs). An additive `StockBatch` model with FEFO consumption is required for spa oils and skincare retail.
5. **No General Sales/Service Commission Model**: Commissions only exist for Reach referrals (`ReferralCommission`, claimed onto `Payslip.referralCommission` in `apps/web/src/app/api/hr/payroll/route.ts`). A dedicated `SpaCommission` model should follow that same accrual-to-payroll settlement pattern.
6. **Offline-First Desktop Requirement (`LodgeCore.Desktop`)**: Spa Receptionists and Cashiers (including combined Receptionist+Cashier operators) run **100% offline-first** on Windows via `apps/web/build-desktop.mjs` and `LodgeCore.Desktop`. In `apps/desktop/LodgeCore.Desktop/Services/TerminalBootstrapService.cs`, `desktopMode` currently only recognizes `FRONT_DESK`, `RESTAURANT`, `BAR`, `POOL`, and `ROOM_SERVICE` (`SPA` would fall through to `UNKNOWN`). Furthermore, `apps/web/src/app/(frontdesk)/layout.tsx` and `apps/web/src/app/(pos)/layout.tsx` prove that offline routes must bypass NextAuth/Prisma during `NEXT_PUBLIC_IS_DESKTOP === 'true'` static exports and read/write via `DataProviderContext` (`DesktopDataProvider` <-> SQLite `LocalDbContext.cs`). Therefore, `/spa` operational routes **must not** be hidden in `build-desktop.mjs`, and offline desktop sync must be built directly into Phases 2, 4, and 5 rather than deferred to Phase 8.

---

## 2. Target System Architecture

```mermaid
flowchart TB
  subgraph Clients["Application Shells"]
    WebPMS["apps/web — Hotel PMS Shell\n/(frontdesk) /(dashboard) /night-audit"]
    WebSpa["apps/web — Dedicated Spa Shell\n/spa/* (Standalone & Hotel-Integrated)"]
    Website["apps/website — Public & Billing\n/pricing /portal/subscription /spa-book/[slug]"]
    Desktop["apps/desktop — MAUI + WebView2\nPosApp (SPA_POS) & Reception (SPA_RECEPTION)"]
  end

  subgraph SpaDomain["Spa & Wellness Domain Layer"]
    S1["Appointments & Intelligent Scheduler\n(SpaAppointment, SpaRoom, SpaTherapist)"]
    S2["Treatment Execution Engine\n(SpaTreatmentSession, Start/Pause/Complete)"]
    S3["Memberships, Packages & Prepaid Credits\n(SpaMembership, SpaPackage, SpaPackageCredit)"]
    S4["Commissions & Product Recommendations\n(SpaCommissionRule, SpaCommission)"]
  end

  subgraph SharedInfra["Shared LodgeCore Infrastructure (Reused)"]
    Auth["NextAuth + RBAC + Dual Entitlements\n(Organization, Property, Role, Entitlement)"]
    POS["Unified POS Engine\n(PosOutlet, PosProduct, PosOrder, PosPayment, PosSession)"]
    Inv["Inventory & Consumables Engine\n(Warehouse, StockItem, StockBatch, StockTransaction)"]
    Folio["Hotel Integration Bridge (Hotel Only)\n(Guest, Reservation, Folio, FolioItem[SPA], Night Audit)"]
    GL["Accounting, Tax & Payroll\n(ChartOfAccount, JournalEntry, Tax, Payslip)"]
  end

  WebPMS --> Auth
  WebSpa --> SpaDomain
  Desktop --> POS
  Website --> Auth
  SpaDomain --> Auth
  SpaDomain --> POS
  SpaDomain --> Inv
  SpaDomain -. "Only when Property.propertyType != STANDALONE_SPA" .-> Folio
  POS --> GL
  Inv --> GL
  Folio --> GL
```

### Key Boundary Rule
- **Standalone Spa** (`Property.propertyType = 'STANDALONE_SPA'`) **never** creates `Room`, `Reservation`, `Folio`, or `NightAudit` records. Customers are stored in `Guest` (`organizationId` + `propertyId`).
- **Hotel Spa** (`Property.propertyType = 'HOTEL' | 'HYBRID'`) operates in the exact same `/spa` workspace, with the **Hotel Folio Adapter** enabled so receptionists can look up `CHECKED_IN` rooms and settle `PosOrder` via `PaymentService.settleOrder(..., { method: 'ROOM_CHARGE' })`.

---

## 3. Commercial Catalog, Pricing & Entitlement Architecture

Aligns with Phase 2 versioning in `packages/db/prisma/catalog-phase2.ts` and `packages/db/prisma/sync-phase2-catalog.ts` (never mutating legacy rows).

### 3.1 Product & Plan Matrix

| SKU / Plan Code | Type | Target | Monthly (NGN) | Annual (10×) | Key Metadata / Limits |
|---|---|---|---|---|---|
| `PLAN_SPA_STARTER_2026` | `BillingPlan` | Standalone Spa | ₦20,000 | ₦200,000 | `productFamily: 'SPA'`, `maxSpaLocations: 1`, `maxTherapists: 3`, `maxTreatmentRooms: 2`, `maxTerminals: 1` |
| `PLAN_SPA_PROFESSIONAL_2026` | `BillingPlan` | Standalone Spa | ₦35,000 | ₦350,000 | `productFamily: 'SPA'`, `maxSpaLocations: 1`, `maxTherapists: 10`, `maxTreatmentRooms: 5`, `maxTerminals: 3` |
| `PLAN_SPA_BUSINESS_2026` | `BillingPlan` | Standalone Spa | ₦65,000 | ₦650,000 | `productFamily: 'SPA'`, `maxSpaLocations: 3`, `maxTherapists: 25`, `maxTreatmentRooms: 15`, `maxTerminals: 8` |
| `PLAN_SPA_ENTERPRISE_2026` | `BillingPlan` | Standalone Spa | Custom | Custom | `customPricing: true`, `null` (unlimited) capacity caps |
| `ADDON_HOTEL_SPA_STARTER` | `ADDON` | Hotel Starter | ₦15,000 | ₦150,000 | `unit: 'PROPERTY'`, `requiredPlanCodes: ['STARTER_LAUNCH_2026', 'PLAN_STARTER']` |
| `ADDON_HOTEL_SPA_PRO` | `ADDON` | Hotel Pro | ₦20,000 | ₦200,000 | `unit: 'PROPERTY'`, `requiredPlanCodes: ['PROFESSIONAL_LAUNCH_2026', 'PLAN_PROFESSIONAL']` |
| `ADDON_HOTEL_SPA_BUSINESS` | `ADDON` | Hotel Business | ₦30,000 | ₦300,000 | `unit: 'PROPERTY'`, `requiredPlanCodes: ['BUSINESS_LAUNCH_2026', 'PLAN_BUSINESS']` |
| `ADDON_HOTEL_SPA_ENTERPRISE` | `ADDON` | Hotel Enterprise | Custom | Custom | `requiresApproval: true`, `unit: 'PROPERTY'` |

### 3.2 Granular Capability Modules (Included Inside Plans & Add-ons)

- `MODULE_SPA_CORE`: Appointments, Reception, Services, Therapists, Treatment Rooms, Spa POS, Basic Retail Inventory, Command Center.
- `MODULE_SPA_PACKAGES`: Memberships, Multi-session Packages, Prepaid Credits, Expiry/Redemption Tracking (Pro+ & Hotel Pro+).
- `MODULE_SPA_COMMISSIONS`: Therapist Commission Rules, Accrual & Payroll Integration (Pro+ & Hotel Pro+).
- `MODULE_SPA_CONSUMABLES`: Treatment Consumables BOM, Batch/Expiry, Costing & Product Recommendations (Pro+ & Hotel Pro+).
- `MODULE_SPA_ONLINE_BOOKING`: Public Spa Booking Widget (`apps/website`) (Pro+ & Hotel Pro+).
- `MODULE_SPA_MULTI_BRANCH`: Multi-location centralized inventory, branch transfers, group analytics (Business+ & Hotel Business+).

### 3.3 Entitlement & Limit Extensions

1. Extend `packages/db/src/billing.ts` `getEffectiveLimit` & `requirePlanLimit` limit keys with:
   - `'maxSpaLocations' | 'maxTherapists' | 'maxTreatmentRooms'`
2. Create `apps/web/src/lib/spa/spa-access.ts` (modeled on `public-access.ts`):
   - `hasSpaAccess(organizationId, propertyId)` -> checks `MODULE_SPA_CORE` OR any active `ADDON_HOTEL_SPA_*` / `PLAN_SPA_*` entitlement.
   - `requireSpaCapability(userId, capability, propertyId, permission)` -> combines subscription entitlement + RBAC (`hasPermission`).
   - `getSpaOperatingMode(propertyId)` -> returns `'STANDALONE'` vs `'HOTEL_INTEGRATED'`.
3. Update `reconcileOrganizationEntitlements` in `packages/db/src/billing.ts` so `ADDON_HOTEL_SPA_*` items also materialize their included `MODULE_SPA_*` entitlements automatically.
4. **Checkout & Upgrade Safety**: Update `planRank()` in `packages/db/src/billing.ts` and `apps/website/src/app/api/billing/checkout/route.ts` so Spa plans rank within their own `SPA` family (`SPA_STARTER < SPA_PROFESSIONAL < SPA_BUSINESS < SPA_ENTERPRISE`) and do not collide with Hotel PMS plan upgrades/downgrades.
5. **Terminal Licensing & Online Payment Accounts**:
   - Update `apps/web/src/lib/pos/property-licensing.ts`, `/api/v1/pos/activation/options`, `/api/v1/pos/activation`, and `/api/v1/pos/terminals/[id]/validate` to authorize `type === 'SPA'` outlets with `MODULE_SPA_CORE` (as well as `MODULE_PMS` + `MODULE_OPERATIONS`).

---

## 4. Database Schema Design (`packages/db/prisma/schema.prisma`)

### 4.1 Extensions to Existing Models

| Existing Model / Enum | Required Change | Why |
|---|---|---|
| `Property` | Add `propertyType String @default("HOTEL")` (`HOTEL \| STANDALONE_SPA \| HYBRID`) | Allows standalone spas to reuse POS, Warehouse, Tax, COA, and Terminal licensing without PMS/Rooms/Night Audit. |
| `PosTerminalType` | Add `SPA_POS`, `SPA_RECEPTION` | Enables dedicated Spa POS and Reception/Combined desktop terminal modes. |
| `PosOutlet` | Support `type = "SPA"` in outlet configs | Separates Spa outlet sales, shifts, and 1:1 `Warehouse` from Restaurant/Bar. |
| `StockTransactionSource` | Add `SPA_CONSUMPTION` | Distinguishes treatment consumable usage from retail `SALE` and `WASTE`. |
| `StockItem` + new `StockBatch` | Add `trackBatches Boolean @default(false)` on `StockItem`; create `StockBatch` | Delivers batch/lot & expiry monitoring for massage oils and skincare without breaking existing F&B stock workflows. |
| `RevenueCategory` / `GLMappingService` | Add Spa revenue codes (`4150` Spa Services, `4160` Spa Retail) & Liability (`2350` Spa Prepaid Liability) | Prevents Spa revenue from falling into `4250` Food or `4400` Other Revenue. |
| `Payslip` / `PayslipComponent` | Add optional `spaCommission Decimal @default(0)` | Enables approved therapist commissions to pay out cleanly through existing HR Payroll & Flutterwave payouts. |

### 4.2 New Spa Domain Models

All Spa tables include `organizationId` and `propertyId` (with `@@index([organizationId, propertyId])`) for strict multi-tenant & multi-branch isolation.

1. **`SpaLocation`** (`id`, `organizationId`, `propertyId`, `name`, `code`, `posOutletId @unique`, `warehouseId?`, `timezone`, `operatingHours Json`, `defaultTurnaroundMinutes Int @default(15)`, `allowOnlineBooking Boolean @default(false)`, `isActive`)
2. **`SpaServiceCategory`** (`id`, `organizationId`, `propertyId`, `spaLocationId`, `name`, `sortOrder`, `isActive`)
3. **`SpaService`** (`id`, `organizationId`, `propertyId`, `spaLocationId`, `categoryId`, `posProductId? @unique`, `name`, `code`, `description`, `treatmentType`, `durationMinutes`, `bufferMinutes`, `price Decimal(18,4)`, `taxRate`, `taxTreatment`, `requiresRoomType String?`, `allowPause Boolean @default(true)`, `isActive`)
4. **`SpaServiceConsumable`** (`id`, `spaServiceId`, `stockItemId`, `quantity Decimal(18,4)`, `unitOfMeasure`, `consumptionType`, `autoDeductOnComplete Boolean @default(true)`)
5. **`SpaProductRecommendation`** (`id`, `spaServiceId`, `posProductId`, `reasonNote`, `priority Int`, `isActive`)
6. **`SpaTherapist`** & **`SpaTherapistService`** (`id`, `organizationId`, `propertyId`, `spaLocationId`, `staffId @unique`, `displayName`, `bio`, `specialties String[]`, `defaultCommissionRuleId?`, `isActive`, `acceptingWalkIns Boolean @default(true)`)
7. **`SpaRoom`** (`id`, `organizationId`, `propertyId`, `spaLocationId`, `name`, `code`, `roomType`, `capacity Int @default(1)`, `status`, `turnaroundMinutes`, `isActive`)
8. **`SpaEquipment`** & **`SpaResourceBooking`** (`spaLocationId`, `appointmentId`, `roomId?`, `equipmentId?`, `therapistId?`, `startsAt`, `endsAt`, `bufferEndsAt`, `status`)
9. **`SpaAppointment`** & **`SpaAppointmentItem`** (Walk-in, Phone, Front Desk, Online; Hotel Guest vs External; Therapist/Room allocation; `posOrderId?`)
10. **`SpaTreatmentSession`** (`appointmentItemId @unique`, `status` [`READY | IN_PROGRESS | PAUSED | COMPLETED | ABORTED`], `startedAt`, `pausedAt`, `totalPausedSeconds`, `completedAt`, `therapistNotes`, `consumablesDeductedAt`, `commissionCalculatedAt`)
11. **`SpaMembershipPlan`** & **`SpaMembership`**
12. **`SpaPackage`**, **`SpaPackagePurchase`**, **`SpaPackageCredit`**, & **`SpaCreditLedger`**
13. **`SpaCommissionRule`** & **`SpaCommission`**

---

## 5. Core Integration Blueprints

### 5.1 Unified Spa POS & Guest Folio Checkout
- Reuse `PosOutlet`, `PosOrder`, `PosOrderItem`, `PosPayment`, `PosSession`, and `PaymentService.settleOrder()`.
- Combined Cart holds Treatments + Retail Products + Package/Membership purchases & redemptions, with split payments (`CASH`, `POS`, `BANK_TRANSFER`, `ROOM_CHARGE` for `CHECKED_IN` hotel guests).

### 5.2 Commercial & Accounting Posting Matrix

| Event | Debit Account | Credit Account | Trigger Point |
|---|---|---|---|
| **Booking Created (`SpaAppointment`)** | *None* | *None* | Never recognize revenue at booking time. |
| **Retail + Service POS Checkout** | `1000/1110/1120/1130` Tender Asset | `4150` Spa Service Rev / `4160` Spa Retail Rev / `2200` Tax / `2210` Svc Charge | `PosPayment` settled |
| **Hotel Guest Room Charge (`ROOM_CHARGE`)** | `1100` Guest Ledger (`FolioItem[SPA]`) | `4150` Spa Service Rev / `4160` Spa Retail Rev / `2200` Tax / `2210` Svc Charge | `PaymentService.settleOrder` |
| **Retail Product Sale COGS** | `5050` Spa Cost of Retail Goods | `1300` Inventory Asset | `InventoryService.commitSaleInTransaction` |
| **Treatment Completed (Consumables)** | `5060` Spa Treatment Consumables COGS | `1300` Inventory Asset | `SpaTreatmentSession` -> `COMPLETED` |
| **Package / Membership Sold** | Tender Asset / `1100` Guest Ledger | `2350` Spa Prepaid Liability | Package/Membership `PosPayment` settled |
| **Package Credit Redeemed** | `2350` Spa Prepaid Liability (`unitAllocatedValue`) | `4150` Spa Service Revenue | `SpaTreatmentSession` -> `COMPLETED` |
| **Therapist Commission Accrued** | `6150` Spa Commission Expense | `2150` Accrued Commissions Payable | `SpaTreatmentSession` -> `COMPLETED` |

### 5.3 Inventory, Consumables & Batch Expiry
- Each `SpaLocation` links 1:1 to a `PosOutlet` and `Warehouse`.
- `StockItem.stockType` distinguishes `SELLABLE` (retail), `CONSUMABLE` (oils/disposables via `SPA_CONSUMPTION`), and `HOUSEKEEPING` (towels/robes).
- `StockBatch` tracks `batchNumber` and `expiryDate` with FEFO deduction.

### 5.4 Application Shell, Navigation, Hybrid Roles & Customer Matrix

Create `apps/web/src/app/spa/layout.tsx` (`SpaLayout.tsx`) outside `(dashboard)` and `(fnb)`, with **capability-filtered sidebar navigation**:

| Persona / Role | Deployment Context | App & Shell | Landing Route | Key Permissions & Operational Behavior |
|---|---|---|---|---|
| **Spa Owner / Spa Manager** (`SPA_MANAGER`, Standalone `OWNER`) | Standalone & Hotel | `apps/web` (`SpaLayout`) | `/spa` | Full Spa Command Center. Hotel `GENERAL_MANAGER` / `CEO` keeps `/management` and switches via `AppSwitcher` / `/hub`. |
| **Spa Receptionist** (`SPA_RECEPTIONIST`) | Standalone & Hotel | `apps/web` (`SpaLayout`) | `/spa/calendar` | Walk-in/advance bookings, customer registration, intelligent slot booking, room/therapist assignment, POS/Room Folio handoff. |
| **Spa Cashier** (`SPA_CASHIER`) | Standalone & Hotel | `apps/web` (`SpaLayout` / Desktop `SPA_POS`) | `/spa/pos` | Focused 5-area Spa POS + `/spa/pos/shifts`. |
| **Combined Front Desk + Cashier** (`SPA_FRONT_DESK`, or dual-cap staff) | Standalone & Hotel | `apps/web` (`SpaLayout`) | `/spa/calendar` (with persistent **Spa POS** nav + Checkout action) | Exposes *both* Calendar/Reception and Spa POS/Shifts in one shell with zero shell switching or re-login. |
| **Therapist** (`SPA_THERAPIST`) | Standalone & Hotel | `apps/web` (`SpaLayout` Therapist mode) | `/spa/my-schedule` | Personal queue, **Start/Pause/Resume/Complete** timer, room-cleaning trigger, retail recommendation picker, personal commissions. |
| **Spa Stock Keeper** (`SPA_STOCK_KEEPER`) | Standalone Spa | `apps/web` (`SpaLayout`) | `/spa/inventory` | Retail SKUs, batch/expiry, GRNs, transfers, stocktake (never sees Hotel Kitchen/PMS). |
| **Central Hotel Stock Keeper** (`STOCK_KEEPER`) | Hotel + Spa | `apps/web` (`InventoryLayout`) | `/inventory` | Existing behavior preserved across all property warehouses including Spa Warehouse. |
| **Accountant / Finance** (`ACCOUNTANT`) | Standalone vs Hotel | `SpaLayout` / `AccountantLayout` | `/spa/accounting` (Standalone) / `/hub` (Hotel) | Standalone P&L/liability/tax vs. consolidated Hotel + Spa GL & Night Audit. |
| **External Customer & Hotel Guest** | Public / Guest | `apps/website` (never `apps/web`) | `/spa-book/[slug]` & `/spa-book/[slug]/account` | Online booking, packages, credit/expiry lookup, optional room charge for in-house hotel guests. |

### 5.5 Offline-First Desktop Architecture (Spa Reception & Spa Cashier)

1. **Static Export Rules (`apps/web/build-desktop.mjs` & `apps/web/src/app/spa/layout.tsx`)**:
   - Keep `/spa` in the Desktop static bundle (do **not** add `src/app/spa` to `dirsToHide`).
   - When `process.env.NEXT_PUBLIC_IS_DESKTOP === 'true'`, `apps/web/src/app/spa/layout.tsx` bypasses server-side `auth()` / Prisma and delegates auth/entitlements to `DesktopAuthGuard`, `useLodgeCoreSession`, and cached `EntitlementsJson`.
   - Use query parameters (`/spa/pos?appointmentId=...`) instead of dynamic `[id]` path segments.
2. **Terminal Modes (`TerminalBootstrapService.cs` & `apps/web/src/app/desktop/page.tsx`)**:
   - `SPA_POS`: boots `<PosApp mode="SPA" />` in-place.
   - `SPA_RECEPTION`: boots `TerminalAuthScreen` -> `/spa/calendar` with `/spa/pos` accessible in the same offline shell for combined Reception+Cashier operators.
3. **MAUI SQLite Tables & Sync Engine (`LocalDbContext.cs` & `SyncEngine.cs`)**:
   - Replicate `LocalSpa*` tables on pull, push Spa appointment/session events via `POST /api/v1/sync/push/spa`, and push POS/shift/room-charge events via `POST /api/v1/pos/sync/push`.
4. **Desktop Provisioning, Outlet & Terminal Model (`/desktop/provision`)**:
   - **1 `SpaLocation` = 1 `PosOutlet` (`type: 'SPA'`, `desktopTerminalEnabled: true`) + 1 `Warehouse` (1:1)**. Multiple `PosTerminal`s share that single `PosOutlet`.
   - Extend `property-licensing.ts`, `/api/v1/pos/activation/options`, and `/api/v1/pos/activation` to authorize `SPA` outlets using `MODULE_SPA_CORE` and allow selecting `SPA_RECEPTION` vs `SPA_POS` at activation time.

---

## 6. Intelligent Differentiators Architecture

1. **Intelligent Spa Appointment Scheduler** (`apps/web/src/lib/spa/scheduler-engine.ts`) — ranks qualified therapist + shift/leave + room + turnaround combinations (online & offline SQLite).
2. **Spa Command Center** (`/spa`) — live operational board + revenue/margin/stock/commission KPIs.
3. **Configurable Product Recommendations** — therapist selects recommended retail items on completion; surfaces as a 1-click upsell in `/spa/pos`.

---

## 7. Phased Implementation Plan (8 Phases — Offline-First)

- **Phase 1**: Commercial Catalog, Entitlements, Portal Onboarding, Terminal Licensing & `/spa` Foundation (Schema, Catalog, `/spa` shell, Services/Therapists/Rooms/Locations CRUD).
- **Phase 2**: Offline-First Reception, Calendar & Treatment Execution (`SpaAppointment`, `SpaTreatmentSession`, `LocalSpa*` SQLite + `/api/v1/sync/push/spa`, `SPA_RECEPTION` Desktop mode).
- **Phase 3**: Spa Retail Products, Consumables & Batch Expiry (`StockBatch`, `SpaServiceConsumable`, FEFO deduction, GRN/alerts).
- **Phase 4**: Unified Offline Spa POS, Accounting & Hotel Guest Folio Integration (`SPA_POS` Desktop mode, `/spa/pos`, `4150/4160/2350/5050/5060` GL accounts, `ROOM_CHARGE` + Night Audit integration).
- **Phase 5**: Memberships, Packages & Deferred Liability Accounting (`SpaMembership*`, `SpaPackage*`, `SpaCreditLedger`, offline credit sync).
- **Phase 6**: Therapist Commissions, Payroll Bridge & Spa Financial Analytics (`SpaCommission*`, `Payslip` claim/payout, treatment margins).
- **Phase 7**: Command Center, Intelligent Scheduler & Public Online Booking (`scheduler-engine.ts`, `/spa-book/[slug]` on `apps/website`).
- **Phase 8**: Hardware QA, Offline Regression & Production Rollout.
