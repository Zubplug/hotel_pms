# LodgeCore Spa & Wellness — End-to-End A-to-Z Operational Flow

> Concrete walkthrough of every operational, billing, desktop offline, accounting, and inventory flow for **Serenity Wellness Spa** (*Standalone Spa*) and **Grand Palm Hotel & Spa** (*Hotel PMS + Spa Add-on*).

---

### A → B: Sign-Up, Billing & Spa Setup (`apps/website` → `apps/web`)

1. **Sign-Up & Subscription (`apps/website`)**
   - **Standalone (*Serenity Wellness Spa*)**: Owner registers at `/portal/register` (`productTrack: 'SPA'`). Backend creates `Organization`, `User`, `OrganizationMembership` (`OWNER`), and a `Property` (`propertyType: 'STANDALONE_SPA'`) with a Spa onboarding checklist (no hotel rooms or Night Audit). Owner subscribes to **Spa Professional** (`PLAN_SPA_PROFESSIONAL_2026`, ₦35,000/mo) on `/portal/subscription`. Webhook activates `MODULE_SPA_CORE`, `MODULE_SPA_PACKAGES`, `MODULE_SPA_COMMISSIONS`, `MODULE_SPA_CONSUMABLES`, and `MODULE_SPA_ONLINE_BOOKING`.
   - **Hotel (*Grand Palm Hotel*)**: Existing hotel on `PROFESSIONAL_LAUNCH_2026` adds **`ADDON_HOTEL_SPA_PRO`** (₦20,000/mo) on `/portal/subscription`. Unlocks the exact same Spa modules on its `HOTEL` `Property`.
2. **Invite Manager & Configure Spa (`/spa` in `apps/web`)**
   - Owner invites a Spa Manager via `/portal/team`. Manager logs in and lands on `/spa` (Standalone) or `/hub` → `/spa` (Hotel).
   - **Location, Outlet & Warehouse**: Creating `SpaLocation` (*"Serenity Ikeja"*) provisions **1 `PosOutlet`** (`type: 'SPA'`) and **1 `Warehouse`** (`"Serenity Ikeja Store"`), plus Spa GL accounts (`4150` Spa Service Rev, `4160` Spa Retail Rev, `2350` Spa Prepaid Liability, `5050/5060` COGS, `6150/2150` Commissions).
   - **Services & Consumables (`/spa/services`)**: Manager creates *"60-min Deep Tissue Massage"* (`₦35,000`, `60m` duration + `15m` turnaround), linked 1:1 to a `PosProduct` (`NON_STOCK`), with:
     - **Consumable BOM**: `30 ml` Massage Oil + `1` Disposable Sheet + `1` Towel allocation.
     - **Recommended Upsell**: *"Muscle Recovery Balm (₦12,000)"*.
   - **Rooms & Staff (`/spa/rooms`, `/spa/therapists`)**: Adds *Room 1 (Single)*, *Room 2 (Couples Suite)*, and Therapist *Amaka* (`Staff` + `SpaTherapist`, qualified for Deep Tissue, `15%` net-revenue commission rule).
   - **Retail & Consumable Receiving (`/spa/inventory`)**: Stock Keeper receives `20` bottles of *Muscle Recovery Balm* (`SELLABLE`, cost `₦6,000`, retail `₦12,000`, Batch `MRB-2601`, Expiry `2027-06-30`) and `5 L` bulk Massage Oil (`CONSUMABLE`, Batch `OIL-09`, Expiry `2027-03-01`) via GRN.

---

### C: Desktop Provisioning for Offline Reception & Cashier (`LodgeCore.Desktop`)

