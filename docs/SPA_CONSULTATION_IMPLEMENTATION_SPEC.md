# LodgeCore Spa Virtual Consultations — Implementation Specification (Phase 1 + Phase 2)

> **Scope**: Phase 1 (Foundation) and Phase 2 (Chat Consultations) only.
> **Status**: Specification. No code or migrations until explicitly authorized.
> **Principle**: Build on existing LodgeCore Spa models. Do not introduce new infrastructure or restructure existing models beyond the additive changes listed here.

---

## 1. Scope

### In scope (Phase 1 + Phase 2)

- Additive Prisma schema changes for consultation support.
- Consultant profiles (reuse `SpaTherapist`).
- Consultation service configuration.
- Availability and scheduling (reuse existing scheduler, skip room allocation).
- Public consultation booking (free + paid + loyalty).
- Checkout integration for paid consultations.
- Loyalty earn/redeem on paid consultations.
- Commission accrual using existing lifecycle.
- Secure consultation rooms (chat only).
- HTTP polling chat messaging.
- Waiting room.
- Session timer.
- Consultant notes and recommendations.
- Customer ratings.
- Email notifications (booking, reminders, summary).
- Tenant isolation on every operation.

### Out of scope (later phases)

- Voice and video (Phase 3, 4).
- Group consultations.
- Consultation packages and subscriptions (Phase 5).
- PDF reports, analytics (Phase 5).
- Automatic recording or transcription.

---

## 2. Prisma schema changes

### 2.1 Additive fields on existing models

**`SpaService`**
- `isConsultation Boolean @default(false)`
- `consultationChannels String[] @default([])` — values: `CHAT`, `VOICE`, `VIDEO`
- `consultationDurationOptions Int[] @default([])` — e.g. `[15, 30, 45, 60]`

**`SpaTherapist`**
- `isConsultant Boolean @default(false)`
- `consultationChannels String[] @default([])`
- `languages String[] @default([])`
- `consultantBio String?`
- `consultantPhotoUrl String?`
- `consultantRatingAvg Decimal? @db.Decimal(3, 2)`
- `consultantRatingCount Int @default(0)`

**`SpaAppointment`**
- `consultationChannel String?` — `CHAT` | `VOICE` | `VIDEO`
- `consultationRoomId String? @db.Uuid` — FK to `SpaConsultationRoom`
- `consultationStartedAt DateTime? @db.Timestamptz`
- `consultationEndedAt DateTime? @db.Timestamptz`

**`SpaAppointmentItem`**
- `consultationNotes String?`

### 2.2 New models

**`SpaConsultationRoom`**
```
model SpaConsultationRoom {
  id                  String       @id @default(uuid()) @db.Uuid
  organizationId      String       @db.Uuid
  organization        Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  propertyId          String       @db.Uuid
  property            Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)
  spaLocationId       String       @db.Uuid
  spaLocation         SpaLocation  @relation(fields: [spaLocationId], references: [id], onDelete: Cascade)
  appointmentId       String       @db.Uuid
  appointment         SpaAppointment @relation(fields: [appointmentId], references: [id], onDelete: Cascade)
  appointmentItemId   String?      @db.Uuid
  appointmentItem     SpaAppointmentItem? @relation(fields: [appointmentItemId], references: [id], onDelete: SetNull)
  consultantId        String       @db.Uuid
  consultant          SpaTherapist @relation(fields: [consultantId], references: [id], onDelete: Restrict)
  customerId          String?      @db.Uuid
  customer            Guest?       @relation(fields: [customerId], references: [id], onDelete: SetNull)
  channel             String       // CHAT | VOICE | VIDEO
  livekitRoomName     String?
  status              String       @default("SCHEDULED") // SCHEDULED | WAITING | ACTIVE | ENDED | NO_SHOW | CANCELLED
  scheduledStart      DateTime     @db.Timestamptz
  scheduledEnd        DateTime     @db.Timestamptz
  startedAt           DateTime?    @db.Timestamptz
  endedAt             DateTime?    @db.Timestamptz
  customerJoinedAt    DateTime?    @db.Timestamptz
  consultantJoinedAt  DateTime?    @db.Timestamptz
  durationSeconds     Int?
  messages            SpaConsultationMessage[]
  events              SpaConsultationEvent[]
  rating              SpaConsultationRating?
  followUps           SpaConsultationFollowUp[]
  createdAt           DateTime     @default(now()) @db.Timestamptz
  updatedAt           DateTime     @updatedAt @db.Timestamptz

  @@index([organizationId, propertyId, spaLocationId])
  @@index([appointmentId])
  @@index([consultantId, scheduledStart])
  @@index([status, scheduledStart])
}
```

