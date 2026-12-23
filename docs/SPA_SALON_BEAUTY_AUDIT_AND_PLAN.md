# LodgeCore Spa, Salon, Barber, Nails and Beauty — Audit and File-by-File Implementation Plan

**Status:** Audit only. No application code, schema, or database migration was changed.

**Goal:** Extend the existing Spa module into a professional Salon, Barber, Nails and Beauty platform. Keep Front Desk, Desktop POS, Night Audit, and existing Spa transactions working.

---

## 1. Executive Summary

The current module is a strong spa core. It is not yet a full salon and beauty platform.

What already works:
- Service categories are free text. A spa can create categories such as Hair, Nails, Barber, or Bridal.
- Services have duration, buffer, price, tax, therapist count, delivery modes, and pause support.
- Therapists can be qualified per service.
- Rooms, equipment, and resource bookings can prevent double booking.
- Appointments, treatment sessions, packages, memberships, commissions, inventory, POS, hotel room charge, and offline Desktop sync exist.
- Public online booking exists for the same services.

Main gaps:
1. Service types are a fixed short list. Hair, nails, barbering, waxing, makeup, lashes, and brows must use `OTHER`.
2. There are no service variants or paid add-ons. A haircut cannot have short, medium, and long prices. Nails cannot have overlay, refill, removal, or art pricing.
3. Scheduling is room-centric. There is no general bookable resource for hair chairs, barber chairs, nail stations, lash beds, or makeup stations.
4. Booking has no processing-time model. Hair colour needs apply, process, and finish steps. A stylist may be free during processing while the station stays occupied.
5. There are no per-service intake, patch-test, or consent records.
6. Historical records do not store enough catalogue snapshots. Renaming or changing a service can change how old records display.
7. Service types and room types are duplicated in several files. This will drift.
8. POS checkout trusts service name and price sent by the client. This is unsafe for variants and add-ons.

Recommended architecture decisions:
- Use one shared catalogue definition package for departments, service types, resource kinds, and validation.
- Use a resource-based scheduling model. Do not keep adding room types for every salon station.
- Keep existing rooms, room IDs, service IDs, and item prices for compatibility. Add new models and nullable links.
- Snapshot service, variant, add-on, duration, price, and tax data on every booking, sale, commission, and credit redemption.
- Deploy database and web first. Deploy Desktop after the API supports the new fields.

---

## 2. Current Architecture Map

### 2.1 Data flow
- Web and website read and write Prisma models in `packages/db`.
- `/spa/*` pages use `DataProvider`. Online uses `OnlineDataProvider`. Desktop uses `DesktopDataProvider` over IPC.
- Desktop stores the full Spa cache as JSON in `SyncMetadata.SpaSnapshotJson`.
- Desktop does not have `LocalSpa*` SQLite tables. It has one snapshot JSON field plus normal `OutboxEvents`.
- Desktop sends Spa changes through `OutboxEvents` with `AggregateType = "SPA"` to `POST /api/v1/sync/push/spa`.
- Pull refreshes the whole Spa snapshot through `GET /api/v1/sync/pull`.
- Service catalogue changes are made online. Desktop consumes a read-only snapshot today.

### 2.2 Existing Spa domain models
- `SpaLocation`
- `SpaServiceCategory`
- `SpaService`
- `SpaTherapist`, `SpaTherapistService`
- `SpaRoom`, `SpaEquipment`, `SpaResourceBooking`
- `SpaAppointment`, `SpaAppointmentItem`, `SpaAppointmentItemTherapist`
- `SpaTreatmentSession`
- `SpaConsultationRoom`, `SpaConsultationMessage`, `SpaConsultationEvent`, `SpaConsultationRating`, `SpaConsultationFollowUp`
- `SpaRetailProduct`, `SpaServiceConsumable`, `SpaProductRecommendation`
- `SpaMembershipPlan`, `SpaMembership`, `SpaPackage`, `SpaPackagePurchase`, `SpaCreditLedger`
- `SpaCommissionRule`, `SpaCommission`
- `SpaTherapistSchedule`, `SpaTherapistLeave`, `SpaVoucher`
- `SpaLoyaltyProgram`, `SpaLoyaltyAccount`, `SpaLoyaltyTransaction`

Relevant existing shared models:
- `PosOrder`, `PosOrderItem`, `PosPayment`, `PosSession`
- `Folio`, `FolioItem`
- `StockItem`, `StockBatch`, `StockTransaction`
- `Payslip`

---

## 3. Audit Findings by Area

### 3.1 Prisma models and relationships

| File | Current state | Gap or risk |
| --- | --- | --- |
| `packages/db/prisma/schema.prisma` | `SpaService.treatmentType` is a string with comment list: `MASSAGE`, `FACIAL`, `BODY_TREATMENT`, `SCRUB`, `AROMATHERAPY`, `HYDROTHERAPY`, `OTHER`. | No Hair, Barber, Nail, Waxing, Makeup, Lash/Brow, or Beauty types. No department field. |
| `packages/db/prisma/schema.prisma` | `SpaServiceCategory` is per location and free text. | Good for menus. Does not provide a stable department code for reporting, packages, or filters. |
| `packages/db/prisma/schema.prisma` | `SpaService` has one price, one duration, one buffer, one POS product link, and one `requiresRoomType` string. | No variants. No add-ons. No hard resource requirement table. No processing steps. No intake or consent template. |
| `packages/db/prisma/schema.prisma` | `SpaRoom.roomType` is a free string with comment list: `SINGLE`, `COUPLES`, `SUITE`, `STEAM_SAUNA`, `HYDRO`. | No hair chair, barber chair, nail station, lash bed, makeup station, or wax room. |
| `packages/db/prisma/schema.prisma` | `SpaResourceBooking` links room, therapist, and equipment. | No generic `resourceId`. Capacity exists only on separate models. |
| `packages/db/prisma/schema.prisma` | `SpaAppointmentItem` stores `spaServiceId`, `durationMinutes`, `bufferMinutes`, `unitPrice`, `equipmentFee`, and `taxRate`. | Does not store service name, code, type, department, variant, add-ons, or tax treatment snapshot. `service` is `Restrict`, so old records need the service row to exist. |
| `packages/db/prisma/schema.prisma` | `SpaAppointment` links to guest, reservation, room, folio, and POS order. | No whole-booking summary snapshot. |
| `packages/db/prisma/schema.prisma` | `SpaTreatmentSession` stores therapist, room, status, timers, notes, and consumption/commission markers. | No step records and no processing-time state. Room is used for the full session. |
| `packages/db/prisma/schema.prisma` | `SpaServiceConsumable` is keyed by service and stock item. | No variant quantity or add-on consumption. |
| `packages/db/prisma/schema.prisma` | `SpaMembershipPlan.eligibleServiceTypes` is a string list. `SpaPackage.eligibleServiceId` allows one service only. | No department or multi-service eligibility. No eligibility check on redemption. |
| `packages/db/prisma/schema.prisma` | `SpaPackagePurchase` stores `packageCode`, customer, credits, and price. | Does not store package name, type, or eligibility snapshot. |
| `packages/db/prisma/schema.prisma` | `SpaMembership` stores plan relation, customer, price, credits, and discount. | Does not store plan name or code snapshot. |
| `packages/db/prisma/schema.prisma` | `SpaCommission` links to `spaServiceId` and `ruleId`. | Service relation is `SetNull`. No service/variant/rule snapshot. Reports must read live service data. |
| `packages/db/prisma/schema.prisma` | `SpaCreditLedger` links to appointment item, session, membership, package purchase, and POS order. | No direct redemption description snapshot. It depends on linked records. |
| `packages/db/prisma/schema.prisma` | `PosOrderItem` stores `productName`, quantity, price, tax, and total. | No service/variant/add-on snapshots. No stable department or service type. |
| `packages/db/prisma/migrations/20261213160000_add_spa_foundation/migration.sql` and later Spa migrations | Existing Spa tables and fields are added through incremental migrations. | New work must stay additive. Do not rewrite old migration files. |

