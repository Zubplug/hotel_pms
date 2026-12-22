# LodgeCore Spa Virtual Consultations — File-by-File Task Breakdown (Phase 1 + Phase 2)

> **Status**: Task breakdown for review. No code or migrations until explicitly authorized.
> **Sequence**: Follow the development order in section 10 of the implementation spec.
> **Rule**: Each task lists files to change, dependencies, expected changes, and tests. Do not touch unrelated LodgeCore functionality.

---

## 0. Prerequisites

- Read `docs/SPA_CONSULTATION_IMPLEMENTATION_SPEC.md` and `docs/SPA_CONSULTATION_PLAN.md`.
- Confirm Prisma schema compiles after additive changes.
- Confirm no existing tests break (baseline).

---

## Task 1 — Prisma schema and migration review

**Dependencies**: None.

**Files to change**
- `packages/db/prisma/schema.prisma`

**Expected changes**
- Additive fields on `SpaService`, `SpaTherapist`, `SpaAppointment`, `SpaAppointmentItem`.
- New models: `SpaConsultationRoom`, `SpaConsultationMessage`, `SpaConsultationEvent`, `SpaConsultationRating`, `SpaConsultationFollowUp`, `SpaConsultationPurgeAudit`.
- Back-relations on `SpaAppointment`, `SpaAppointmentItem`, `SpaTherapist`, `Guest`, `SpaLocation`, `Organization`, `Property`.
- `SpaLocation.consultationTranscriptRetentionMonths Int @default(12)`.
- Indexes on `(organizationId, propertyId)` for all new tables.

**Tests**
- `prisma validate` passes.
- `prisma generate` succeeds.
- Existing Prisma-related tests still pass.

**No migration run** until authorized.

---

## Task 2 — Scheduler integration (consultation flag)

**Dependencies**: Task 1.

**Files to change**
- `apps/website/src/lib/spa-booking.ts` — `computePublicSpaSlots`, `allocateOnlineAppointmentResourcesInTx`.
- `apps/web/src/lib/spa/scheduler-engine.ts` — `recommendIntelligentSlots`.

**Expected changes**
- Add `isConsultation?: boolean` param to both.
- When true, skip room allocation (`needsRoom = false`, `chosenRoomId = null`).
- Therapist allocation and busy-window conflict detection unchanged.

**Tests**
- Unit: slot suggest for a consultation returns slots without requiring a room.
- Unit: therapist conflict detection still blocks overlapping bookings.

---

## Task 3 — Backend booking integration (free + paid)

**Dependencies**: Task 1, Task 2.

**Files to change**
- `apps/website/src/app/api/public/spa/[slug]/book/route.ts`
- `apps/website/src/lib/spa-online-checkout.ts` — `initializeSpaOnlineCheckout`, `fulfillSpaOnlineTx`

**Expected changes**
- `/book`: accept `consultationChannel`. If service is consultation, create `SpaConsultationRoom` (status SCHEDULED) in the same transaction. Free (price 0) uses this route.
- `fulfillSpaOnlineTx`: on TREATMENT line, if service is consultation, create room after payment success. Idempotent via status check.
- Add duplicate-booking guard: lock on consultant + slot inside transaction.
- Revalidate consultant availability inside transaction.

**Tests**
- Integration: free consultation booking creates appointment + room.
- Integration: paid consultation creates room only after verify.
- Integration: duplicate webhook does not create duplicate room.
- Integration: concurrent bookings for same slot → one succeeds, one fails.

---

## Task 4 — Consultant management (web app)

**Dependencies**: Task 1.

**Files to change**
- `apps/web/src/app/spa/therapists/page.tsx` (extend) or new `apps/web/src/app/spa/consultants/page.tsx`
- `apps/web/src/app/api/v1/spa/therapists/route.ts` (extend) or new `apps/web/src/app/api/v1/spa/consultants/route.ts`

**Expected changes**
- Consultant opt-in toggle, channels, languages, bio, photo, consultation service assignment.
- Validation: only spa manager can manage.

**Tests**
- Unit: consultant CRUD with tenant validation.
- Integration: non-manager cannot modify consultant profile.

---

## Task 5 — Public consultation booking UI

**Dependencies**: Task 2, Task 3, Task 4.

**Files to change**
- `apps/website/src/app/spa-book/[slug]/page.tsx`
- `apps/website/src/app/spa-book/[slug]/SpaBookingClient.tsx`

**Expected changes**
- Load consultants and consultation services.
- Consultations section: consultant cards, filters, channel picker (CHAT enabled; VOICE/VIDEO "Coming soon"), slot picker, pay flow.
- Reuse existing cart/checkout flow.

**Tests**
- Manual: discover consultants, book free and paid consultations.
- E2E (if available): full booking flow.

---

## Task 6 — Join-token endpoints

**Dependencies**: Task 1, Task 3.

**Files to change**
- New `apps/website/src/app/api/public/spa/[slug]/consultations/[id]/join-token/route.ts`
- New `apps/web/src/app/api/v1/spa/consultations/[id]/join-token/route.ts`

**Expected changes**
- Customer: validate session, room ownership, appointment not expired/cancelled. Issue short-lived signed token.
- Consultant: validate spa auth, consultant assignment or manager. Issue token.
- Never issue before booking confirmation.

