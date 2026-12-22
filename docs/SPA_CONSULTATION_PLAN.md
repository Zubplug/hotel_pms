# LodgeCore Spa Virtual Consultations

> **Status**: Draft for brainstorming (revised after review). Not yet implemented.
> **Positioning**: LodgeCore Spa Virtual Consultations — not just online appointments. It gives every spa on LodgeCore a revenue channel beyond customers walking through the door.

---

## 1. What we are building

A new spa service type called **Consultation**. A consultation is a time-boxed online session between one customer and one consultant (a therapist acting as a consultant). The customer discovers a consultant, books a slot, pays (or uses loyalty points, or books a free session), and receives a secure join link. The consultant runs the session from a dedicated workspace. After the session, the customer gets notes, recommendations, and a rating prompt. The consultant can convert the consultation into an in-person treatment booking.

This is **online only**. It does not need offline desktop support. It depends on real-time media for voice and video. Chat works with a simpler channel.

---

## 2. Agreed decisions (from review)

| Question | Decision |
|---|---|
| Consultants vs therapists | Reuse `SpaTherapist` first, if it is generic enough. Allow a therapist to become a consultant without doing physical treatments. If the model is too tightly coupled to hands-on work, introduce a broader practitioner/staff abstraction instead. |
| Free consultations | Yes. Support free, fixed price, and loyalty redemption (including partial points plus cash). The business controls whether free consultations exist and their duration. |
| Chat transcripts | Store in the database. Customer can revisit. Consultant can review. Subject to authorization and configurable retention/deletion. No automatic recording or transcription of voice/video. |
| Video recording | Defer. No recording, transcription, or screen capture by default. Later phase only, with explicit consent and proper storage/retention/access controls. |
| Consultant availability | Exclusive. A consultant booked for an online consultation at 2 PM cannot be assigned to an in-person treatment at 2 PM. Both use the same conflict detection. |

---

## 3. How it fits the existing product (reuse, do not rebuild)

| Existing piece | How consultation reuses it |
|---|---|
| `SpaService` | Add `CONSULTATION` to `treatmentType`. Add `isConsultation`, `consultationChannels`, `consultationDurationOptions`. |
| `SpaTherapist` | Reuse as consultant. Add `isConsultant`, `consultationChannels`, profile fields. No new people model unless the audit shows it is too coupled. |
| `SpaAppointment` / `SpaAppointmentItem` | Reuse for booking and payment. Add consultation fields (channel, room id, join metadata, session timestamps, notes). |
| Scheduler (`scheduler-engine.ts`, `spa-booking.ts`) | Reuse. Consultations need a consultant but **no room**. Skip room allocation when `isConsultation` is true. Consultant busy windows already block overlap. |
| Public portal (`/spa-book/[slug]`) | Add a Consultations section: consultant cards, channel picker, slot picker, pay flow. |
| Checkout (`initializeSpaOnlineCheckout`) | Reuse `APPOINTMENT_PREPAY`. Free consultations (price 0) use the `/book` route instead, because checkout requires a total greater than zero. |
| Portal auth (OTP) | Reuse for customer sign-in and join-token issuance. |
| Loyalty points | Reuse redeem/earn on paid consultations. Free consultations earn nothing. |
| Commissions (`accrueSpaSessionCommissionInTx`) | Reuse the existing accrual + approval + payout lifecycle. Do not shortcut it. |
| SmartCall / LiveKit | Reuse for voice and video rooms. Chat uses the message table plus polling. |

---

## 4. Architectural improvements (from review)

### A. Generate LiveKit tokens on demand

- Store only the LiveKit **room name** in the database (`SpaConsultationRoom.livekitRoomName`).
- Generate customer and consultant tokens on demand via dedicated endpoints.
- Tokens are short-lived, identify the correct participant, carry the correct permissions, and are issued only after authorization.
- Never store reusable tokens. Never expose one participant's token to the other.

### B. Separate booking status from consultation session status

| Appointment status | Consultation session status |
|---|---|
| PENDING_PAYMENT | SCHEDULED |
| CONFIRMED | WAITING |
| CANCELLED | CANCELLED |
| COMPLETED | ENDED |

Also support `NO_SHOW`. This keeps payment, booking, and session completion distinct.