### 3.2 Existing APIs and validation

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/web/src/app/api/v1/spa/services/route.ts` | Zod enum allows only the seven treatment types. Creates a linked `PosProduct` per service. PATCH updates both service and linked POS product. | Hardcoded type list. No variants, add-ons, department, resource requirement, steps, or intake. Category validation is not checked against the same location in every path. |
| `apps/web/src/app/api/v1/spa/rooms/route.ts` | Zod enum allows only five room types. Creates rooms and equipment. Room limit uses `maxTreatmentRooms`. | No generic resources. New stations would need schema and code changes. |
| `apps/web/src/app/api/v1/spa/therapists/route.ts` | Supports `qualifiedServiceIds` and free-text `specialties`. | Good base. No explicit skill link for service variants or resources. Variants usually do not need separate therapist qualification, but reporting and matching must use the parent service. |
| `apps/web/src/lib/spa/appointment-service.ts` | Main booking service. Locks location row, checks therapist, room, and equipment conflicts, creates items, therapists, sessions, and resource bookings. Uses service duration and live service price. | No variant or add-on. No strict resource kind matching. No snapshots. No reschedule function. No edit of existing items. |
| `apps/web/src/app/api/v1/spa/appointments/route.ts` | POST accepts service IDs and creates an appointment. GET returns live service details. | No variant, add-on, resource, or snapshot fields. GET displays live service name. |
| `apps/web/src/app/api/v1/spa/appointments/[id]/route.ts` | PATCH only supports `CHECK_IN`, `CANCEL`, and `NO_SHOW`. | No reschedule, no item edit, no staff or resource change. |
| `apps/web/src/lib/spa/scheduler-engine.ts` | Scores therapists and rooms, checks shifts, leave, buffer, and workload. | Room-only. If no room matches `requiresRoomType`, it falls back to any active room. No resource or step model. |
| `apps/web/src/app/api/v1/spa/scheduler/suggest/route.ts` | Loads service, therapists, rooms, and appointments for slot suggestions. | Does not load variants, add-ons, or resources. |
| `apps/web/src/app/api/v1/spa/sessions/[id]/transition/route.ts` | Supports start, pause, resume, and complete. | No processing step transition. Pause is whole-session only. |
| `apps/web/src/app/api/v1/spa/memberships/route.ts`, `memberships/redeem/route.ts` | Manage plans, packages, sales, and credits. | Redemption does not check eligible service, type, or department. |
| `apps/web/src/app/api/v1/spa/commissions/route.ts` | Manage rules by therapist and service. | No department, service type, or variant rule scope. |
| `apps/web/src/app/api/v1/spa/inventory/bom/route.ts` | BOM is keyed by service. | No variant or add-on quantity. |
| `apps/web/src/app/api/v1/spa/pos/checkout/route.ts` | Zod accepts `kind`, `spaServiceId`, `posProductId`, `name`, `quantity`, `unitPrice`, and tax fields from the client. | Client controls name and price. Server does not re-read service/variant price. |
| `apps/web/src/lib/spa/phase2-types.ts` | Shared client types for snapshot, appointment items, and helpers. | Types do not include variants, add-ons, department, or resources. |
| `apps/web/src/lib/spa/bootstrap.ts` | Ensures default Spa location and roles. Bootstrap route returns counts and locations. | Does not return a shared catalogue or resource list. |
| `apps/web/src/lib/spa/permissions.ts`, `spa-access.ts` | RBAC and entitlement gating. | Reusable without change. |

### 3.3 Web administration and booking interfaces

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/web/src/app/spa/services/page.tsx` | Hardcoded `TREATMENT_TYPES` array. Form supports one price and duration. Room type defaults to `SINGLE`. | Hardcoded list duplicates API. No department, variants, add-ons, resource requirements, steps, or intake. |
| `apps/web/src/app/spa/rooms/page.tsx` | Hardcoded room type options: Single, Couples, VIP Suite, Steam/Sauna, Hydro. | No salon stations. UI is room-only. |
| `apps/web/src/app/spa/calendar/page.tsx` | Multi-item booking. Selects service, therapist, room, and equipment. Uses live service data. | No variant/add-on, no resource picker, no processing timeline, no intake/consent, no reschedule. |
| `apps/web/src/app/spa/pos/page.tsx` | Cart uses `spaServiceId`, name, and `unitPrice`. Adds service, retail, equipment fee, and delivery fee. | No variant/add-on selection. Server trusts cart price. No snapshot display for variant/add-ons. |
| `apps/web/src/app/spa/my-schedule/page.tsx` | Therapist sees service from snapshot and controls session timer. | No variant/add-on, step, or consent display. |
| `apps/web/src/app/spa/memberships/page.tsx` | Manages plans and packages with one eligible service. | No department, type, multi-service, or variant eligibility. |
| `apps/web/src/app/spa/commissions/page.tsx` | Rules by therapist and service. | No department, type, or variant scope. |
| `apps/web/src/app/spa/inventory/page.tsx` | Service BOM uses `spaServiceId`. | No variant quantity. |
| `apps/web/src/app/spa/reports/page.tsx` | Displays financial and operational metrics. | No department, variant, resource utilization, or processing-time view. |
| `apps/web/src/app/spa/layout.tsx` | Sidebar and Spa shell. | Navigation may need a renamed Resources item. Keep existing routes stable. |
| `apps/web/src/app/spa/qr/page.tsx` | Staff QR generator. | No change unless QR landing gains department filters. |