3. **Enroll the Windows PC (`/desktop/provision`)**
   - Owner copies the **Property Enrollment Key** (`PropertyLicenseEnrollment`) from the portal.
   - Reception PC launches `LodgeCore.Desktop` → `/desktop/provision` → enters key → `POST /api/v1/pos/activation/options` validates `MODULE_SPA_CORE` and returns the `"Serenity Ikeja"` `SPA` outlet.
   - **Small Spa (1 PC for Reception + Cashier)**: Admin selects mode **`SPA_RECEPTION`** (`SPA-DESK-01`).
   - **Larger Spa (2+ PCs)**: Reception PC activates as **`SPA_RECEPTION`**; Cashier counter PC activates as **`SPA_POS`**—both linked to the **same** Spa `PosOutlet` & `Warehouse` (enforced against `maxTerminals`).
   - `TerminalBootstrapService.cs` stores `deviceCredential` in Windows DPAPI, caches `EntitlementsJson` + `LocalProperty` + `LocalPosOutlet` in SQLite (`LocalDbContext.cs`), and `SyncEngine` pulls services, therapists, rooms, customers, retail products, packages, and staff locally.

---

### D → E: Booking, Check-In & Treatment Execution (100% Offline-Capable)

4. **Booking (`SpaAppointment` — Zero Revenue Recognized Yet)**
   - **Offline Walk-in (*Standalone*)**: At `2:00 PM` (internet is down), **Mrs. Ada** walks in for a 60-min Deep Tissue Massage. Receptionist opens `/spa/calendar` on Desktop → **Intelligent Scheduler** queries local SQLite (`LocalSpaTherapist`, shifts/leave, `LocalSpaRoom`, existing bookings + `15m` buffer) and proposes **`2:15 PM – 3:15 PM` | Amaka | Room 1**. Reception registers Mrs. Ada (`Guest` record—no hotel reservation) and confirms `SPA-2026-0142`.
   - **Hotel Guest Variant (*Grand Palm*)**: **Mr. Tunde (Room 204, `CHECKED_IN`)** books the same massage; Reception searches `"204"` and links his `guestId`, `reservationId`, and `folioId`.
   - **Online Customer Variant (`apps/website`)**: External guest books on `/spa-book/serenity-ikeja` and pays a deposit (posted to `2350` Prepaid Liability, *not* revenue).
5. **Check-In & Therapist Execution (`/spa/my-schedule`)**
   - At `2:10 PM`, Reception clicks **Check In** (`Room 1` → `OCCUPIED`).
   - Therapist **Amaka** opens `/spa/my-schedule` on her tablet:
     - Taps **Start** (`14:15`, `SpaTreatmentSession = IN_PROGRESS`).
     - Pauses at `14:35`, resumes at `14:40` (`totalPausedSeconds = 300`, keeping treatment timing and delay alerts accurate).
     - Taps **Complete** (`15:20`) and selects **Recommend Product**: *"Muscle Recovery Balm"*.
   - **Automatic Triggers on Completion**:
     1. `Room 1` switches to `CLEANING` (`15m` turnaround before `AVAILABLE`).
     2. **Consumables Deduct (FEFO)**: `30 ml` Massage Oil (Batch `OIL-09`) + `1` Disposable Sheet deduct from `"Serenity Ikeja Store"` (`StockTransaction.source = 'SPA_CONSUMPTION'`), posting `Dr 5060 Consumables COGS / Cr 1300 Inventory`.
     3. **Commission Accrues**: `15% × ₦35,000` (net eligible service revenue, excluding tax/discounts) = `₦5,250` creates `SpaCommission` (`PENDING`) for Amaka (`Dr 6150 Commission Expense / Cr 2150 Accrued Commissions`).
     4. Appointment moves to **Awaiting Checkout** (and queues in `LocalOutboxEvent` if offline).

---

### F: Unified Service + Retail POS & Hotel Folio Checkout (Offline Desktop)