### C. Consultation room references the appointment

- `SpaAppointment` stays the source of truth for booking and payment.
- `SpaConsultationRoom` references `appointmentId` (and `appointmentItemId` when needed).
- This matters if one appointment ever holds multiple services.

### D. Add a session event history

Track events in a new `SpaConsultationEvent` table:

- CUSTOMER_JOINED, CONSULTANT_JOINED, SESSION_STARTED, CONSULTANT_DISCONNECTED, CUSTOMER_DISCONNECTED, SESSION_RESUMED, SESSION_ENDED, NO_SHOW_MARKED.

This supports no-show handling, dispute resolution, and accurate duration.

### E. Keep commission settlement separate from session end

- Ending a session does not mean commission is payable.
- Use the existing lifecycle: accrue on completion (status `ACCRUED`), then approve, then pay.
- Handle cancellation, refund, and adjustment through the existing commission flow.

---

## 5. New data we need

### 5.1 Changes to existing models

- `SpaService`: add `isConsultation Boolean @default(false)`, `consultationChannels String[] @default([])` (CHAT/VOICE/VIDEO), `consultationDurationOptions Int[]` (optional, e.g. 15/30/45/60).
- `SpaTherapist`: add `isConsultant Boolean @default(false)`, `consultationChannels String[] @default([])`, `consultantBio String?`, `consultantPhotoUrl String?`, `consultantRatingAvg Decimal?`, `consultantRatingCount Int @default(0)`. Keep `qualifiedServices` optional so a consultant does not need hands-on services.
- `SpaAppointment`: add `consultationChannel String?`, `consultationRoomId String?` (link to room), `consultationStartedAt DateTime?`, `consultationEndedAt DateTime?`.
- `SpaAppointmentItem`: add `consultationNotes String?`.

### 5.2 New models

1. **`SpaConsultationRoom`** — one row per booked consultation.
   - `id`, `organizationId`, `propertyId`, `spaLocationId`, `appointmentId`, `appointmentItemId?`, `consultantId` (therapist), `channel` (CHAT/VOICE/VIDEO), `livekitRoomName String?`, `status` (SCHEDULED/WAITING/ACTIVE/ENDED/NO_SHOW/CANCELLED), `scheduledStart`, `scheduledEnd`, `startedAt?`, `endedAt?`, `customerJoinedAt?`, `consultantJoinedAt?`, `durationSeconds?`.
2. **`SpaConsultationMessage`** — chat messages (and transcript for voice/video).
   - `id`, `roomId`, `senderType` (CUSTOMER/CONSULTANT/SYSTEM), `senderId?`, `body`, `attachmentUrl?`, `createdAt`.
3. **`SpaConsultationEvent`** — session event history (see 4.D).
4. **`SpaConsultationRating`** — customer rating.
   - `id`, `appointmentId`, `rating Int (1-5)`, `review String?`, `createdAt`.
5. **`SpaConsultationFollowUp`** — recommendations and follow-ups.
   - `id`, `appointmentId`, `type` (TREATMENT/PRODUCT/NOTE), `referenceId?`, `note`, `createdAt`.

All new tables include `organizationId` and `propertyId` with the standard index.

---

## 6. Backend work

### 6.1 Public booking (apps/website)

- `page.tsx`: also load consultants (therapists where `isConsultant = true` and active) and consultation services. Pass to client.
- `SpaBookingClient.tsx`: add a Consultations section with consultant cards, channel picker, slot picker, and pay flow.
- Slot suggest (`/api/public/spa/[slug]`): accept an `isConsultation` flag; skip room allocation; require consultant availability only.
- Book route (`/book`): accept `consultationChannel`; create `SpaConsultationRoom`; reuse appointment creation. Used for free consultations (price 0) since checkout requires a total greater than zero.
- Checkout route (`/checkout`): reuse `APPOINTMENT_PREPAY` for paid consultations. Loyalty redemption works as-is.

### 6.2 Join tokens and room creation

- Create the LiveKit room name (e.g. `spa-consult-{appointmentId}`) when the consultation is confirmed.
- New endpoints:
  - `POST /api/public/spa/[slug]/consultations/[id]/join-token` — customer token, after OTP sign-in or via signed email link.
  - `GET /api/v1/spa/consultations/[id]/join-token` — consultant token, requires spa auth.