**`SpaConsultationMessage`**
```
model SpaConsultationMessage {
  id          String       @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  roomId      String       @db.Uuid
  room        SpaConsultationRoom @relation(fields: [roomId], references: [id], onDelete: Cascade)
  senderType  String       // CUSTOMER | CONSULTANT | SYSTEM
  senderId    String?      @db.Uuid
  body        String
  attachmentUrl String?
  createdAt   DateTime     @default(now()) @db.Timestamptz

  @@index([roomId, createdAt])
}
```

**`SpaConsultationEvent`**
```
model SpaConsultationEvent {
  id          String       @id @default(uuid()) @db.Uuid
  organizationId String    @db.Uuid
  roomId      String       @db.Uuid
  room        SpaConsultationRoom @relation(fields: [roomId], references: [id], onDelete: Cascade)
  eventType   String       // CUSTOMER_JOINED | CONSULTANT_JOINED | SESSION_STARTED | CONSULTANT_DISCONNECTED | CUSTOMER_DISCONNECTED | SESSION_RESUMED | SESSION_ENDED | NO_SHOW_MARKED
  actorType   String?      // CUSTOMER | CONSULTANT | SYSTEM
  actorId     String?      @db.Uuid
  metadata    Json?
  createdAt   DateTime     @default(now()) @db.Timestamptz

  @@index([roomId, createdAt])
}
```

**`SpaConsultationRating`**
```
model SpaConsultationRating {
  id            String       @id @default(uuid()) @db.Uuid
  organizationId String      @db.Uuid
  propertyId    String       @db.Uuid
  appointmentId  String      @unique @db.Uuid
  appointment    SpaAppointment @relation(fields: [appointmentId], references: [id], onDelete: Cascade)
  roomId         String      @unique @db.Uuid
  room           SpaConsultationRoom @relation(fields: [roomId], references: [id], onDelete: Cascade)
  rating         Int         // 1-5
  review         String?
  createdAt      DateTime    @default(now()) @db.Timestamptz

  @@index([organizationId, propertyId])
}
```

**`SpaConsultationFollowUp`**
```
model SpaConsultationFollowUp {
  id            String       @id @default(uuid()) @db.Uuid
  organizationId String      @db.Uuid
  propertyId    String       @db.Uuid
  appointmentId  String      @db.Uuid
  appointment    SpaAppointment @relation(fields: [appointmentId], references: [id], onDelete: Cascade)
  roomId         String?     @db.Uuid
  room           SpaConsultationRoom? @relation(fields: [roomId], references: [id], onDelete: SetNull)
  type           String      // TREATMENT | PRODUCT | NOTE
  referenceId    String?     @db.Uuid
  note           String
  createdAt      DateTime    @default(now()) @db.Timestamptz

  @@index([organizationId, propertyId, appointmentId])
}
```

**`SpaConsultationPurgeAudit`**
```
model SpaConsultationPurgeAudit {
  id             String       @id @default(uuid()) @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  propertyId     String       @db.Uuid
  property       Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)
  roomId         String       @db.Uuid
  purgedAt       DateTime     @default(now()) @db.Timestamptz
  messageCount   Int
  retentionMonths Int

  @@index([organizationId, propertyId, purgedAt])
}
```

### 2.3 Retention

- Default transcript retention: 12 months.
- Configurable per spa (store on `SpaLocation` as `consultationTranscriptRetentionMonths Int @default(12)`).
- A scheduled job deletes messages older than the retention period.
- Keep a separate retention audit record (`SpaConsultationPurgeAudit`). Do not create a purge event inside a room that may be deleted.

### 2.4 Back-relations required on existing models

Add these back-relations so Prisma compiles:

