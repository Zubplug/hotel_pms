"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  buildUpcomingDates,
  downloadIcs,
  fmtNaira,
  formatDateChip,
  spaPortalHref,
  statusBadgeClass,
  type AccountLookupResult,
  type PortalAppointment,
  type SlotOption,
  type SpaInfo,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import {
  IconCalendar,
  IconCheck,
  IconDownload,
  IconRefresh,
  IconSearch,
  IconShield,
  IconVideo,
  IconX,
} from "./Icons";

type MyBookingsPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
};

type BookingFilter = "UPCOMING" | "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "ALL";

export function MyBookingsPageClient({
  slug,
  locationCode,
  spa,
  locations,
}: MyBookingsPageClientProps) {
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData, portalLoading, refreshPortal } = useSpaPortalSession(slug, locationCode);

  const [filter, setFilter] = useState<BookingFilter>("UPCOMING");
  const [cancelTarget, setCancelTarget] = useState<PortalAppointment | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [rescheduleTarget, setRescheduleTarget] = useState<PortalAppointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(() => buildUpcomingDates(1)[0]);
  const [rescheduleSlots, setRescheduleSlots] = useState<SlotOption[]>([]);
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [chosenSlot, setChosenSlot] = useState<SlotOption | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const upcomingDates = useMemo(() => buildUpcomingDates(14), []);

  // Guest quick lookup
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [accountData, setAccountData] = useState<AccountLookupResult | null>(null);

  useEffect(() => {
    if (!rescheduleTarget) return;
    const serviceId = rescheduleTarget.treatments[0]?.spaServiceId;
    if (!serviceId) return;
    let active = true;
    setRescheduleLoading(true);
    setChosenSlot(null);
    const qs = new URLSearchParams({
      location: locationCode,
      serviceId,
      date: rescheduleDate,
    });
    if (rescheduleTarget.treatments[0]?.therapistId) {
      qs.set("therapistId", rescheduleTarget.treatments[0].therapistId);
    }
    fetch(`/api/public/spa/${encodeURIComponent(slug)}?${qs.toString()}`)
      .then((r) => r.json())
      .then((json) => {
        if (active) setRescheduleSlots(json.suggestions ?? []);
      })
      .catch(() => {
        if (active) setRescheduleSlots([]);
      })
      .finally(() => {
        if (active) setRescheduleLoading(false);
      });
    return () => {
      active = false;
    };
  }, [rescheduleTarget, rescheduleDate, slug, locationCode]);

  const buckets = useMemo(() => {
    const all = portalData?.appointments ?? [];
    const now = Date.now();
    const upcoming: PortalAppointment[] = [];
    const pending: PortalAppointment[] = [];
    const confirmed: PortalAppointment[] = [];
    const completed: PortalAppointment[] = [];
    const cancelled: PortalAppointment[] = [];

    for (const a of all) {
      const st = a.status.toUpperCase();
      const isFuture = new Date(a.scheduledEnd).getTime() >= now - 60 * 60_000;
      if (["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(st) && isFuture) {
        upcoming.push(a);
      }
      if (st === "BOOKED" || st === "PENDING") pending.push(a);
      else if (st === "CONFIRMED" || st === "CHECKED_IN" || st === "IN_PROGRESS") confirmed.push(a);
      else if (st === "COMPLETED") completed.push(a);
      else if (st === "CANCELLED" || st === "NO_SHOW") cancelled.push(a);
    }

    upcoming.sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime());
    return {
      ALL: all,
      UPCOMING: upcoming,
      PENDING: pending,
      CONFIRMED: confirmed,
      COMPLETED: completed,
      CANCELLED: cancelled,
    };
  }, [portalData]);

  const displayed = buckets[filter];

  async function confirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/portal/appointments/${encodeURIComponent(cancelTarget.id)}/cancel?location=${encodeURIComponent(locationCode)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: cancelReason.trim() || "Cancelled by customer online" }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to cancel appointment");
      setCancelTarget(null);
      setCancelReason("");
      setActionMsg({ type: "ok", text: `Appointment ${cancelTarget.appointmentNumber} has been cancelled.` });
      await refreshPortal();
    } catch (err) {
      setActionMsg({ type: "err", text: err instanceof Error ? err.message : "Cancellation failed" });
    } finally {
      setCancelling(false);
    }
  }

  async function confirmReschedule() {
    if (!rescheduleTarget || !chosenSlot) return;
    setRescheduling(true);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/portal/appointments/${encodeURIComponent(rescheduleTarget.id)}/reschedule?location=${encodeURIComponent(locationCode)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scheduledStartIso: chosenSlot.startIso,
            therapistId: chosenSlot.therapistId,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to reschedule appointment");
      setRescheduleTarget(null);
      setChosenSlot(null);
      setActionMsg({
        type: "ok",
        text: `Appointment ${rescheduleTarget.appointmentNumber} moved to ${new Date(json.appointment.scheduledStart).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.`,
      });
      await refreshPortal();
    } catch (err) {
      setActionMsg({ type: "err", text: err instanceof Error ? err.message : "Rescheduling failed" });
    } finally {
      setRescheduling(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    if (lookupQuery.trim().length < 4) {
      setLookupError("Enter at least 4 characters (phone, email, or code).");
      return;
    }
    setLookupLoading(true);
    setLookupError(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/account?q=${encodeURIComponent(lookupQuery.trim())}`,
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lookup failed");
      setAccountData(json);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setLookupLoading(false);
    }
  }

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="BOOKINGS"
      pageEyebrow="Reservations"
      pageTitle="My Bookings"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-4">
        <section className="spa-rise flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">Personal Itinerary</span>
            <h1 className="spa-display mt-1 text-3xl font-semibold leading-tight sm:text-5xl">
              My Bookings
            </h1>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-[color:var(--muted)] sm:text-sm">
              Track upcoming appointments, join live virtual consultations, reschedule visits, or review completed rituals.
            </p>
          </div>
          <Link
            href={spaPortalHref(slug, "/treatments", { location: locationCode })}
            className="spa-button spa-button-ink spa-button-sm"
          >
            <IconCalendar className="h-3.5 w-3.5" /> New booking
          </Link>
        </section>

        {actionMsg && (
          <div
            className={`flex items-start justify-between gap-3 rounded-2xl border p-3.5 text-xs font-medium ${
              actionMsg.type === "ok"
                ? "border-[#c1e3d2] bg-[#e7f4ed] text-[#1a6847]"
                : "border-[#f5cbc7] bg-[#fdecea] text-[#9e352e]"
            }`}
          >
            <span>{actionMsg.text}</span>
            <button type="button" onClick={() => setActionMsg(null)} aria-label="Dismiss message">
              <IconX className="h-4 w-4" />
            </button>
          </div>
        )}

        {portalLoading && !portalData ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="spa-skeleton h-20" />
              ))}
            </div>
            <div className="spa-skeleton h-32 w-full" />
            <div className="spa-skeleton h-32 w-full" />
          </div>
        ) : portalData?.authenticated ? (
          <>
            {/* Status Summary KPI Strip */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  { k: "UPCOMING", label: "Upcoming", count: buckets.UPCOMING.length, tone: "text-[color:var(--brand-text)]" },
                  { k: "CONFIRMED", label: "Confirmed", count: buckets.CONFIRMED.length, tone: "text-[#1a6847]" },
                  { k: "COMPLETED", label: "Completed", count: buckets.COMPLETED.length, tone: "text-[color:var(--ink)]" },
                  { k: "CANCELLED", label: "Cancelled", count: buckets.CANCELLED.length, tone: "text-[#9e352e]" },
                ] as const
              ).map((item) => (
                <button
                  key={item.k}
                  type="button"
                  onClick={() => setFilter(item.k)}
                  className={`spa-surface p-4 text-left transition ${
                    filter === item.k ? "border-[color:var(--ink)] ring-1 ring-[color:var(--ink)]/20" : ""
                  }`}
                >
                  <div className={`spa-display text-3xl font-semibold tabular-nums ${item.tone}`}>
                    {item.count}
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">
                    {item.label}
                  </div>
                </button>
              ))}
            </section>

            {/* Full Status Filter Tabs */}
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
              {(
                [
                  { k: "UPCOMING", l: `Upcoming (${buckets.UPCOMING.length})` },
                  { k: "PENDING", l: `Pending (${buckets.PENDING.length})` },
                  { k: "CONFIRMED", l: `Confirmed (${buckets.CONFIRMED.length})` },
                  { k: "COMPLETED", l: `Completed (${buckets.COMPLETED.length})` },
                  { k: "CANCELLED", l: `Cancelled (${buckets.CANCELLED.length})` },
                  { k: "ALL", l: `All (${buckets.ALL.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.k}
                  type="button"
                  onClick={() => setFilter(t.k)}
                  className={`spa-pill ${filter === t.k ? "spa-pill-active" : ""}`}
                >
                  {t.l}
                </button>
              ))}
            </div>

            {displayed.length === 0 ? (
              <section className="spa-surface flex flex-col items-center p-10 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                  <IconCalendar className="h-6 w-6" />
                </span>
                <h2 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                  No {filter === "ALL" ? "" : filter.toLowerCase()} bookings
                </h2>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-[color:var(--muted)]">
                  Ready for your next ritual? Browse treatments, salon, barber, or consultations to reserve a time.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Link
                    href={spaPortalHref(slug, "/treatments", { location: locationCode })}
                    className="spa-button spa-button-ink spa-button-sm"
                  >
                    Book a treatment
                  </Link>
                  {filter !== "ALL" && buckets.ALL.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilter("ALL")}
                      className="spa-button spa-button-outline spa-button-sm"
                    >
                      View all bookings
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <div className="space-y-3.5">
                {displayed.map((appt) => {
                  const startDate = new Date(appt.scheduledStart);
                  const mainTreatment = appt.treatments[0];
                  const hasJoinableRoom =
                    appt.consultationRoom &&
                    !["CANCELLED", "NO_SHOW", "ENDED"].includes(appt.consultationRoom.status);

                  return (
                    <article key={appt.id} className="spa-surface space-y-3.5 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] font-semibold text-[color:var(--muted)]">
                              {appt.appointmentNumber}
                            </span>
                            <span className={statusBadgeClass(appt.status)}>
                              {appt.status.replace(/_/g, " ")}
                            </span>
                            <span className={appt.isPaid ? "spa-badge spa-badge-success" : "spa-badge spa-badge-ink"}>
                              {appt.isPaid ? "Paid" : "Pay at spa"}
                            </span>
                          </div>
                          <h3 className="spa-display mt-1.5 text-2xl font-semibold text-[color:var(--ink)]">
                            {appt.treatments.map((t) => t.name).join(" + ") || "Spa Reservation"}
                          </h3>
                          <p className="mt-0.5 text-xs text-[color:var(--ink-2)]">
                            {startDate.toLocaleString([], {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                            {appt.locationName ? ` · ${appt.locationName}` : ""}
                          </p>
                        </div>
                        {mainTreatment && mainTreatment.price > 0 && (
                          <div className="text-right text-base font-bold tabular-nums text-[color:var(--ink)]">
                            {fmtNaira(appt.treatments.reduce((s, t) => s + t.price, 0))}
                          </div>
                        )}
                      </div>

                      {(mainTreatment?.therapist || mainTreatment?.room || appt.consultationChannel) && (
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          {mainTreatment?.therapist && (
                            <span className="spa-badge spa-badge-ink">
                              Specialist: {mainTreatment.therapist}
                            </span>
                          )}
                          {mainTreatment?.room && (
                            <span className="spa-badge spa-badge-ink">Suite: {mainTreatment.room}</span>
                          )}
                          {appt.consultationChannel && (
                            <span className="spa-badge spa-badge-soft">
                              <IconVideo className="h-3 w-3" /> {appt.consultationChannel}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 border-t border-[color:var(--line)] pt-3">
                        {hasJoinableRoom && (
                          <a
                            href={`/spa-book/${encodeURIComponent(slug)}/consultations/${appt.consultationRoom!.id}/waiting${appt.consultationRoom!.accessToken ? `?token=${encodeURIComponent(appt.consultationRoom!.accessToken)}` : ""}`}
                            className="spa-button spa-button-brand spa-button-sm"
                          >
                            <IconVideo className="h-3.5 w-3.5" /> Join consultation
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => downloadIcs(appt.confirmationIcs, appt.appointmentNumber)}
                          className="spa-button spa-button-outline spa-button-sm"
                        >
                          <IconDownload className="h-3.5 w-3.5" /> Add to calendar
                        </button>
                        {(appt.canReschedule ?? appt.canCancel) && (
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleTarget(appt);
                              setRescheduleDate(buildUpcomingDates(1)[0]);
                              setChosenSlot(null);
                            }}
                            className="spa-button spa-button-soft spa-button-sm"
                          >
                            <IconRefresh className="h-3.5 w-3.5" /> Reschedule
                          </button>
                        )}
                        {appt.canCancel && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(appt)}
                            className="spa-button spa-button-sm border border-[#f5cbc7] bg-[#fdecea] text-[#9e352e]"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[color:var(--muted)]">
              <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Online rescheduling and cancellation remain available up to 2 hours before your scheduled appointment start time.
            </p>
          </>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="spa-ink-panel flex flex-col justify-between gap-5 p-6 sm:p-7">
              <div className="relative z-10">
                <span className="spa-eyebrow text-[#e5cfa4]">Full booking control</span>
                <h2 className="spa-display mt-2 text-3xl font-semibold text-white">
                  Sign in to manage your visits
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-white/75">
                  Use passwordless email verification to view upcoming, confirmed, completed, and cancelled bookings, reschedule appointments, join consultations, and download receipts.
                </p>
              </div>
              <Link
                href={spaPortalHref(slug, "", { location: locationCode, tab: "PROFILE" })}
                className="spa-button spa-button-light relative z-10 w-full sm:w-auto sm:self-start"
              >
                Sign in with email OTP
              </Link>
            </section>

            <section className="spa-surface space-y-4 p-5 sm:p-6">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Quick lookup</span>
                <h2 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
                  Find a booking without signing in
                </h2>
                <p className="mt-1 text-xs text-[color:var(--muted)]">
                  Enter the phone number, email, membership number, or package code used at checkout.
                </p>
              </div>
              <form onSubmit={handleLookup} className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  value={lookupQuery}
                  onChange={(e) => setLookupQuery(e.target.value)}
                  placeholder="Phone, email or code..."
                  className="spa-field flex-1"
                  aria-label="Phone, email or membership code"
                />
                <button type="submit" disabled={lookupLoading} className="spa-button spa-button-ink shrink-0">
                  <IconSearch className="h-4 w-4" /> {lookupLoading ? "Checking..." : "Check"}
                </button>
              </form>
              {lookupError && <p className="text-xs font-medium text-[#9e352e]">{lookupError}</p>}
              {accountData && (
                <div className="space-y-2.5 text-xs">
                  {accountData.appointments.length === 0 &&
                    accountData.memberships.length === 0 &&
                    accountData.packages.length === 0 && (
                      <p className="text-[color:var(--muted)]">No matching bookings or passes were found.</p>
                    )}
                  {accountData.appointments.map((a) => (
                    <div key={a.id} className="spa-surface-soft p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[color:var(--ink)]">
                        <span>{a.appointmentNumber}</span>
                        <span className={statusBadgeClass(a.status)}>{a.status}</span>
                      </div>
                      <div className="mt-1 text-[color:var(--muted)]">
                        {a.treatments[0]?.name || "Spa treatment"} ·{" "}
                        {new Date(a.scheduledStart).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                      </div>
                    </div>
                  ))}
                  {accountData.packages.map((p) => (
                    <div key={p.id} className="spa-surface-soft flex items-center justify-between gap-2 p-3.5">
                      <span className="font-semibold text-[color:var(--ink)]">{p.packageName} ({p.packageCode})</span>
                      <span className="font-semibold text-[color:var(--brand-text)]">
                        {p.remainingCredits}/{p.totalCredits} left
                      </span>
                    </div>
                  ))}
                  {accountData.memberships.map((m) => (
                    <div key={m.id} className="spa-surface-soft flex items-center justify-between gap-2 p-3.5">
                      <span className="font-semibold text-[color:var(--ink)]">{m.planName} ({m.membershipNumber})</span>
                      <span className="font-semibold text-[color:var(--brand-text)]">
                        {m.remainingCycleCredits}/{m.totalCycleCredits} left
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Cancel confirmation sheet */}
      {cancelTarget && (
        <div className="spa-sheet-backdrop" role="dialog" aria-modal="true" onClick={() => setCancelTarget(null)}>
          <div className="spa-sheet-panel space-y-4 p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="spa-eyebrow text-[#9e352e]">Cancel appointment</span>
                <h2 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
                  {cancelTarget.appointmentNumber}
                </h2>
              </div>
              <button type="button" onClick={() => setCancelTarget(null)} className="spa-icon-button">
                <IconX className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[color:var(--muted)]">
              Are you sure you want to cancel your visit on{" "}
              <strong className="text-[color:var(--ink)]">
                {new Date(cancelTarget.scheduledStart).toLocaleString([], { dateStyle: "full", timeStyle: "short" })}
              </strong>
              ?
            </p>
            <div>
              <label className="spa-label" htmlFor="mb-cancel-reason">Reason (optional)</label>
              <textarea
                id="mb-cancel-reason"
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Change of plans..."
                className="spa-field"
              />
            </div>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => setCancelTarget(null)} className="spa-button spa-button-outline flex-1">
                Keep visit
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={confirmCancel}
                className="spa-button flex-1 bg-[#9e352e] text-white"
              >
                {cancelling ? "Cancelling..." : "Confirm cancel"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule sheet */}
      {rescheduleTarget && (
        <div className="spa-sheet-backdrop" role="dialog" aria-modal="true" onClick={() => setRescheduleTarget(null)}>
          <div className="spa-sheet-panel space-y-4 p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Reschedule visit</span>
                <h2 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
                  {rescheduleTarget.treatments[0]?.name || rescheduleTarget.appointmentNumber}
                </h2>
              </div>
              <button type="button" onClick={() => setRescheduleTarget(null)} className="spa-icon-button">
                <IconX className="h-4 w-4" />
              </button>
            </div>

            <div>
              <div className="spa-label">Choose a new date</div>
              <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                {upcomingDates.map((ds) => {
                  const chip = formatDateChip(ds);
                  const active = rescheduleDate === ds;
                  return (
                    <button
                      key={ds}
                      type="button"
                      onClick={() => setRescheduleDate(ds)}
                      className={`flex min-w-[60px] shrink-0 flex-col items-center rounded-2xl border px-3 py-2 text-center transition ${
                        active
                          ? "border-[color:var(--ink)] bg-[color:var(--ink)] text-white"
                          : "border-[color:var(--line)] bg-white text-[color:var(--ink)]"
                      }`}
                    >
                      <span className="text-[10px] font-semibold uppercase opacity-75">{chip.weekday}</span>
                      <span className="text-base font-bold tabular-nums">{chip.day}</span>
                      <span className="text-[10px] opacity-75">{chip.month}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="spa-label">Available times</div>
              {rescheduleLoading ? (
                <div className="grid grid-cols-3 gap-2">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div key={i} className="spa-skeleton h-11" />
                  ))}
                </div>
              ) : rescheduleSlots.length === 0 ? (
                <div className="spa-surface-soft p-4 text-center text-xs text-[color:var(--muted)]">
                  No open times on this date. Please choose another day.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {rescheduleSlots.map((slot) => {
                    const selected =
                      chosenSlot?.startIso === slot.startIso && chosenSlot?.therapistId === slot.therapistId;
                    return (
                      <button
                        key={`${slot.startIso}-${slot.therapistId}`}
                        type="button"
                        onClick={() => setChosenSlot(slot)}
                        className={`rounded-xl border px-2 py-2.5 text-center text-xs font-semibold transition ${
                          selected
                            ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-deep)] text-white"
                            : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink)]"
                        }`}
                      >
                        {slot.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!chosenSlot || rescheduling}
              onClick={confirmReschedule}
              className="spa-button spa-button-ink w-full"
            >
              <IconCheck className="h-4 w-4" />
              {rescheduling ? "Updating..." : chosenSlot ? `Confirm ${chosenSlot.label}` : "Select a new time"}
            </button>
          </div>
        </div>
      )}
    </SpaPortalShell>
  );
}