### 6.3 Chat messages

- `POST /api/public/spa/[slug]/consultations/[id]/messages` — customer sends a message.
- `GET .../messages?since=...` — poll for new messages (every 3s for MVP).
- `POST /api/v1/spa/consultations/[id]/messages` — consultant sends a message.
- Messages are stored in `SpaConsultationMessage` for transcripts.

### 6.4 Consultant workspace (apps/web, `/spa`)

- New page `/spa/consultations` with: Overview, Upcoming, Waiting, Active, Completed, History, Earnings/Commissions, Feedback.
- Consultation room at `/spa/consultations/[id]/room`: communication area, customer info, notes and recommendations, timer, end-session button.
- Consultant can view previous consultation notes for the same customer (subject to authorization).

### 6.5 Consultant profile management

- Extend `/spa/therapists` (or add `/spa/consultants`) to let a therapist opt in as a consultant, set channels, bio, photo, and consultation services.
- Reuse the existing shift/leave system for availability.

### 6.6 Post-session

- On `ENDED`: create follow-ups if recommendations added; update consultant rating if rated; earn loyalty points for the customer (via existing flow); accrue commission as `ACCRUED` (existing lifecycle).
- Email the customer a summary: notes, recommendations, receipt, rating link.

---

## 7. Real-time communication plan

| Channel | Transport | Infra needed |
|---|---|---|
| Chat | HTTP polling (MVP) → LiveKit data channels (later) | None for MVP. |
| Voice | LiveKit audio room | Dedicated LiveKit media VM. |
| Video | LiveKit video room | Dedicated LiveKit media VM + more bandwidth. |

Recommendation: **start with chat + voice for MVP**, add video in a later phase. Voice needs the dedicated media VM per the SmartCall audit. Chat works today with polling.

See `docs/SMARTCALL_INFRASTRUCTURE_AUDIT.md` and `docs/SMARTCALL_PHASE2_MEDIA_VM_PROPOSAL.md`. Do not run media on the shared EC2 in production.

---

## 8. Customer journey

1. **Discover** — browse consultants, specialties, ratings, channels, prices.
2. **Select** — review bio, qualifications, available channels and schedules.
3. **Book and pay** — pick date, duration, channel; pay or use points or book free.
4. **Attend** — enter the secure waiting room and meet the consultant.
5. **Receive recommendations** — access notes, recommended products and treatments.

**Consultation-to-treatment conversion**: from the consultation workspace, the consultant can create a recommended in-person treatment booking. This connects the virtual business to the physical spa business.

---

## 9. Consultant workspace

`/spa/consultations` is a dedicated workspace, not just another appointment list.

The consultation room has three areas:

1. Communication area (chat/video/voice).
2. Customer information and booking details.
3. Notes and recommendations.

Consultants can access previous consultation notes for the same customer, subject to authorization and privacy permissions.

---

## 10. Notifications

- Booking confirmed: email with join link, .ics invite, channel, consultant name, prep tips.
- 24h and 1h reminders with the join link.
- "Consultant is ready" when the consultant opens the room early.
- Post-session: summary email with notes and recommendations.
- No-show: if the customer does not join within 10 minutes of start, mark `NO_SHOW`.

---

## 11. Payments and money

- Consultation price lives on `SpaService.price`.
- Online consultations require prepayment (or loyalty coverage), because there is no receptionist. Free consultations use the `/book` route.
- Commission: reuse `SpaCommission` with a consultation rule. Default consultant share e.g. 60% of service price. Settlement follows the existing lifecycle (accrue → approve → pay).
- Refund policy: free cancellation up to 24h before; late cancel or no-show forfeits payment (configurable per location).

---

## 12. Additional features for the roadmap

| Feature | Business value |
|---|---|
| Consultation packages | Sell 3 or 5 sessions upfront. |
| Subscription consultations | Monthly wellness consultation plans. |
| Product recommendations | Generate additional retail revenue. |
| Treatment conversion | Convert online consultations into physical spa bookings. |
| Consultant availability rules | Control working hours and consultation limits. |
| Customer consultation history | Improve continuity of service. |
| Referral rewards | Encourage customers to invite others. |
| Multi-location consultants | Allow consultants to serve multiple spa branches. |