- `SpaAppointment`: `consultationRoom SpaConsultationRoom?` (via `consultationRoomId`), `consultationRating SpaConsultationRating?`, `consultationFollowUps SpaConsultationFollowUp[]`.
- `SpaAppointmentItem`: `consultationRooms SpaConsultationRoom[]`.
- `SpaTherapist`: `consultationRooms SpaConsultationRoom[]`.
- `Guest`: `consultationRooms SpaConsultationRoom[]`.
- `SpaLocation`: `consultationRooms SpaConsultationRoom[]`.
- `Organization`: `consultationRooms SpaConsultationRoom[]`, `consultationMessages SpaConsultationMessage[]`, `consultationEvents SpaConsultationEvent[]`, `consultationRatings SpaConsultationRating[]`, `consultationFollowUps SpaConsultationFollowUp[]`, `consultationPurgeAudits SpaConsultationPurgeAudit[]`.
- `Property`: same set of relations.

### 2.5 Database-level tenant consistency

Where practical, enforce tenant consistency at the database level:
- Composite foreign keys or check constraints linking `organizationId`/`propertyId`/`spaLocationId` to parent records.
- At minimum, add `@@index` on `(organizationId, propertyId)` for every new table and validate parent ownership in application code.
- Do not rely exclusively on application-level checks.

---

## 3. API contracts

All endpoints validate tenant ownership (see section 5).

### 3.1 Public (apps/website)

**GET `/api/public/spa/[slug]`** (slot suggest)
- Query: `location`, `serviceId`, `date`, `deliveryMode`, `therapistId`, `isConsultation` (boolean).
- Response: `{ suggestions: PublicSlotSuggestion[] }`.
- When `isConsultation=true`: skip room allocation; require consultant (therapist) availability only.

**POST `/api/public/spa/[slug]/book`**
- Body: existing `BookSchema` + `consultationChannel` (optional, CHAT/VOICE/VIDEO).
- If the service is a consultation, create `SpaConsultationRoom` (status SCHEDULED) and link to appointment.
- Free consultation (price 0): appointment status CONFIRMED, no POS order.
- Response: `{ appointment, consultationRoom, confirmationIcs }`.

**POST `/api/public/spa/[slug]/checkout`**
- Body: existing `CheckoutSchema` with `appointment.consultationChannel` (optional).
- Paid consultation: reuse `APPOINTMENT_PREPAY`. On fulfill, create appointment + room (status SCHEDULED).
- Response: `{ authorizationUrl | instantPaidByPoints, receipt? }`.

**POST `/api/public/spa/[slug]/consultations/[id]/join-token`**
- Auth: customer session cookie (OTP-verified) OR signed link token in query.
- Response: `{ token: string, expiresAt: string }` (no roomName; Phase 2 is chat-only, no LiveKit).
- Issues a short-lived signed chat token scoped to this consultation. Never issue before booking confirmation.

**POST `/api/public/spa/[slug]/consultations/[id]/messages`**
- Auth: customer session cookie.
- Body: `{ body: string (max 2000), attachmentId?: string }`. Do not accept arbitrary `attachmentUrl`. Attachments require an authorized upload endpoint that validates file type and ownership; store the resulting `attachmentId`.
- Response: `{ message: SpaConsultationMessage }`.

**GET `/api/public/spa/[slug]/consultations/[id]/messages`**
- Auth: customer session cookie.
- Query: `since` (ISO timestamp, optional).
- Response: `{ messages: SpaConsultationMessage[] }`.

**POST `/api/public/spa/[slug]/consultations/[id]/rating`**
- Auth: customer session cookie.
- Body: `{ rating: 1-5, review?: string }`.
- Response: `{ rating: SpaConsultationRating }`.

### 3.2 Staff (apps/web, `/api/v1/spa`)

**GET `/api/v1/spa/consultations`**
- Auth: spa staff.
- Query: `locationId`, `status`, `from`, `to`, `consultantId`.
- Response: `{ rooms: SpaConsultationRoom[] }`.

**GET `/api/v1/spa/consultations/[id]`**
- Auth: spa staff with access to the location.
- Response: `{ room, appointment, messages, events, rating, followUps }`.

**POST `/api/v1/spa/consultations/[id]/join-token`**
- Auth: consultant (therapist) or spa manager.
- Response: `{ token, expiresAt }` (Phase 2 chat-only).

**POST `/api/v1/spa/consultations/[id]/messages`**
- Auth: consultant or spa manager.
- Body: `{ body, attachmentId? }` (same attachment rules as customer).

**POST `/api/v1/spa/consultations/[id]/start`**
- Auth: consultant.
- Sets room status to ACTIVE, records `startedAt`, creates SESSION_STARTED event.