6. **Combined Checkout (`/spa/pos`)**
   - When one person handles Reception + Checkout on `SPA-DESK-01`, the operator clicks **Checkout** right on Mrs. Ada's appointment card → `/spa/pos?appointmentId=...` opens in the **same Desktop shell** (or on a dedicated `SPA_POS` terminal).
   - Cart pre-loads:
     - `Deep Tissue Massage (60m)` (**Service**): `₦35,000`
     - Upsell Banner: *"Recommended by Amaka: Muscle Recovery Balm"* → operator clicks **+ Add** (or scans barcode) (**Retail**): `₦12,000`
     - **Subtotal**: `₦47,000` (+ tax via `calculatePosTotals`).
   - **Payment**:
     - *Standalone (Split)*: Mrs. Ada pays `₦20,000` Cash + `₦27,000` Bank Transfer (+ tax). Saved in SQLite (`LocalPosOrder` / `LocalPosPayment` / `LocalPosSession`), receipt prints, cash drawer opens.
     - *Hotel Guest (Room Charge)*: Mr. Tunde picks **Charge to Room** (`ROOM_CHARGE`). `PaymentService.settleOrder()` validates `CHECKED_IN` status, creates `FolioItem` (`source: 'SPA'`) on Room 204's `Folio`, and settles the order.
   - **Accounting & Inventory (immediate online, or on `SyncEngine` reconnect)**:
     - Retail deducts `1` *Muscle Recovery Balm* (Batch `MRB-2601`, `Dr 5050 Retail COGS / Cr 1300 Inventory`).
     - `PosPaymentAccountingService` posts: `Dr 1000 Cash + 1130 Transfer` (or `Dr 1100 Guest Ledger`) / `Cr 4150 Spa Service Rev (₦35,000)` + `Cr 4160 Spa Retail Rev (₦12,000)` + `Cr 2200 Tax Payable`.

---

### G → H: Packages, Memberships & Stock Keeper Operations

7. **Prepaid Package Purchase & Redemption**
   - Customer buys a **"5-Session Swedish Massage Package"** for `₦125,000` (`₦25,000`/session allocated value):
     - **On Sale**: `Dr Tender / Cr 2350 Spa Prepaid Liability (₦125,000)`.
     - **On Session #1 Completion/Checkout**: Operator redeems 1 credit (`remainingSessions: 4`, cash due = `₦0` unless retail items are added). GL recognizes `Dr 2350 Liability (₦25,000) / Cr 4150 Spa Service Rev (₦25,000)`.
   - Customer views remaining credits & expiry anytime on `apps/website` `/spa-book/serenity-ikeja/account`.
8. **Stock Keeper (`/spa/inventory`)**
   - Standalone `SPA_STOCK_KEEPER` works in `/spa/inventory` (no Hotel Kitchen/PMS UI): monitors low-stock & near-expiry alerts, creates POs/GRNs with batch/expiry, performs monthly stocktakes, and writes off damaged items (`AdjustmentReason.DAMAGE`).
   - *(In Hotel + Spa, central Hotel Stock Keeper buys into Main Store in `/inventory` and transfers stock to the Spa `Warehouse`.)*

---

### I → Z: Shift Close, Night Audit, Refunds, Commissions & Command Center

9. **End of Day, Night Audit & Refunds**
   - **Cashier Shift Close**: Operator closes `PosSession` on `/spa/pos/shifts` (offline-capable cash count & variance check).
   - **Hotel Night Audit**: For *Grand Palm Hotel*, `executeNightAudit()` checks open Spa `PosSession`s and `postNightAuditJournal()` routes any manual `FolioItem[SPA]` to `4150` while skipping `PosPayment`-settled items (no double-counting). *Serenity Standalone Spa* never runs Night Audit.
   - **Refunds**: Returning the `₦12,000` balm restores `1` unit to Batch `MRB-2601`, reverses `4160` revenue & `5050` COGS, and reverses any retail upsell commission.
10. **Commissions → HR Payroll & Command Center (`/spa`, `/spa/commissions`, `/hr`)**
    - Spa Manager monitors **Command Center** (`/spa`): live treatments, delayed timers, room utilization, Service vs. Retail revenue, and actual treatment margin (`₦35,000` minus consumable cost).
    - Month-end: Manager approves Amaka's `SpaCommission` records on `/spa/commissions`. HR Payroll claims `APPROVED` Spa commissions onto Amaka's `Payslip` (mirroring `ReferralCommission` in `apps/web/src/app/api/hr/payroll/route.ts`) and marks them `PAID` on salary payout.