### 3.4 Website public booking

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/website/src/app/api/public/spa/[slug]/route.ts` | Returns services with `treatmentType`, duration, and category name. Does not return variants or add-ons. | Cannot show variant or add-on selection. |
| `apps/website/src/app/spa-book/[slug]/page.tsx` | Server page loads services and passes them to `SpaBookingClient`. | No variants/add-ons/resources. |
| `apps/website/src/app/spa-book/[slug]/SpaBookingClient.tsx` | Groups services by category name. User chooses service, therapist, delivery mode, room, and equipment. | No department menu, variant, add-on, processing time, or consent. |
| `apps/website/src/app/api/public/spa/[slug]/book/route.ts` | Creates appointment directly with live service duration and price. Duplicates part of `appointment-service.ts`. | Does not use main booking service. Must be updated in parallel or it will create items without snapshots/variants. |
| `apps/website/src/lib/spa-booking.ts` | Public slot logic duplicates `apps/web/src/lib/spa/scheduler-engine.ts`. Room fallback also uses any room if no type match. | Needs resource-based scheduling and strict requirements. Keep in sync with web engine. |
| `apps/website/src/lib/spa-online-checkout.ts` | Initializes and verifies online payment. Uses live service price at payment and again during fulfillment. | Must use the selected variant and add-ons, and write snapshots. |
| `apps/website/src/app/api/public/spa/[slug]/checkout/route.ts` | Accepts item with `spaServiceId` and amount fields. | Must accept variant/add-on and validate price server-side. |
| `apps/website/src/app/api/public/spa/[slug]/portal/route.ts`, `account/route.ts`, `portal/.../cancel/route.ts` | Portal reads live service names and prices. | Historical display can change after catalogue edits. Use snapshots with legacy fallback. |
| `apps/website/src/lib/spa-customer-auth.ts` | Customer OTP/session. | No change. |
| `apps/website/src/lib/spa-entitlements.ts` | Package entitlement checks. | No change except package eligibility snapshot if needed. |

### 3.5 Desktop application and SQLite

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/desktop/LodgeCore.Desktop/Data/Entities/LocalSyncMetadata.cs` | Stores `SpaSnapshotJson`. | Spa catalogue and bookings are JSON, not relational SQLite tables. New snapshot fields can be added with no SQLite table migration. |
| `apps/desktop/LodgeCore.Desktop/Services/SyncEngine.cs` | Pull writes `spaSnapshot` raw to `SpaSnapshotJson`. Push sends `OutboxEvents` with `AggregateType = "SPA"` to `sync/push/spa`. | New fields must be backward compatible. New event types must be handled by server and regression test. |
| `apps/desktop/LodgeCore.Desktop/Services/LocalRepository.Spa.cs` | Creates local appointments from snapshot services, checks therapist and room conflicts, writes outbox event. Updates appointment status, session transitions, and room status. | Uses service duration/price only. No variant, add-on, resource, snapshots, reschedule, or steps. Local conflict check is room-centric. |
| `apps/desktop/LodgeCore.Desktop/Services/LocalRepository.Spa.Pos.cs` | Offline Spa POS cart checkout, refund, loyalty. Uses snapshot services and retail. | No variant/add-on. Local order snapshot uses cart name/price. |
| `apps/desktop/LodgeCore.Desktop/Services/LocalRepository.Spa.Packages.cs` | Creates plans/packages, sells memberships/packages, redeems credits from snapshot. | No package/plan snapshot fields and no eligibility check. |
| `apps/desktop/LodgeCore.Desktop/Services/LocalRepository.Spa.Inventory.cs` | Offline stock, batches, BOM. | BOM keyed by service. |
| `apps/desktop/LodgeCore.Desktop/OfflinePMSInterop.Spa.cs` | IPC pass-through to `LocalRepository`. | No new IPC needed if catalogue editing stays online-only. Extend only if desktop needs new actions. |
| `apps/desktop/LodgeCore.Desktop/MainPage.xaml.cs` | Has 21 `spa.*` IPC handlers. | Keep existing handler signatures. Add handlers only for new offline actions. |
| `apps/web/src/lib/desktop/DataProvider.ts`, `OnlineDataProvider.ts`, `DesktopDataProvider.ts` | Define the `spa` provider API. `DesktopDataProvider` calls `spa.getSnapshot`, `spa.createAppointment`, etc. | New admin fields are online-only unless a new provider method is added. Shared types must stay aligned. |
| `apps/web/src/app/spa/*` | Desktop builds these as static pages. | New UI must not use `useSearchParams`, `next/headers`, direct Prisma, or direct `fetch('/api/...')`. The phase 8 regression test checks this. |

### 3.6 POS and checkout

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/web/src/lib/spa/pos-service.ts` | Resolves service to a `PosProduct`, builds order, applies voucher/loyalty/tax, posts room charge and GL. | For service lines, `productName` and `unitPrice` come from the client cart. It resolves the product but does not enforce the service price. Historical order items store client name and price. |
| `apps/web/src/lib/spa/pos-utils.ts` | Pure cart totals, split payments, voucher logic. | Needs variant/add-on line shape and tests. |
| `apps/web/src/app/spa/pos/page.tsx` | Sends service cart lines with name and price. | Must send variant/add-on IDs and let server price them. |
| `apps/desktop/LodgeCore.Desktop/Services/LocalRepository.Spa.Pos.cs` | Offline checkout creates local order and event. | Must use snapshot variant/add-on price and send IDs for server revalidation. |
| `apps/web/src/app/api/v1/spa/pos/refund/route.ts` | Refund by order. | Keep. Add snapshot display only. |
| Front Desk POS files | Separate order and sync flow. | Do not change payment, shift, room charge, or Front Desk sync. Only add nullable snapshot fields to `PosOrderItem` and fill them for Spa orders. |

### 3.7 Offline synchronisation

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/web/src/app/api/v1/sync/pull/route.ts` | Loads Spa locations, categories, services, therapists, rooms, equipment, appointments, inventory, orders, packages, memberships, loyalty, and builds `spaSnapshot`. | Must include variants, add-ons, resources, resource requirements, and snapshot fields. Keep old keys unchanged. |
| `apps/web/src/app/api/v1/sync/push/spa/route.ts` | Handles 14 Spa event types: appointment created/check-in/cancel/no-show, session transition, room status, stock, BOM, POS checkout/refund, membership action, credit redeem, loyalty. | Must accept new payload fields and any new resource/reschedule events. No handler for catalogue edits today. |
| `apps/web/src/app/api/v1/sync/push/frontdesk/route.ts`, `frontdesk` sync | Separate Front Desk flow. | Do not touch except shared `PosOrderItem` additive fields. |
| `apps/desktop/LodgeCore.Desktop/Services/SyncEngine.cs` | Push Spa outbox batch, 5 attempts, then `DEAD_LETTER`; conflict status; ordering barriers from recent work. | New Spa events must follow same retry/conflict rules. Snapshot replacement must not erase local unsynced data. Current pull replaces whole snapshot; be careful with local optimistic data. |
| `apps/web/src/lib/spa/phase8-regression.test.ts` | Checks every `SPA_*` event has a server handler and every `spa.*` IPC has a C# handler. | It will fail if new events/handlers are added without matching updates. Good safety net. |