**POST `/api/v1/spa/consultations/[id]/end`**
- Auth: consultant.
- Sets room status to ENDED, records `endedAt` and `durationSeconds`, creates SESSION_ENDED event.
- Triggers commission accrual (ACCRUED) and loyalty earn (if paid).
- Accepts optional `notes` and `followUps`.

**POST `/api/v1/spa/consultations/[id]/no-show`**
- Auth: consultant or spa manager.
- Sets room status to NO_SHOW, creates NO_SHOW_MARKED event.

**POST `/api/v1/spa/consultations/[id]/events`**
- Auth: system/internal.
- Body: `{ eventType, actorType?, actorId?, metadata? }`.

**GET/POST `/api/v1/spa/consultants`**
- Auth: spa manager.
- Manage consultant opt-in, channels, bio, photo, languages, consultation services.

---

## 4. Transaction boundaries

### 4.1 Free consultation booking (`/book`, price 0)

Single Prisma transaction:
1. Resolve public spa target.
2. Load service (must be consultation, active).
3. Load consultant (must be consultant, active).
4. Compute slot (reuse `allocateOnlineAppointmentResourcesInTx` with `isConsultation=true` → no room).
5. Reuse or create Guest record.
6. Create `SpaAppointment` (status CONFIRMED, source ONLINE).
7. Create `SpaAppointmentItem` (status CONFIRMED, consultationNotes null).
8. Create `SpaAppointmentItemTherapist` (if therapist assigned).
9. Create `SpaResourceBooking` for therapist (no room).
10. Create `SpaTreatmentSession` (status READY).
11. Create `SpaConsultationRoom` (status SCHEDULED, channel from request).
12. Update `SpaAppointment.consultationRoomId`.

Commit. On failure, return 409 with error message.

### 4.2 Paid consultation booking (checkout → verify)

On checkout init: no DB writes beyond `BookingPaymentTransaction` (PENDING).

On verify (`fulfillSpaOnlineTx`):
1. Load metadata (appointment details, consultationChannel).
2. Allocate resources (no room).
3. Create appointment + item + therapist + resource booking + treatment session.
4. Create `SpaConsultationRoom` (status SCHEDULED).
5. Link appointment to room.
6. POS order + payment + GL posting (existing flow).
7. Loyalty earn (existing flow).

Commit as one transaction.

### 4.3 Session start

1. Load room (validate ownership).
2. Set status ACTIVE, `startedAt = now`.
3. Create SESSION_STARTED event.
4. Update `SpaAppointment.consultationStartedAt`.

### 4.4 Session end

1. Load room (validate ownership).
2. Set status ENDED, `endedAt = now`, `durationSeconds`.
3. Create SESSION_ENDED event.
4. Update `SpaAppointment.consultationEndedAt`.
5. Accrue commission (ACCRUED) via existing `accrueSpaSessionCommissionInTx` (non-blocking on failure; log).
6. Award loyalty points (if paid) via existing flow.
7. Save consultant notes to `SpaAppointmentItem.consultationNotes`.
8. Create follow-ups if provided.
9. Update consultant rating aggregate if rating exists.

### 4.5 Message send

1. Validate room ownership and that sender is a participant.
2. Insert `SpaConsultationMessage`.
3. If sender is system, also create event.

---

## 5. Authorization rules (tenant isolation)

Every operation validates, in order:

1. **Organization ownership**: the requesting user's organization matches the record's `organizationId`.
2. **Property ownership**: the property belongs to the organization.
3. **Spa location access**: the spa location belongs to the property and the user has spa access (`hasSpaAccess`).
4. **Customer or consultant authorization**:
   - Customer: must be the appointment's customer (matched by email/session) or a guest linked to the appointment.
   - Consultant: must be the assigned consultant (`consultantId`) or a spa manager for that location.
5. **Appointment ownership**: the appointment belongs to the organization/property/location.
6. **Consultation room ownership**: the room belongs to the appointment and the location.

For public customer endpoints:
- Customer session cookie must resolve to the same organization/property.
- The appointment's `customerEmail` must match the session email (case-insensitive).

For staff endpoints:
- User must have `MODULE_SPA_CORE` entitlement and the appropriate RBAC permission (`SPA_RECEPTIONIST`, `SPA_MANAGER`, or therapist self-access).