**Tests**
- Integration: expired/cancelled consultation → no token.
- Integration: cross-customer access → 403.
- Integration: cross-consultant access → 403.

---

## Task 7 — Chat messaging endpoints

**Dependencies**: Task 1, Task 6.

**Files to change**
- New `apps/website/src/app/api/public/spa/[slug]/consultations/[id]/messages/route.ts`
- New `apps/web/src/app/api/v1/spa/consultations/[id]/messages/route.ts`

**Expected changes**
- Customer/consultant send and poll messages.
- Rate limiting, max length 2000, cursor-based pagination.
- Escape user content (no raw HTML).
- Validate room ownership on every request.

**Tests**
- Integration: message CRUD, pagination, tenant isolation.
- Integration: unauthorized read → 403.

---

## Task 8 — Session lifecycle endpoints

**Dependencies**: Task 1, Task 3.

**Files to change**
- New `apps/web/src/app/api/v1/spa/consultations/[id]/start/route.ts`
- New `apps/web/src/app/api/v1/spa/consultations/[id]/end/route.ts`
- New `apps/web/src/app/api/v1/spa/consultations/[id]/no-show/route.ts`
- New `apps/web/src/app/api/v1/spa/consultations/[id]/events/route.ts`

**Expected changes**
- Start: only assigned consultant (or manager override). Set ACTIVE, startedAt, SESSION_STARTED event.
- End: idempotent transaction. Set ENDED, endedAt, durationSeconds, SESSION_ENDED event. Accrue commission (ACCRUED) + loyalty earn via outbox/operation IDs. Save notes + follow-ups.
- No-show: set NO_SHOW, NO_SHOW_MARKED event.
- Repeated calls must not duplicate commission/loyalty.

**Tests**
- Integration: duplicate end → no double accrual.
- Integration: non-assigned consultant → 403.
- Integration: customer leave does not end session.

---

## Task 9 — Consultant workspace UI

**Dependencies**: Task 4, Task 7, Task 8.

**Files to change**
- New `apps/web/src/app/spa/consultations/page.tsx`
- New `apps/web/src/app/spa/consultations/[id]/room/page.tsx`
- `apps/web/src/app/spa/layout.tsx` (add nav item)

**Expected changes**
- Workspace with tabs: Overview, Upcoming, Waiting, Active, Completed, History, Earnings, Feedback.
- Consultation room: chat, customer info, notes, recommendations, timer, end button.
- Previous consultation notes for same customer (subject to authorization).

**Tests**
- Manual: full consultant flow.
- Integration: tenant isolation on data load.

---

## Task 10 — Customer waiting room and chat UI

**Dependencies**: Task 5, Task 6, Task 7.

**Files to change**
- New `apps/website/src/app/spa-book/[slug]/consultations/[id]/waiting/page.tsx`
- New `apps/website/src/app/spa-book/[slug]/consultations/[id]/room/page.tsx`

**Expected changes**
- Waiting room: countdown, chat box, status.
- Chat room: full-screen chat, timer, "running over" warning, leave button.

**Tests**
- Manual: customer join, chat, leave.

---

## Task 11 — Rating endpoint and UI

**Dependencies**: Task 8.

**Files to change**
- New `apps/website/src/app/api/public/spa/[slug]/consultations/[id]/rating/route.ts`
- UI: rating prompt after session completion.

**Expected changes**
- Submit rating (1-5) + optional review. Only after ENDED.
- Update consultant rating aggregate.

**Tests**
- Integration: rating only after completion.
- Integration: duplicate rating → error.

---

## Task 12 — Notifications

**Dependencies**: Task 3, Task 8.

**Files to change**
- Email templates (reuse existing dispatch pattern from `auth/route.ts`).
- Booking confirmation, 24h reminder, 1h reminder, post-session summary.

**Tests**
- Integration: notifications created with correct status.

---

## Task 13 — Retention and background jobs

**Dependencies**: Task 1, Task 7.

**Files to change**
- New scheduled job for transcript purge + no-show handling.

**Expected changes**
- Purge messages older than retention period; write `SpaConsultationPurgeAudit`.
- No-show job: mark consultations as NO_SHOW if customer not joined within 10 min of start.

**Tests**
- Integration: purge follows retention; audit record created.
- Integration: no-show job works without browser session.

---

## Task 14 — Automated integration and security tests

**Dependencies**: Tasks 1-13.

**Files to change**
- New test files under `apps/web` and `apps/website` test dirs.

**Expected changes**
- All 32 acceptance criteria from the spec.
- Security: cross-tenant, cross-customer, cross-consultant, expired/cancelled join tokens.

**Tests**
- Run full suite; all pass.

---

## 10. Development order

1. Prisma schema and migration review (Task 1).
2. Backend booking and scheduler integration (Tasks 2, 3).
3. Payment and loyalty integration (Task 3).
4. Consultant management (Task 4).
5. Public consultation booking (Task 5).
6. Chat infrastructure and APIs (Tasks 6, 7).
7. Consultant workspace (Task 9).
8. Customer waiting room and chat (Task 10).
9. Notifications, retention, background jobs (Tasks 12, 13).
10. Automated integration and security tests (Task 14).

---

## 11. Boundary

This task breakdown is not authorization to modify the repository or database. No code or migrations should run until you explicitly approve implementation.