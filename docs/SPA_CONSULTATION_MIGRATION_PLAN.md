# Spa Consultation Migration Plan (Phase 0 to 4)

## Phase 0 — Database (additive, no data loss)

1. Backup the production database.
2. Run `prisma migrate deploy` with the consultation schema changes.
   - Adds fields to SpaService, SpaTherapist, SpaAppointment, SpaAppointmentItem.
   - Adds models: SpaConsultationRoom, SpaConsultationMessage, SpaConsultationEvent, SpaConsultationRating, SpaConsultationFollowUp, SpaConsultationPurgeAudit.
   - Adds tenant indexes.
3. Run `prisma generate` in packages/db.
4. Verify: `prisma validate` passes.

## Phase 1 — Foundation (code, already implemented)

- Scheduler skips room allocation for consultations.
- Booking (free + paid) creates consultation room after confirmation.
- Duplicate-booking guard via consultant + slot lock.
- Cross-tenant access returns 403.

## Phase 2 — Chat (code, already implemented)

- Join-token endpoints (customer + staff) issue chat tokens.
- Messages endpoint with cursor pagination.
- Start, end, events, no-show, rating endpoints.
- No-show background job and purge job.
- Customer waiting room and chat room pages.
- Staff consultations list and room pages.

## Phase 3 — Voice and video (code, already implemented)

- LiveKit token generator (HMAC-SHA256).
- Join-token returns livekitUrl + livekitToken for VOICE/VIDEO channels.
- Room pages connect to LiveKit and render remote video.
- Env vars: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.

## Phase 4 — Future (not yet implemented)

- Group consultations (multiple customers, one consultant).
- Session recording and transcription.
- Consultant analytics and earnings reports.
- Customer self-service reschedule/cancel for consultations.
- Mobile app support.

## Deployment order (safe, no breaking of production)

1. Deploy web system first (schema + API + pages).
2. Set LiveKit env vars (optional; without them, chat-only).
3. Update desktop terminals after web is live.
4. Run no-show and purge jobs on cron (see docs/external-cron-jobs.md).

## Verification checklist

- prisma validate passes.
- Web tsc passes (6144 MB heap).
- Website tsc + next build pass.
- Desktop app unaffected (no .NET changes needed for core flow).
- Existing appointments and products continue to work.