For consultant self-access:
- A therapist can only access rooms where `consultantId` matches their `SpaTherapist.id`.

---

## 5.A Corrections and safeguards (from final review)

### LiveKit in Phase 2
- Phase 2 is chat-only. Do not generate LiveKit tokens or require a LiveKit room. No media infrastructure.

### Booking safeguards
- Prevent duplicate bookings during concurrent requests (use a DB lock or unique constraint on consultant + time slot).
- Revalidate the consultant's availability inside the booking transaction.
- Use an idempotency key for checkout fulfillment (already present as `idempotencyKey` on `BookingPaymentTransaction`).
- Never expose a join link before booking confirmation.
- Create the consultation room only after successful payment fulfillment. Make fulfillment idempotent (already handled in `fulfillSpaOnlineTx` via status check).

### Chat safeguards
- Limit message length (max 2000 chars) and request frequency (rate limit per user).
- Escape or safely render user-generated content (no raw HTML).
- Use cursor-based pagination (message id or createdAt cursor) rather than relying only on timestamps.
- Prevent customers from reading another customer's messages (validate room ownership).
- Restrict message editing and deletion per retention policy (no edits after send; deletes only within retention window by owner).

### Session safeguards
- Only the assigned consultant can start or end a session, except authorized management overrides.
- Customer leaving does not automatically terminate the session.
- Repeated start/end requests must not duplicate commission or loyalty transactions (idempotent via status checks and operation IDs).
- Session end uses an idempotent transaction with an outbox event for commission and loyalty processing.
- Rating is submitted after session completion, not during session termination.
- A scheduled background job handles no-shows even when nobody opens the workspace.

### Transcript purge
- Keep a separate retention audit record (`SpaConsultationPurgeAudit`). Do not create a purge event inside a room that may be deleted.

### Attachments
- Do not accept arbitrary `attachmentUrl`. Require authorized uploads; validate file type and ownership; store `attachmentId`.

### Phase 2 chat-only architecture

```
Customer portal
      |
Consultation API (auth, authorization, tenant isolation)
      |
PostgreSQL / Prisma
(Rooms, Messages, Events, Notes, Ratings)
      |
Customer polling <--> Consultant polling
```
No LiveKit, WebSocket server, or additional media infrastructure required in this phase.

## 6. UI pages

### 6.1 Public (apps/website, `/spa-book/[slug]`)

- **Consultations section** (new tab or sub-section under Book):
  - Consultant cards: photo, name, specialties, languages, rating, channels (icons), price, duration options.
  - Filters: specialty, channel, price range, availability today.
  - Channel selector (CHAT/VOICE/VIDEO). In Phase 2, only CHAT is enabled; VOICE/VIDEO show "Coming soon".
  - Slot picker (reuse existing).
  - Customer details + pay mode (reuse existing).
- **Waiting room** (new page `/spa-book/[slug]/consultations/[id]/waiting`):
  - Countdown to start time.
  - Chat box to message consultant early.
  - "Your consultant will join shortly" status.
- **Consultation room** (new page `/spa-book/[slug]/consultations/[id]/room`):
  - Chat panel (full screen on mobile).
  - Timer showing elapsed vs. booked duration.
  - "Running over" warning when past booked duration.
  - End session (customer can leave; only consultant ends).

### 6.2 Staff (apps/web, `/spa`)

- **`/spa/consultations`** — dedicated workspace:
  - Tabs: Overview, Upcoming, Waiting, Active, Completed, History, Earnings, Feedback.
  - Each row: customer name, consultant, channel, time, status, join button.
- **`/spa/consultations/[id]/room`** — consultation room:
  - Communication area (chat).
  - Customer info and booking details.
  - Notes panel (consultant only).
  - Recommendations picker (treatments + products).
  - Timer and end-session button.
  - Previous consultation notes for this customer (subject to authorization).
- **`/spa/therapists`** (extended):
  - Consultant opt-in toggle.
  - Channels selector.
  - Languages input.
  - Bio and photo.
  - Consultation service assignment.

---

## 7. Scheduler changes

### 7.1 `computePublicSpaSlots` (spa-booking.ts)

- Add `isConsultation?: boolean` to params.
- When `isConsultation === true`: do not check room availability (`needsRoom = false` regardless of deliveryMode). Therapist availability still checked.
- Consultant (therapist) busy windows already include all appointments (in-person + online). No change needed.