---

## 13. Revised implementation phases

- **Phase 1 — Foundation**: schema and migrations, consultant profiles, consultation service config, availability and scheduling, public booking, payment and loyalty integration. No new media infra.
- **Phase 2 — Chat consultations**: secure rooms, HTTP polling, messaging, waiting room, timer, notes and recommendations, ratings, email notifications.
- **Phase 3 — Voice consultations**: dedicated LiveKit infra, secure voice tokens, audio controls, connection monitoring, session lifecycle.
- **Phase 4 — Video consultations**: video interface, camera/mic controls, screen share, mobile browser optimization, connection-quality monitoring.
- **Phase 5 — Commercial expansion**: consultant analytics, PDF reports, product recommendations and purchases, rebooking, promotional free consultations, advanced loyalty and commission reporting.

---

## 14. Audit findings (from codebase inspection)

Before implementation, these are the concrete findings from inspecting the existing code.

1. **Scheduler room allocation** (`computePublicSpaSlots` in `spa-booking.ts`, `allocateOnlineAppointmentResourcesInTx`): room allocation is gated on `deliveryMode === "IN_SPA"`. Consultations need no room even when the channel is "online in-spa". Add an `isConsultation` flag to skip room allocation. Consultant busy windows already block overlap — good, reuse as-is.
2. **Checkout requires total > 0** (`initializeSpaOnlineCheckout`): `if (summary.totalAmount <= 0) throw`. Free consultations cannot use checkout. Use the `/book` route for free sessions (status CONFIRMED, no POS order). Paid consultations use checkout normally.
3. **Commission lifecycle** (`accrueSpaSessionCommissionInTx`): accrues on session complete with status `ACCRUED` and posts GL. Approval and payout already exist (`approveSpaCommissions`). The "separate settlement" requirement is already the model — just keep using it and do not shortcut.
4. **Loyalty earn** (`awardPointsOnlineInTx`): supports service revenue. Works for paid consultations. Free consultations earn nothing — fine.
5. **Customer auth** (`auth/route.ts`): OTP + session cookie works. Consultant auth uses `staff.userId`. Good.
6. **SmartCall infra**: media VM needed for voice/video. Chat MVP needs no infra. Do not block MVP on it.
7. **Therapist model coupling**: `SpaTherapist` has `qualifiedServices` (SpaTherapistService) and `staffId`. A consultant who does not do hands-on treatments can simply have no qualified services. The model is generic enough to reuse. No new people model needed for v1. Revisit if a non-staff consultant type appears.

---

## 15. Open questions still open

1. Languages spoken by consultants (useful for discovery filtering).
2. Whether to allow group consultations (1 consultant, multiple customers) — defer.
3. Time zones: store UTC, display in each user's local time.
4. Chat transcript retention period default (suggest 12 months, configurable).

---

## 16. Files we expect to touch (when we build)

- `packages/db/prisma/schema.prisma` — new fields + new models.
- `apps/web/src/lib/spa/*` — consultation helpers.
- `apps/web/src/app/spa/consultations/*` — new pages.
- `apps/web/src/app/api/v1/spa/consultations/*` — new endpoints.
- `apps/website/src/app/spa-book/[slug]/*` — consultations section + room join.
- `apps/website/src/app/api/public/spa/[slug]/*` — join-token, messages endpoints.
- `docs/` — update architecture plan with the consultation module.

This plan is a starting point. Pick the parts you want first and we can refine before any code.
## 2.5 Professional one-on-one consultation (before Phase 3)

- One consultant, one customer per session (already enforced).
- Tier: STANDARD or PROFESSIONAL on SpaService and SpaConsultationRoom.
- Professional: consultant profile, bio, photo, rating, professional summary after session, follow-up plan.
- No group sessions. No additional media infrastructure.

## Phase 3 — Voice and video (LiveKit)

- Env vars: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
- Join-token returns livekitUrl + livekitToken for VOICE/VIDEO channels.
- Chat-only for CHAT channel (no media).
- Client uses livekit-client to connect when livekitToken is present.