### 3.8 Packages, memberships, and commissions

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/web/src/lib/spa/membership-service.ts` | Creates plans/packages, sells memberships/packages, redeems credits, posts liability release to GL. | `redeemSpaCredit` does not check service eligibility. Package supports one eligible service. Plans use a type string list. No sale snapshots for plan/package name. |
| `apps/web/src/lib/spa/membership-utils.ts` | Pure credit validation and revenue release logic. | Keeps working. Add eligibility helpers and tests. |
| `apps/web/src/app/api/v1/spa/memberships/route.ts`, `redeem/route.ts` | Membership/package APIs. | Need eligibility fields, snapshots, and variant-aware package setup. |
| `apps/web/src/lib/spa/commission-service.ts` | Selects rule by therapist and service. Supports percentage/fixed and gross/net basis. Splits by therapist share. | No variant, add-on, service type, or department rules. No rule or service snapshot. `servicePrice` comes from appointment item. |
| `apps/web/src/lib/spa/commission-utils.ts` | Pure rule selection and amount math. | Extend specificity order for new rule scopes without changing old results. |
| `apps/web/src/app/spa/commissions/page.tsx`, `apps/web/src/app/api/v1/spa/commissions/route.ts` | Rules and overview. | Add new scopes and snapshot display. |
| `apps/desktop/.../LocalRepository.Spa.Pos.cs` / `Packages.cs` | Offline sale, credit redemption, package/plan creation. | Must send and display snapshots. Keep offline logic compatible with existing records. |

### 3.9 Inventory and reports

| File | Current state | Gap or risk |
| --- | --- | --- |
| `apps/web/src/lib/spa/inventory-service.ts` | BOM save, FEFO deduction on session completion, stock adjustments, transfers. | BOM applies to service only. Add variant and add-on rows. Do not deduct twice if steps are added. |
| `apps/web/src/lib/spa/inventory-utils.ts` | Pure FEFO and unit conversion. | No change unless add-on or variant consumption needs new conversion. |
| `apps/web/src/lib/spa/reports-service.ts` | Revenue, retail vs service, consumables, commission, therapist leaderboard, prepaid totals. | Service/retail split uses `SpaRetailProduct` presence or category name `Spa Retail`. Service names and prices come from live relations. No department/variant/resource views. |
| `apps/web/src/app/api/v1/spa/reports/route.ts`, `apps/web/src/app/spa/reports/page.tsx` | Report API and UI. | Add department, service type, variant, resource utilization, and processing-time filters. |

### 3.10 Existing tests and coverage

| File | Covers | Missing |
| --- | --- | --- |
| `apps/web/src/lib/spa/scheduler-engine.test.ts` | Slot conflicts, buffers, therapist matching. | Resource kinds, variants, processing steps. |
| `apps/web/src/lib/spa/phase2-types.test.ts` | Overlap, timers, slot suggestion, delivery surcharge. | Snapshot and variant types. |
| `apps/web/src/lib/spa/pos-utils.test.ts` | Checkout totals and validation. | Variant/add-on totals and server price validation. |
| `apps/web/src/lib/spa/commission-utils.test.ts` | Rule selection and commission math. | New rule scopes and snapshot immutability. |
| `apps/web/src/lib/spa/commission-utils.test.ts`, `apps/web/src/lib/spa/phase8-regression.test.ts` | Core math and wired gates. | End-to-end API tests for booking and checkout. |
| `apps/web/src/lib/spa/membership-utils.test.ts` | Credit validation and revenue release. | Eligibility enforcement and sale snapshots. |
| `apps/web/src/lib/spa/inventory-utils.test.ts` | FEFO and conversions. | Variant/add-on BOM. |
| `apps/web/src/lib/spa/phase8-regression.test.ts` | IPC parity, sync event parity, static-export safety, commercial math, entitlement gates. | New variant/resource flows. Must update expected counts if event or IPC counts change. |
| `apps/web/src/lib/spa/consultation-acceptance.test.ts` | Consultation rules. | No change expected. |
| `apps/web/src/lib/spa/staff-role-assignment.test.ts` | Spa staff roles. | No change expected. |
| `packages/db/tests/spa-catalog.test.ts`, `spa-loyalty.test.ts` | Billing catalogue and loyalty. | Service catalogue contract tests. |
| `apps/website/src/lib/spa-customer-auth.test.ts` | Customer auth. | Public booking variants, resources, checkout. |

No integration test covers `createSpaAppointment`, `createSpaAppointment` via sync, public booking, or `checkoutSpaOrder` with the real database. This is a major regression gap for the new work.

---

## 4. Target Architecture Decisions

### 4.1 One shared catalogue
Create `packages/types/src/spa-catalog.ts` as the single source for:
- Departments: `SPA`, `SALON`, `BARBER`, `NAILS`, `BEAUTY`, `MAKEUP`, `WELLNESS`.
- Service types: existing seven plus `HAIR`, `BARBER`, `NAIL`, `WAXING`, `MAKEUP`, `LASH_BROW`, `AESTHETIC`, `WELLNESS`.
- Resource kinds: `TREATMENT_ROOM`, `HAIR_CHAIR`, `BARBER_CHAIR`, `NAIL_STATION`, `LASH_BED`, `MAKEUP_STATION`, `WAX_ROOM`, `HYDRO`, `SAUNA`, `EQUIPMENT`, `OTHER`.
- Labels, sort order, and Zod schemas.

Use it in Web, API, and website. Desktop UI is bundled from `apps/web`, so it receives the same definitions. Desktop C# code must not hardcode service type lists. It reads service and variant records from the snapshot and passes codes through.

Variants and add-ons are database rows. They travel to Desktop in the snapshot. Do not duplicate their definitions in C#.

### 4.2 Resource-based scheduling
Add a generic `SpaResource` model. It covers treatment rooms, chairs, stations, beds, and equipment.

Keep `SpaRoom` and `roomId` for compatibility:
- Existing appointments, bookings, reports, and APIs continue to use `roomId`.
- New resources have `legacyRoomId` when they map to an existing room.
- New appointment items and resource bookings get nullable `resourceId`.
- New writes set both `roomId` and `resourceId` when the resource maps to a room.
- Old records without `resourceId` still work.

Service resource requirements:
- Add `SpaServiceResourceRequirement` for service or variant.
- It stores required resource kind, optional exact resource, quantity, and whether fallback to another kind is allowed.
- For new requirements, fallback is false by default. The current silent fallback to any room must not apply.

### 4.3 Historical snapshots
Every booking and completed sale must keep its own copy of:
- Service name, code, type, department.
- Variant name, code, duration, price.
- Add-on names, codes, durations, prices.
- Final duration, buffer, unit price, add-on total, tax rate, tax treatment.
- Rule name/rate/type on commission.
- Plan/package name, price, credits, and eligibility on purchase.

Old records keep working:
- All new snapshot fields are nullable.
- Read paths use snapshot first, then live relation fallback for legacy rows.
- Do not overwrite old snapshots. Do not backfill names from current catalogue because that can rewrite history.
- Do not delete service rows that are referenced by history. `SpaService` delete remains blocked by `Restrict`.

### 4.4 Compatibility rules
- Additive schema only. No enum type removal. Existing string values stay valid.
- Existing API fields stay. New fields are optional.
- Existing pricing and payment flows stay. Server re-prices only lines that have a `spaServiceId`.
- Front Desk, POS, Night Audit, and room charge code paths do not change except nullable `PosOrderItem` snapshot fields.
- Catalogue editing stays online-only in Web. Desktop stays read-only for services, variants, add-ons, resources, and templates.
- Any new Desktop action needs a new provider method, IPC handler, sync event, and phase 8 test update.

---

## 5. Target Data Model

### 5.1 New catalogue models
- `SpaServiceVariant`
  - `id`, `organizationId`, `propertyId`, `spaLocationId`, `spaServiceId`
  - `name`, `code`, `durationMinutes`, `bufferMinutes`, `price`, `taxRate`
  - `attributes Json?` (for hair length, nail type, size, etc.)
  - `posProductId?`, `isDefault`, `isActive`, `sortOrder`
  - Unique `(spaServiceId, code)`
- `SpaServiceAddon`
  - `id`, scope fields, `name`, `code`, `price`, `durationMinutes`, `bufferMinutes`
  - `attributes Json?`, `isActive`, `sortOrder`
- `SpaServiceAddonLink`
  - `serviceId`, `addonId`, optional `variantId`, `isDefault`, `sortOrder`
  - Allows one add-on to apply to many services.
- `SpaServiceVariant` and add-ons can have optional linked `PosProduct` only if separate POS reporting is needed. Default flow keeps them on the service line.

### 5.2 New resource models
- `SpaResource`
  - Scope fields, `name`, `code`, `kind`, `capacity`, `status`, `turnaroundMinutes`
  - `legacyRoomId? @unique`, `notes`, `isActive`
  - Unique `(spaLocationId, code)`
- `SpaServiceResourceRequirement`
  - Scope fields, `spaServiceId`, optional `variantId`, optional `addonId`
  - `resourceKind`, optional `resourceId` (exact resource), `quantity`
  - `allowFallback` default false
- Extend existing models:
  - `SpaAppointmentItem.resourceId?`
  - `SpaResourceBooking.resourceId?`
  - Add indexes on `(spaLocationId, resourceId, startsAt, bufferEndsAt)`.

### 5.3 New scheduling step models
- `SpaServiceStep`
  - `spaServiceId`, optional `variantId`, `sequence`, `name`
  - `durationMinutes`, `requiresTherapist`, `holdsTherapist`, `holdsResource`
  - `resourceKind?`, `isActive`
  - Example hair colour: apply 30 (therapist + chair), process 30 (chair only), finish 20 (therapist + chair).
- `SpaAppointmentItemStep`
  - `appointmentItemId`, `sequence`, `nameSnapshot`
  - `durationMinutes`, `scheduledStart`, `scheduledEnd`
  - `status`, `therapistId?`, `resourceId?`
- When a service has no steps, use one step matching current behavior. This keeps old services unchanged.

### 5.4 New intake and consent models
- `SpaServiceFormField`
  - `spaServiceId`, optional `variantId`, `fieldKey`, `label`, `fieldType`
  - `options Json?`, `required`, `isSafety`, `sortOrder`, `isActive`
- `SpaAppointmentIntake`
  - `appointmentId`, optional `appointmentItemId`
  - `fieldKey`, `labelSnapshot`, `value`, `capturedAt`, `capturedBy`
- `SpaServiceConsentTemplate`
  - `spaServiceId`, optional `variantId`, `title`, `body`, `version`, `requiresSignature`, `isActive`
- `SpaAppointmentConsent`
  - `appointmentId`, optional `templateId`
  - `titleSnapshot`, `bodySnapshot`, `version`, `signedName`, `signedAt`, `capturedBy`
- Patch test: store patch-test date as a safety form field. Add optional `patchTestRequiredHours` on the service/variant. Show a staff warning when missing or too recent. Do not claim medical diagnosis or give medical advice.

### 5.5 Snapshot fields
Add nullable snapshot fields to existing models:

| Model | Add |
| --- | --- |
| `SpaAppointment` | `catalogueSnapshotVersion Int?`, optional `serviceSummarySnapshot Json?` |
| `SpaAppointmentItem` | `serviceNameSnapshot`, `serviceCodeSnapshot`, `departmentSnapshot`, `serviceTypeSnapshot`, `variantId?`, `variantNameSnapshot`, `variantCodeSnapshot`, `addonsSnapshot Json?`, `serviceBasePrice`, `addonsTotal`, `taxTreatmentSnapshot` |
| `SpaCommission` | `appointmentItemId?`, `serviceNameSnapshot`, `departmentSnapshot`, `variantNameSnapshot`, `ruleNameSnapshot`, `ruleRateSnapshot`, `ruleTypeSnapshot` |
| `SpaPackagePurchase` | `packageNameSnapshot`, `packageTypeSnapshot`, `eligibleServiceSnapshot Json?`, `validityDaysSnapshot` |
| `SpaMembership` | `planNameSnapshot`, `planCodeSnapshot`, `eligibleServiceTypesSnapshot String[]` |
| `SpaCreditLedger` | optional `serviceNameSnapshot`, `departmentSnapshot`, `variantNameSnapshot`, `creditDescriptionSnapshot` |
| `PosOrderItem` | optional `serviceDepartmentSnapshot`, `serviceTypeSnapshot`, `variantNameSnapshot`, `addonsSnapshot Json?`, `serviceCodeSnapshot` |

Keep `SpaAppointmentItem.unitPrice` as the final service unit price. Store base price and add-on total separately for reporting.

### 5.6 Package and commission model changes
- `SpaPackage`: add join table `SpaPackageEligibleService` or keep `eligibleServiceId` and add `eligibleServiceIdsSnapshot`. Prefer a join table `SpaPackageEligibleItem` with optional variant, service, department, or service type scope.
- `SpaCommissionRule`: add optional `department`, `serviceType`, and `variantId`. Keep existing therapist and service fields.
- Rule specificity must preserve current results. New order: variant > service > service type > department > therapist > location. If old rules do not use new fields, they score as before.
- `redeemSpaCredit`: check that the appointment item service/variant is allowed by the package or membership. If no restriction exists, allow as today.

---

## 6. Phased File-by-File Implementation Plan

### Priority 1 — Phases 1–3: Catalogue, variants, add-ons, and resources

#### Phase 1: Shared catalogue and service types

| File | Change |
| --- | --- |
| `packages/types/src/spa-catalog.ts` (new) | Add departments, service types, resource kinds, labels, statuses, and Zod schemas. |
| `packages/types/src/index.ts` | Export the new catalogue module. |
| `apps/web/src/lib/spa/phase2-types.ts` | Re-export or import catalogue types. Add variant, add-on, resource, and snapshot fields to client types. |
| `packages/db/prisma/schema.prisma` | Add `department` and `serviceType` fields to `SpaService`; keep `treatmentType` as a compatible alias/value. Add `SpaService.department`. No migration in this audit. |
| `apps/web/src/app/api/v1/spa/services/route.ts` | Replace hardcoded Zod enum with shared schema. Accept and return `department`. Validate category belongs to the same location. |
| `apps/web/src/app/api/v1/spa/bootstrap/route.ts` | Return departments, service types, and resource kinds from the shared package. |
| `apps/web/src/app/spa/services/page.tsx` | Remove local `TREATMENT_TYPES`. Import shared list and labels. Add department selector. |
| `apps/website/src/app/api/public/spa/[slug]/route.ts` | Return department, variant, add-on, and resource data. |
| `apps/website/src/app/spa-book/[slug]/page.tsx`, `SpaBookingClient.tsx` | Show department labels and types from API. No hardcoded type list. |
| `apps/web/src/lib/spa/reports-service.ts` | Add department and service type grouping. |
| `packages/db/prisma/catalog-spa.ts`, `packages/db/src/spa-billing.ts` | No change to billing plans. Add a new seed/helper only if default catalogue rows are needed. |

#### Phase 2: Variants and add-ons

| File | Change |
| --- | --- |
| `packages/db/prisma/schema.prisma` | Add `SpaServiceVariant`, `SpaServiceAddon`, `SpaServiceAddonLink`. Add snapshot fields to `SpaAppointmentItem`, `PosOrderItem`, commission, package purchase, membership, and credit ledger. |
| `apps/web/src/app/api/v1/spa/services/route.ts` | Include variants and add-ons in GET. Validate default variant rule. Keep existing service price as fallback. |
| `apps/web/src/app/api/v1/spa/services/[id]/variants/route.ts` (new) | Create, update, list, and archive variants. Validate price, duration, and code. |
| `apps/web/src/app/api/v1/spa/services/[id]/add-ons/route.ts` (new) | Create, update, link, and archive add-ons. |
| `apps/web/src/app/spa/services/page.tsx` | Add variant editor and add-on editor. Show total duration and price preview. |
| `apps/web/src/lib/spa/appointment-service.ts` | Accept `variantId` and `addonIds`. Resolve variant or default. Compute total duration, buffer, price, and tax. Write all snapshot fields. |
| `apps/web/src/app/api/v1/spa/appointments/route.ts` | Accept and validate `variantId`, `addonIds`, and resource fields. Return snapshot fields. |
| `apps/web/src/lib/spa/scheduler-engine.ts` | Use selected variant duration/buffer. |
| `apps/web/src/app/api/v1/spa/scheduler/suggest/route.ts` | Accept `variantId` and load variants/add-ons. |
| `apps/web/src/lib/spa/pos-service.ts` | For lines with `spaServiceId`, load service and variant from DB. Recalculate base price, add-on total, tax, and name. Reject client price mismatch. Snapshot order item fields. Keep non-service lines unchanged. |
| `apps/web/src/app/api/v1/spa/pos/checkout/route.ts` | Add `variantId`, `addonIds`, and optional `serviceName` to schema. Keep retail path compatible. |
| `apps/web/src/lib/spa/pos-utils.ts`, `pos-utils.test.ts` | Add variant/add-on line fields and total tests. |
| `apps/web/src/app/spa/pos/page.tsx` | Add variant and add-on picker. Send IDs. Display server confirmation snapshot. |
| `apps/website/src/app/spa-book/[slug]/SpaBookingClient.tsx` | Add variant and add-on selection. Show final duration and price. |
| `apps/website/src/app/api/public/spa/[slug]/book/route.ts` | Resolve variant and add-ons. Use the same pricing rules as `appointment-service.ts`. Write snapshots. |
| `apps/website/src/lib/spa-online-checkout.ts` | Price selected variant and add-ons. Store snapshot at appointment creation and at fulfillment. |
| `apps/website/src/app/api/public/spa/[slug]/checkout/route.ts` | Accept variant/add-on IDs. Validate amount server-side. |
| `apps/website/src/app/api/public/spa/[slug]/portal/route.ts`, `account/route.ts` | Read snapshot first, then live relation fallback. |
| `apps/web/src/lib/spa/membership-service.ts` | Add package eligibility join/check. Enforce on redemption. Snapshot plan/package sale data. |
| `apps/web/src/app/api/v1/spa/memberships/route.ts`, `memberships/redeem/route.ts` | Accept eligibility fields. Return snapshots. |
| `apps/web/src/lib/spa/commission-service.ts`, `commission-utils.ts` | Add variant/department/type matching. Preserve old rule results. Snapshot rule and service details. |
| `apps/web/src/lib/spa/inventory-service.ts` | Allow BOM by variant or add-on. Keep service-level BOM for old rows. |
| `apps/web/src/lib/spa/reports-service.ts` | Use snapshots. Add variant and department totals. Stop relying on category name `Spa Retail`. |
| `apps/web/src/lib/spa/phase8-regression.test.ts` | Add snapshot immutability checks and update expected counts only if needed. |

#### Phase 3: Resource-based stations

| File | Change |
| --- | --- |
| `packages/db/prisma/schema.prisma` | Add `SpaResource` and `SpaServiceResourceRequirement`. Add nullable `resourceId` to `SpaAppointmentItem` and `SpaResourceBooking`. Keep `SpaRoom`. |
| `apps/web/src/app/api/v1/spa/resources/route.ts` (new) | CRUD for resources. Validate kind against shared catalogue. Enforce location limits. |
| `apps/web/src/app/api/v1/spa/rooms/route.ts` | Keep old room endpoints working. Return linked resource where present. Do not remove existing room types. |
| `apps/web/src/app/spa/rooms/page.tsx` | Rename UI to Resources & Stations or add a tabbed page. Keep `/spa/rooms` route. Add resource kind options from shared catalogue. |
| `apps/web/src/app/spa/calendar/page.tsx` | For new services, pick a resource of the required kind. Show resource name. Keep fallback room field for legacy services. |
| `apps/web/src/lib/spa/scheduler-engine.ts`, `scheduler-engine.test.ts` | Schedule resources by kind. Enforce strict requirements. Keep legacy room logic when no resource requirement exists. |
| `apps/web/src/lib/spa/appointment-service.ts` | Check conflicts by `resourceId`. Create resource bookings. Keep room booking when the resource maps to a legacy room. |
| `apps/web/src/app/api/v1/spa/scheduler/suggest/route.ts` | Load resources and requirements. |
| `apps/website/src/lib/spa-booking.ts` | Update public slots to resource-based scheduling. |
| `apps/website/src/app/api/public/spa/[slug]/book/route.ts` | Allocate resources strictly. Write resource bookings. |
| `apps/web/src/app/api/v1/spa/services/route.ts` | Accept resource requirements for service/variant. |
| `apps/web/src/app/spa/services/page.tsx` | Add resource kind or exact resource selector per service/variant. |
| `apps/web/src/app/api/v1/spa/rooms/route.ts` or new resources route | Keep equipment and room status endpoints compatible. |
| `apps/desktop/.../LocalRepository.Spa.cs` | Read resources from snapshot. Check resource conflicts. Add `resourceId` to local item and outbox payload. |
| `apps/desktop/.../LocalRepository.Spa.cs` `UpdateSpaRoomStatusAsync` | Accept resource ID or add a separate resource status method. Keep old event name for legacy rooms. |
| `apps/web/src/app/api/v1/sync/push/spa/route.ts` | Handle `resourceId` in appointment events. Add `SPA_RESOURCE_STATUS` if Desktop updates resources. Keep `SPA_ROOM_STATUS` handler. |
| `apps/web/src/app/api/v1/sync/pull/route.ts` | Add `resources`, `serviceVariants`, `serviceAddons`, and requirement data to `spaSnapshot`. |
| `apps/web/src/lib/spa/phase8-regression.test.ts` | Add new `SPA_*` event parity if any new event is added. |

### Priority 2 — Phases 4–5: Processing time, steps, intake, and consent

#### Phase 4: Processing time and steps

| File | Change |
| --- | --- |
| `packages/db/prisma/schema.prisma` | Add `SpaServiceStep` and `SpaAppointmentItemStep`. |
| `apps/web/src/app/api/v1/spa/services/[id]/steps/route.ts` (new) | Manage step templates per service or variant. |
| `apps/web/src/app/spa/services/page.tsx` | Add step editor. Example: apply, process, finish. Flag which steps hold a therapist and which hold only the resource. |
| `apps/web/src/lib/spa/appointment-service.ts` | Build item steps. Create resource bookings for full resource time and therapist bookings only for active steps. Record step snapshots. |
| `apps/web/src/lib/spa/scheduler-engine.ts` | Check therapist availability per active step and resource availability for full item time. |
| `apps/website/src/lib/spa-booking.ts`, public book/checkout | Apply the same step logic or call a shared server helper. |
| `apps/web/src/app/api/v1/spa/sessions/[id]/transition/route.ts` | Support step start/complete or keep session-level actions and derive current step. Do not break existing start/pause/resume/complete. |
| `apps/web/src/app/spa/calendar/page.tsx`, `my-schedule/page.tsx` | Show processing timeline and current step. |
| `apps/desktop/.../LocalRepository.Spa.cs` | Build local step records and resource bookings from snapshot. Add step state to session transition payload. |
| `apps/web/src/app/api/v1/sync/push/spa/route.ts` | Accept step fields in appointment and session events. |
| `apps/web/src/lib/spa/commission-service.ts` | Accrue once per session after completion, not per step. |
| `apps/web/src/lib/spa/inventory-service.ts` | Deduct consumables once per session or per step exactly once. Use an idempotent marker. |

#### Phase 5: Intake and consent

| File | Change |
| --- | --- |
| `packages/db/prisma/schema.prisma` | Add `SpaServiceFormField`, `SpaAppointmentIntake`, `SpaServiceConsentTemplate`, `SpaAppointmentConsent`. Add optional `patchTestRequiredHours` to service/variant. |
| `apps/web/src/app/api/v1/spa/services/[id]/forms/route.ts` (new) | Manage intake fields and consent templates. |
| `apps/web/src/app/api/v1/spa/appointments/[id]/intake/route.ts` (new) | Read and save intake and consent snapshots. |
| `apps/web/src/app/spa/services/page.tsx` | Add form builder and patch-test rule. |
| `apps/web/src/app/spa/calendar/page.tsx` | Capture intake and consent during booking or check-in. Show warnings. |
| `apps/website/src/app/spa-book/[slug]/SpaBookingClient.tsx` | Show required fields and consent before booking. |
| `apps/website/src/app/api/public/spa/[slug]/book/route.ts` | Validate required fields and store snapshots. |
| `apps/web/src/app/spa/my-schedule/page.tsx` | Show safety alerts and signed consent status. |
| `apps/website/src/app/spa-book/[slug]/portal/route.ts` | Show booked service snapshot, not only live service name. |
| `apps/web/src/app/api/v1/sync/pull/route.ts` | Include form fields, consent templates, and appointment intake in snapshot. |
| `apps/desktop/.../LocalRepository.Spa.cs`, `LocalRepository.Spa.Packages.cs` | Read templates from snapshot and pass intake/consent in appointment payload. |

### Priority 3 — Phase 6: Pricing, commissions, inventory, and reporting

| File | Change |
| --- | --- |
| `packages/db/prisma/schema.prisma` | Add commission scope fields, package eligibility join, and snapshot columns listed in section 5.5. |
| `apps/web/src/lib/spa/commission-utils.ts`, `commission-service.ts` | Select rules by variant, service, type, department, and therapist. Keep old results when new scopes are empty. Snapshot rule and service. |
| `apps/web/src/app/api/v1/spa/commissions/route.ts`, `apps/web/src/app/spa/commissions/page.tsx` | Add scope selectors and snapshot display. |
| `apps/web/src/lib/spa/membership-service.ts`, `membership-utils.ts` | Enforce package/membership eligibility. Support multi-service, department, type, and variant rules. Snapshot purchases. |
| `apps/web/src/app/api/v1/spa/memberships/route.ts`, `memberships/redeem/route.ts`, `spa/memberships/page.tsx` | Add eligibility UI and snapshot display. |
| `apps/web/src/lib/spa/inventory-service.ts`, `inventory-utils.ts` | Add variant and add-on BOM quantities. Keep old service BOM. |
| `apps/web/src/app/api/v1/spa/inventory/bom/route.ts`, `spa/inventory/page.tsx` | Add variant/add-on BOM selection. |
| `apps/web/src/lib/spa/reports-service.ts`, `apps/web/src/app/api/v1/spa/reports/route.ts`, `spa/reports/page.tsx` | Report by department, service type, variant, resource utilization, and processing time. Use snapshots for history. |
| `apps/web/src/app/spa/memberships/page.tsx`, `commissions/page.tsx`, `reports/page.tsx` | Show new filters and breakdowns. |
| `apps/web/src/lib/spa/pos-service.ts` | Snapshot department, type, variant, and add-ons on `PosOrderItem`. Keep GL, voucher, loyalty, room charge, and refund logic. |
| `apps/web/src/lib/spa/phase8-regression.test.ts` | Add regression checks for legacy commission, package, and report results. |

### Priority 4 — Phase 7: Offline sync, migration, and end-to-end tests

| File | Change |
| --- | --- |
| `packages/db/prisma/migrations/<new>/migration.sql` | Create only in implementation. Add tables and nullable columns. No destructive edit. Add indexes. No enum removal. |
| `apps/web/src/app/api/v1/sync/pull/route.ts` | Add new snapshot keys: `serviceVariants`, `serviceAddons`, `resources`, `resourceRequirements`, `serviceSteps`, `formFields`, `consentTemplates`. Keep old keys. |
| `apps/web/src/app/api/v1/sync/push/spa/route.ts` | Accept new payload fields. Add handlers for new events: `SPA_RESOURCE_STATUS`, `SPA_RESOURCE_UPSERT` if online desktop editing is enabled, `SPA_APPOINTMENT_RESCHEDULED`, `SPA_INTAKE_SAVED`, `SPA_CONSENT_SAVED`. Keep all old handlers. |
| `apps/desktop/.../LocalRepository.Spa.cs` | Read variants/add-ons/resources from snapshot. Build snapshots. Add resource conflict checks. Add reschedule if needed. |
| `apps/desktop/.../LocalRepository.Spa.Pos.cs` | Use snapshot price and write service/variant/add-on snapshot on local order. |
| `apps/desktop/.../LocalRepository.Spa.Packages.cs` | Include plan/package eligibility and snapshot fields. |
| `apps/desktop/.../LocalRepository.Spa.Inventory.cs` | Support variant BOM in local snapshot and outbox. |
| `apps/desktop/.../SyncEngine.cs` | Verify pull preserves new snapshot fields. Verify all new outbox events are retried and ordered. No SQLite table migration is expected for snapshot JSON. |
| `apps/web/src/lib/desktop/DataProvider.ts`, `OnlineDataProvider.ts`, `DesktopDataProvider.ts` | Extend types. Add provider methods only for new offline actions. |
| `apps/desktop/.../MainPage.xaml.cs` | Add IPC handlers for new offline actions, if any. Keep old handlers unchanged. |
| `apps/web/src/lib/spa/phase8-regression.test.ts` | Update handler parity and static-export checks. Do not weaken them. |
| `apps/website/src/app/api/public/spa/[slug]/portal/route.ts`, `account/route.ts` | Return snapshot fields with legacy fallback. |
| `docs/releases/` | Add release note for the new version. Deploy DB and web before Desktop. |

---

## 7. Snapshot Contract

Create a helper module, for example `apps/web/src/lib/spa/snapshot.ts`, and mirror the contract in `packages/types/src/spa-catalog.ts`.

Required snapshot on booking creation:
```text
serviceId, serviceName, serviceCode, department, serviceType
variantId, variantName, variantCode
addons: [{ id, name, code, durationMinutes, price }]
durationMinutes, bufferMinutes, serviceBasePrice, addonsTotal, unitPrice
taxRate, taxTreatment
```

Required snapshot on sale (POS order item):
```text
productName (service name), serviceCode, department, serviceType
variantName, addons summary
quantity, unitPrice, discount, taxRate, taxTreatment, total
```

Required snapshot on commission:
```text
appointmentItemId, serviceName, department, variantName
ruleName, ruleRate, ruleType, eligibleBasis
eligibleRevenue, commissionAmount
```

Required snapshot on package/membership sale:
```text
plan or package name, code, type, price, credits, validity, eligibility
```

Rules:
- Snapshot at creation time. Never update snapshot fields when the catalogue changes.
- Snapshot fields are nullable for old rows. Read fallback uses the live relation only when the snapshot is null.
- Do not delete referenced services, variants, plans, or rules. Use soft delete (`isActive = false`).

---

## 8. Regression and Migration Safety Plan

### 8.1 Protected areas
Do not change:
- Front Desk booking, room status, check-in, check-out, and folio posting.
- Desktop POS order, shift, cash, payment, and Front Desk sync flows.
- Night Audit, room charge routing, GL account mapping, and tax posting.
- Existing payment methods and split payment validation.
- Existing Spa loyalty and voucher formulas.
- Existing appointments, orders, commissions, and credit ledger rows.

### 8.2 Additive migration only
- New tables only.
- New nullable columns only on existing tables.
- New indexes only.
- No column rename, drop, or type change.
- No enum removal.
- No backfill of historical names from current catalogue.

### 8.3 Deploy order
1. Database migration.
2. Web API and web app.
3. Website public booking and checkout.
4. Desktop release.
5. Staff enable variants/add-ons/resources per service.
6. Staff create new services with new resource types.

Old Desktop versions must keep working while the server has new fields. Old snapshot readers ignore extra JSON keys. New Desktop versions must tolerate a snapshot without new keys and use legacy room/service fields.

### 8.4 Sync safety
- New event types must have a server handler in `sync/push/spa/route.ts`.
- New event types must be included in retry and ordering rules in `SyncEngine.cs` where applicable.
- Payloads must remain valid JSON for old and new desktop versions.
- Catalogue edits stay online-only. This avoids offline catalogue conflicts and keeps Desktop simple.
- Snapshot pull currently replaces the whole snapshot. Verify that local unsynced appointments and orders are not lost. Keep the existing merge/preserve behavior and test it.

### 8.5 Main regression risks
1. **Four booking paths drift.** Web appointment service, website public booking, online checkout fulfillment, and Desktop local booking must share the same pricing and snapshot rules. Add tests for all four.
2. **POS price trust.** Current POS checkout takes client price. Fix service lines with server pricing. Keep retail and ad-hoc lines compatible.
3. **Silent room fallback.** New resource requirements must fail cleanly when no matching station is free. Do not fall back to any room.
4. **Duplicate hardcoded lists.** Remove hardcoded service type and room type lists from UI and API. Use the shared package.
5. **Historical display changes.** Add snapshots before staff rename services. Use legacy fallback only for old rows.
6. **Package redemption changes.** Enforce eligibility for new redemptions only when a rule exists. Keep unrestricted packages working.
7. **Commission changes.** Keep old rule selection order and amounts. Add new rule scopes after old scopes.
8. **Inventory double deduction.** Step support must not deduct consumables more than once. Use the existing idempotent guard.
9. **Sync event gap.** A new Desktop event without a server handler stays failed. Update the phase 8 parity test and server route together.
10. **Static export break.** New `/spa` pages must use `DataProvider`, not direct API or Prisma calls. Keep the phase 8 static-export test.

---

## 9. Test Plan

Add these tests before enabling new features in production:

### Catalogue and API
- Shared catalogue has unique codes and labels.
- API rejects unknown department or service type.
- Old service values remain valid.
- Service, variant, and add-on validation.
- Multi-tenant and location checks for every new route.

### Booking and pricing
- Variant price overrides base price.
- Add-ons add price and duration.
- Default variant is used when none is selected.
- Booking snapshot stays unchanged after service rename, price change, and archive.
- Snapshot is written on web booking, online booking, online checkout fulfillment, Desktop local booking, and sync push.
- Reschedule checks conflicts and keeps the same snapshot.
- No therapist/room fallback for strict resource requirements.
- Processing step: therapist is free during processing, station remains occupied.

### POS and checkout
- Server rejects wrong client price for a service.
- Variant and add-on totals, tax, discounts, vouchers, loyalty, and split payments are correct.
- Retail lines keep current behavior.
- Room charge and GL posting remain unchanged.
- Order item snapshot survives catalogue edits.
- Desktop offline checkout payload is accepted by cloud sync.

### Packages, memberships, commissions
- Package with one eligible service accepts only that service.
- Package with department/type eligibility works.
- Unrestricted legacy package still works.
- Membership eligible type list covers new service types.
- Commission uses variant-specific rule when present, then service rule, then type/department rule.
- Old commission rule results stay identical.
- Commission snapshot survives rule and service edits.
- Commission accrues once with multi-step sessions.

### Inventory and reports
- Variant BOM consumes the right quantity.
- Add-on BOM consumes the right quantity.
- FEFO allocation stays unchanged.
- Report totals match legacy data after migration.
- Report groups by department and variant.
- Retail vs service split does not rely on category name.

### Offline and sync
- Pull includes all new snapshot keys.
- Old snapshot without new keys loads safely.
- New Desktop appointment payload syncs through `sync/push/spa`.
- New event types are handled and covered by phase 8 parity test.
- Conflict, retry, and dead-letter behavior still works.
- Static export build passes.

### Test files to add
- `apps/web/src/lib/spa/snapshot.test.ts`
- `apps/web/src/lib/spa/catalogue.test.ts`
- `apps/web/src/lib/spa/booking-pricing.test.ts`
- `apps/web/src/lib/spa/resource-scheduler.test.ts`
- `apps/web/src/lib/spa/processing-steps.test.ts`
- `apps/web/src/lib/spa/package-eligibility.test.ts`
- `apps/web/src/lib/spa/pos-pricing.test.ts`
- `packages/db/tests/spa-service-catalogue.test.ts`
- `apps/website/src/lib/spa-booking-resources.test.ts`
- Extend `apps/web/src/lib/spa/phase8-regression.test.ts`

---

## 10. Assumptions and Decisions Needed Before Coding

1. Departments and core service types are system-defined in the shared package. Free-text categories remain for local menu names.
2. Catalogue editing is online-only. Desktop reads the catalogue from snapshot.
3. Resource kinds are system-defined. Staff can create any number of resources per location.
4. Default service price and duration remain valid when no variant is added. This protects old services and old clients.
5. Add-ons belong to the service line. They are not separate POS products unless a later requirement needs separate accounting.
6. Package eligibility rules apply only when set. Existing unrestricted packages keep working.
7. Commission rules for add-ons are a policy choice. Recommended default: commission on base service plus add-ons, with a snapshot of both amounts so the rule can change later.
8. No medical diagnosis fields. Intake and consent are for safety and service history only.
9. Do not backfill old names from current catalogue. Use live fallback for old rows only.
10. Phase 1 starts with web and database changes. Desktop update follows after the API and snapshot contract are stable.

---

## 11. Audit Result

The existing Spa core is reusable. The safe path is additive:
- Add shared catalogue constants.
- Add variants and add-ons.
- Add generic resources and mappings.
- Add processing steps and safety forms.
- Add snapshots everywhere.
- Update all four booking paths and POS together.
- Protect old records with nullable fields and legacy fallbacks.

No code or migration was changed during this audit.