### 7.2 `allocateOnlineAppointmentResourcesInTx` (spa-booking.ts)

- Add `isConsultation?: boolean` to params.
- When `isConsultation === true`: skip room allocation entirely (`chosenRoomId = null` even for IN_SPA deliveryMode).
- Therapist allocation unchanged.

### 7.3 `scheduler-engine.ts` (web app, for staff bookings)

- Add `isConsultation` flag to slot recommendation.
- Skip room requirement when consultation.

---

## 8. Tenant isolation checklist (every endpoint)

For each endpoint, verify:

- [ ] Organization ID from authenticated session matches record.
- [ ] Property ID from request matches organization's property.
- [ ] Spa location ID belongs to property.
- [ ] User has spa access entitlement.
- [ ] Appointment belongs to org/property/location.
- [ ] Consultation room belongs to appointment.
- [ ] Customer endpoints verify session email matches appointment customer email.
- [ ] Consultant endpoints verify therapist ID matches assigned consultant or user is spa manager.

---

## 9. Acceptance tests

### Phase 1

1. A spa manager can mark a therapist as a consultant with channels and languages.
2. A spa manager can create a consultation service (treatmentType CONSULTATION) with price and duration options.
3. A customer can discover consultants on the public portal with filters.
4. A customer can book a free consultation (price 0) and receive a confirmation with join link.
5. A customer can book a paid consultation and pay online; appointment and room are created on verify.
6. A customer can redeem loyalty points (full or partial) for a consultation.
7. Slot suggestions for a consultation do not require a room.
8. A consultant booked for an online consultation at 2 PM cannot be assigned to an in-person treatment at 2 PM.
9. Commission is accrued (ACCRUED) when a session completes, not before.
10. All endpoints return 403/404 when tenant ownership fails.

### Phase 2

11. Customer can join the waiting room and see countdown.
12. Customer and consultant can exchange messages via polling.
13. Messages are stored and retrievable with `since` cursor.
14. Consultant can start and end a session; status transitions correctly.
15. Session timer shows elapsed vs. booked duration; "running over" warning appears.
16. Consultant can save notes and recommendations.
17. Customer can rate the session (1-5) with optional review.
18. Consultant rating aggregate updates.
19. No-show is marked if customer does not join within 10 minutes.
20. Email notifications are sent: booking, 24h reminder, 1h reminder, summary.
21. Chat transcripts are retained for the configured period (default 12 months).
22. Tenant isolation holds on all consultation endpoints (cross-org access returns 403).

### Additional safeguards (from final review)

23. Concurrent booking requests cannot reserve the same consultant slot.
24. A failed payment cannot create a confirmed consultation.
25. Duplicate payment webhooks cannot create duplicate rooms or payments.
26. Duplicate session-end requests cannot double-accrue commissions.
27. Duplicate loyalty events cannot award points twice.
28. A customer cannot impersonate another customer by changing the consultation ID.
29. A consultant cannot access consultations assigned to another consultant.
30. Expired or cancelled consultations cannot issue join credentials.
31. A no-show background job works without an active browser session.
32. Transcript deletion follows the configured retention period without destroying required financial audit records.

---

## 10. Non-functional requirements

- **Time zones**: Store all timestamps in UTC (`@db.Timestamptz`). Display in customer's or consultant's local time on the client.
- **Retention**: Default 12 months for chat transcripts. Configurable per spa via `SpaLocation.consultationTranscriptRetentionMonths`. Scheduled purge job. Purge logged via system event.
- **Languages**: `SpaTherapist.languages String[]` for discovery filtering.
- **Group consultations**: Deferred. V1 is strictly one customer + one consultant.
- **No new infrastructure**: Chat uses HTTP polling. No WebSocket, no new services.
- **No recording**: No audio/video recording, transcription, or screen capture in Phase 1/2.

---

## 11. Open questions (settled by user)

| Question | Resolution |
|---|---|
| Languages | `languages String[]` on `SpaTherapist`. |
| Group consultations | Deferred. V1 = 1 customer + 1 consultant. |
| Time zones | UTC storage, local display. |
| Transcript retention | 12 months default, configurable per spa. |

---

## 12. Next step

This specification is ready for review. No code or migrations will begin until you explicitly authorize implementation.