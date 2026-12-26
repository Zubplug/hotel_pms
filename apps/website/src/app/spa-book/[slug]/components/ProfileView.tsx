"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  buildUpcomingDates,
  downloadIcs,
  fmtNaira,
  formatDateChip,
  statusBadgeClass,
  type LoyaltyProgramPublic,
  type MembershipPlanItem,
  type PackageItem,
  type PortalAppointment,
  type PortalData,
  type PortalTab,
  type SlotOption,
  type StorefrontCartLine,
} from "./types";
import {
  IconBell,
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconCrown,
  IconDownload,
  IconGem,
  IconGift,
  IconLeaf,
  IconLifeBuoy,
  IconLogout,
  IconMail,
  IconPlus,
  IconRefresh,
  IconShield,
  IconSparkle,
  IconStar,
  IconVideo,
  IconX,
} from "./Icons";
import { RateVisitForm } from "./RateVisitSheet";

const PRESSURE_OPTIONS: Array<{
  value: "LIGHT" | "MEDIUM" | "FIRM" | "DEEP";
  label: string;
  hint: string;
}> = [
  { value: "LIGHT", label: "Light", hint: "Gentle & soothing" },
  { value: "MEDIUM", label: "Medium", hint: "Balanced flow" },
  { value: "FIRM", label: "Firm", hint: "Targeted relief" },
  { value: "DEEP", label: "Deep", hint: "Intense muscle work" },
];

const AROMA_SUGGESTIONS = ["Lavender", "Eucalyptus", "Lemongrass", "Sandalwood", "Rose", "Unscented"];

const TIER_VISUALS: Record<
  string,
  { accent: string; chipBg: string; chipText: string; barGradient: string; tagline: string }
> = {
  BRONZE: {
    accent: "#d9a97c",
    chipBg: "bg-[#cd7f32]/20 border-[#e0a870]/40",
    chipText: "text-[#f4d2af]",
    barGradient: "linear-gradient(90deg, #b87333, #e6b98a)",
    tagline: "Member Sanctuary",
  },
  SILVER: {
    accent: "#cbd5e1",
    chipBg: "bg-slate-200/15 border-slate-200/35",
    chipText: "text-slate-100",
    barGradient: "linear-gradient(90deg, #94a3b8, #e2e8f0)",
    tagline: "Silver Sanctuary",
  },
  GOLD: {
    accent: "#e8c468",
    chipBg: "bg-amber-300/20 border-amber-200/45",
    chipText: "text-[#f7e2a8]",
    barGradient: "linear-gradient(90deg, #b89458, #f2d999)",
    tagline: "Gold Reserve",
  },
  PLATINUM: {
    accent: "#5eead4",
    chipBg: "bg-teal-300/20 border-teal-200/40",
    chipText: "text-teal-100",
    barGradient: "linear-gradient(90deg, #2dd4bf, #e5cfa4)",
    tagline: "Platinum Circle",
  },
};

function formatCountdown(isoDate: string): string {
  const start = new Date(isoDate);
  const diffMs = start.getTime() - Date.now();
  if (diffMs <= 0) return "Starting soon";
  const diffMins = Math.round(diffMs / 60_000);
  if (diffMins < 60) return `In ${diffMins} min`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) {
    const today = new Date();
    const isToday = start.toDateString() === today.toDateString();
    return isToday
      ? `Today · ${start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
      : `Tomorrow · ${start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  }
  const diffDays = Math.ceil(diffMs / 86_400_000);
  if (diffDays === 1) return "Tomorrow";
  if (diffDays <= 14) return `In ${diffDays} days`;
  return start.toLocaleDateString([], { month: "short", day: "numeric" });
}

type ProfileViewProps = {
  slug: string;
  selectedLocCode: string;
  portalData: PortalData | null;
  loyaltyProgram: LoyaltyProgramPublic | null;
  membershipPlans?: MembershipPlanItem[];
  packages?: PackageItem[];
  onRefreshPortal: () => Promise<void>;
  onAddToCart?: (line: Omit<StorefrontCartLine, "quantity">) => void;
  onRebookAppointment?: (appointment: PortalAppointment) => void;
  otpEmail: string;
  onOtpEmailChange: (v: string) => void;
  otpSent: boolean;
  otpCode: string;
  onOtpCodeChange: (v: string) => void;
  otpDevHint: string | null;
  authBusy: boolean;
  authError: string | null;
  onRequestOtp: (e: React.FormEvent) => void;
  onVerifyOtp: (e: React.FormEvent) => void;
  onLogout: () => void;
  onResetOtp: () => void;
  profileForm: {
    firstName: string;
    lastName: string;
    phone: string;
    massagePressure: "LIGHT" | "MEDIUM" | "FIRM" | "DEEP";
    favoriteScent: string;
    allergies: string;
    notes: string;
  };
  onProfileFormChange: (next: ProfileViewProps["profileForm"]) => void;
  profileSaving: boolean;
  profileNotice: string | null;
  onSaveProfile: (e: React.FormEvent) => void;
  onNavigate: (tab: PortalTab) => void;
  onOpenNotifications: () => void;
};

export function ProfileView(p: ProfileViewProps) {
  const activeLoyalty = p.portalData?.loyalty?.program ?? p.loyaltyProgram;
  const [showAllTx, setShowAllTx] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showOffers, setShowOffers] = useState(false);
  const [showAllOrders, setShowAllOrders] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Inline reschedule sheet for Next Ritual card
  const [rescheduleTarget, setRescheduleTarget] = useState<PortalAppointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(() => buildUpcomingDates(1)[0]);
  const [rescheduleSlots, setRescheduleSlots] = useState<SlotOption[]>([]);
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [chosenSlot, setChosenSlot] = useState<SlotOption | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const upcomingDates = useMemo(() => buildUpcomingDates(14), []);

  useEffect(() => {
    if (!rescheduleTarget) return;
    const serviceId = rescheduleTarget.treatments[0]?.spaServiceId;
    if (!serviceId) return;
    let active = true;
    setRescheduleLoading(true);
    setChosenSlot(null);
    const qs = new URLSearchParams({
      location: p.selectedLocCode,
      serviceId,
      date: rescheduleDate,
    });
    if (rescheduleTarget.treatments[0]?.therapistId) {
      qs.set("therapistId", rescheduleTarget.treatments[0].therapistId);
    }
    fetch(`/api/public/spa/${encodeURIComponent(p.slug)}?${qs.toString()}`)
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
  }, [rescheduleTarget, rescheduleDate, p.slug, p.selectedLocCode]);

  const { nextAppointment, lastUnratedCompleted, rebookItems, completedCount } = useMemo(() => {
    const all = p.portalData?.appointments ?? [];
    const now = Date.now();
    const upcoming = all
      .filter(
        (a) =>
          ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(a.status.toUpperCase()) &&
          new Date(a.scheduledEnd).getTime() >= now - 30 * 60_000,
      )
      .sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime());

    const completed = all
      .filter((a) => a.status.toUpperCase() === "COMPLETED")
      .sort((a, b) => new Date(b.scheduledStart).getTime() - new Date(a.scheduledStart).getTime());

    const unrated = completed.find((a) => !a.rating) ?? null;

    // Deduplicate recent completed treatments for one-tap rebooking
    const seen = new Set<string>();
    const rebook: PortalAppointment[] = [];
    for (const appt of completed) {
      const svcId = appt.treatments[0]?.spaServiceId;
      if (!svcId || seen.has(svcId)) continue;
      seen.add(svcId);
      rebook.push(appt);
      if (rebook.length >= 3) break;
    }

    return {
      nextAppointment: upcoming[0] ?? null,
      lastUnratedCompleted: unrated,
      rebookItems: rebook,
      completedCount: completed.length,
    };
  }, [p.portalData]);

  async function confirmReschedule() {
    if (!rescheduleTarget || !chosenSlot) return;
    setRescheduling(true);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(p.slug)}/portal/appointments/${encodeURIComponent(rescheduleTarget.id)}/reschedule?location=${encodeURIComponent(p.selectedLocCode)}`,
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
        text: `Moved to ${new Date(json.appointment.scheduledStart).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.`,
      });
      await p.onRefreshPortal();
    } catch (err) {
      setActionMsg({ type: "err", text: err instanceof Error ? err.message : "Rescheduling failed" });
    } finally {
      setRescheduling(false);
    }
  }

  // ── Unauthenticated Member Sanctuary Sign-In ─────────────────────────
  if (!p.portalData?.authenticated) {
    return (
      <div className="mx-auto max-w-lg space-y-5 pb-4">
        <section className="spa-ink-panel overflow-hidden p-6 sm:p-8">
          <div
            className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full opacity-25 blur-3xl"
            style={{ background: "radial-gradient(circle, #e5cfa4 0%, transparent 70%)" }}
          />
          <div className="relative z-10">
            <span className="spa-eyebrow text-[#e5cfa4]">
              <IconCrown className="h-3.5 w-3.5" /> Member Sanctuary
            </span>
            <h1 className="spa-display mt-2.5 text-3xl font-semibold leading-tight text-white sm:text-4xl">
              Your private wellness suite
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-white/75 sm:text-sm">
              Sign in with just your email — no password to remember. Unlock rewards coins, VIP passes, 1-tap rescheduling, and saved treatment rituals.
            </p>

            {/* Member perks preview */}
            <div className="mt-5 grid grid-cols-2 gap-2">
              {[
                { icon: IconGem, label: "Rewards & Coins" },
                { icon: IconCrown, label: "VIP Passes" },
                { icon: IconRefresh, label: "1-Tap Reschedule" },
                { icon: IconStar, label: "Rate Specialists" },
              ].map((perk) => (
                <div
                  key={perk.label}
                  className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-3 py-2 text-[11px] font-medium text-white/90 backdrop-blur-sm"
                >
                  <perk.icon className="h-3.5 w-3.5 shrink-0 text-[#e5cfa4]" />
                  <span className="truncate">{perk.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="spa-surface space-y-4 p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              <IconMail className="h-5 w-5" />
            </span>
            <div>
              <h2 className="spa-display text-2xl font-semibold leading-none text-[color:var(--ink)]">
                {p.otpSent ? "Enter verification code" : "Continue with email"}
              </h2>
              <p className="mt-1 text-[11px] text-[color:var(--muted)]">
                {p.otpSent ? `We sent a 6-digit code to ${p.otpEmail}` : "Instant one-time code sent straight to your inbox."}
              </p>
            </div>
          </div>

          {!p.otpSent ? (
            <form onSubmit={p.onRequestOtp} className="space-y-3">
              <input
                type="email"
                required
                value={p.otpEmail}
                onChange={(e) => p.onOtpEmailChange(e.target.value)}
                placeholder="you@example.com"
                className="spa-field"
              />
              {p.authError && <p className="text-xs font-medium text-[#9e352e]">{p.authError}</p>}
              <button type="submit" disabled={p.authBusy} className="spa-button spa-button-ink w-full">
                {p.authBusy ? "Sending code..." : "Send verification code"}
              </button>
            </form>
          ) : (
            <form onSubmit={p.onVerifyOtp} className="space-y-3">
              <input
                required
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                value={p.otpCode}
                onChange={(e) => p.onOtpCodeChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="spa-field text-center font-mono text-2xl font-semibold tracking-[0.4em]"
                aria-label="6-digit verification code"
              />
              {p.otpDevHint && (
                <p className="rounded-xl bg-[color:var(--champagne-soft)] px-3 py-2 text-center text-[11px] font-medium text-[#7c5c22]">
                  Development code: <strong className="font-mono">{p.otpDevHint}</strong>
                </p>
              )}
              {p.authError && <p className="text-xs font-medium text-[#9e352e]">{p.authError}</p>}
              <button
                type="submit"
                disabled={p.authBusy || p.otpCode.length !== 6}
                className="spa-button spa-button-ink w-full"
              >
                {p.authBusy ? "Verifying..." : "Verify & enter sanctuary"}
              </button>
              <button type="button" onClick={p.onResetOtp} className="spa-button spa-button-outline spa-button-sm w-full">
                Use a different email
              </button>
            </form>
          )}

          <p className="flex items-start gap-1.5 text-[11px] text-[color:var(--muted)]">
            <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Passwordless sign-in keeps your bookings, coins, and preferences private and secure.
          </p>
        </section>

        <button
          type="button"
          onClick={() => p.onNavigate("SUPPORT")}
          className="spa-surface flex w-full items-center justify-between gap-3 p-4 text-left"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[color:var(--champagne-soft)] text-[#7c5c22]">
              <IconLifeBuoy className="h-5 w-5" />
            </span>
            <div>
              <div className="text-sm font-bold text-[color:var(--ink)]">Need assistance?</div>
              <div className="text-xs text-[color:var(--muted)]">Contact Spa concierge or open a support ticket</div>
            </div>
          </div>
          <IconChevronRight className="h-4 w-4 text-[color:var(--muted)]" />
        </button>
      </div>
    );
  }

  // ── Authenticated Member Sanctuary Dashboard ─────────────────────────
  const firstName = p.portalData.guest?.firstName?.trim() || "";
  const fullName =
    `${p.portalData.guest?.firstName || ""} ${p.portalData.guest?.lastName || ""}`.trim() || p.portalData.email;
  const initials = fullName
    .split(/\s+/)
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const memberSinceYear = p.portalData.guest?.memberSince
    ? new Date(p.portalData.guest.memberSince).toLocaleDateString([], { month: "short", year: "numeric" })
    : null;

  const loyaltyAccount = p.portalData.loyalty?.account ?? null;
  const tierName = (loyaltyAccount?.tierName || "BRONZE").toUpperCase();
  const tierVisual = TIER_VISUALS[tierName] || TIER_VISUALS.BRONZE;
  const tierFloor = loyaltyAccount?.currentTierMinPoints ?? 0;
  const tierTarget = loyaltyAccount?.nextTierMinPoints ?? null;
  const lifetimePts = loyaltyAccount?.lifetimePointsEarned ?? 0;
  const tierProgressPct =
    tierTarget && tierTarget > tierFloor
      ? Math.min(100, Math.max(4, Math.round(((lifetimePts - tierFloor) / (tierTarget - tierFloor)) * 100)))
      : 100;

  const activeMemberships = p.portalData.memberships.filter((m) => m.status.toUpperCase() === "ACTIVE");
  const activePackages = p.portalData.packages.filter((pkg) => pkg.remainingCredits > 0);
  const hasAnyPass = p.portalData.memberships.length > 0 || p.portalData.packages.length > 0;
  const hasAvailableOffers = (p.membershipPlans?.length ?? 0) > 0 || (p.packages?.length ?? 0) > 0;
  const showOffersByDefault = !hasAnyPass && hasAvailableOffers;

  const visibleTx = showAllTx
    ? p.portalData.loyalty?.transactions ?? []
    : (p.portalData.loyalty?.transactions ?? []).slice(0, 4);
  const visibleOrders = showAllOrders ? p.portalData.orders : p.portalData.orders.slice(0, 4);

  return (
    <div className="space-y-5 pb-4">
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

      {/* ── 1. Digital Sanctuary Membership Card (Hero) ── */}
      <section className="spa-ink-panel overflow-hidden p-5 sm:p-7">
        {/* Ambient champagne & jade aura */}
        <div
          className="pointer-events-none absolute -right-14 -top-14 h-52 w-52 rounded-full opacity-25 blur-3xl"
          style={{ background: `radial-gradient(circle, ${tierVisual.accent} 0%, transparent 70%)` }}
        />
        <div
          className="pointer-events-none absolute -bottom-16 -left-10 h-44 w-44 rounded-full opacity-20 blur-3xl"
          style={{ background: "radial-gradient(circle, #e5cfa4 0%, transparent 70%)" }}
        />

        <div className="relative z-10 space-y-5">
          {/* Top identity row */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-[#e5cfa4]/45 bg-white/10 text-lg font-bold text-white shadow-inner">
                {initials}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] ${tierVisual.chipBg} ${tierVisual.chipText}`}
                  >
                    <IconCrown className="h-3 w-3" />
                    {activeLoyalty?.isEnabled ? `${tierName} Tier` : tierVisual.tagline}
                  </span>
                  {p.portalData.guest?.isVip && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#f2d999]/50 bg-[#b89458]/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#fff1c9]">
                      <IconSparkle className="h-3 w-3" />
                      VIP {p.portalData.guest.vipLevel || ""}
                    </span>
                  )}
                </div>
                <h1 className="spa-display mt-1.5 truncate text-2xl font-semibold leading-tight text-white sm:text-3xl">
                  Welcome back{firstName ? `, ${firstName}` : ""}
                </h1>
                <p className="truncate text-xs text-white/70">
                  {p.portalData.email}
                  {memberSinceYear ? ` · Member since ${memberSinceYear}` : ""}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={p.onLogout}
              className="spa-button spa-button-ghost-light spa-button-sm shrink-0"
            >
              <IconLogout className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>

          {/* Embedded Rewards / Coins strip inside member card */}
          {activeLoyalty?.isEnabled && loyaltyAccount ? (
            <div className="rounded-2xl border border-white/15 bg-white/[0.08] p-4 backdrop-blur-sm">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#e5cfa4]">
                    <IconGem className="h-3.5 w-3.5" />
                    {activeLoyalty.programName}
                  </p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="spa-display text-3xl font-semibold tabular-nums text-white sm:text-4xl">
                      {loyaltyAccount.pointsBalance.toLocaleString()}
                    </span>
                    <span className="text-xs font-semibold uppercase tracking-wider text-white/70">
                      pts / coins
                    </span>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-sm font-bold tabular-nums text-[#f4dfae]">
                    Worth {fmtNaira(loyaltyAccount.nairaValue)}
                  </p>
                  <p className="text-[11px] text-white/70">
                    {loyaltyAccount.multiplier}x earn rate · {completedCount} visit{completedCount === 1 ? "" : "s"}
                  </p>
                </div>
              </div>

              {/* Tier progress bar */}
              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-white/80">
                    {loyaltyAccount.nextTier
                      ? `Progress to ${loyaltyAccount.nextTier}`
                      : "Highest sanctuary tier achieved"}
                  </span>
                  <span className="font-semibold tabular-nums text-[#f4dfae]">
                    {loyaltyAccount.nextTier
                      ? `${loyaltyAccount.pointsToNextTier.toLocaleString()} pts away`
                      : `${lifetimePts.toLocaleString()} lifetime pts`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${tierProgressPct}%`, background: tierVisual.barGradient }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 border-t border-white/15 pt-4 text-center">
              <div>
                <p className="spa-display text-2xl font-semibold tabular-nums text-white">{p.portalData.appointments.length}</p>
                <p className="text-[10px] font-medium uppercase tracking-wider text-white/65">Visits</p>
              </div>
              <div>
                <p className="spa-display text-2xl font-semibold tabular-nums text-white">{activeMemberships.length}</p>
                <p className="text-[10px] font-medium uppercase tracking-wider text-white/65">Memberships</p>
              </div>
              <div>
                <p className="spa-display text-2xl font-semibold tabular-nums text-white">
                  {activePackages.reduce((sum, pkg) => sum + pkg.remainingCredits, 0)}
                </p>
                <p className="text-[10px] font-medium uppercase tracking-wider text-white/65">Pass Credits</p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ── 2. Quick Actions Strip ── */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => p.onNavigate("BOOKINGS")}
          className="spa-surface flex flex-col items-center p-3 text-center transition hover:-translate-y-0.5 sm:p-3.5"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
            <IconCalendar className="h-4 w-4" />
          </span>
          <span className="mt-1.5 text-[11px] font-bold text-[color:var(--ink)] sm:text-xs">Bookings</span>
          <span className="text-[10px] text-[color:var(--muted)]">{p.portalData.appointments.length} total</span>
        </button>
        <button
          type="button"
          onClick={() => p.onNavigate("EXPLORE")}
          className="spa-surface flex flex-col items-center p-3 text-center transition hover:-translate-y-0.5 sm:p-3.5"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--champagne-soft)] text-[#7c5c22]">
            <IconSparkle className="h-4 w-4" />
          </span>
          <span className="mt-1.5 text-[11px] font-bold text-[color:var(--ink)] sm:text-xs">Book</span>
          <span className="text-[10px] text-[color:var(--muted)]">New ritual</span>
        </button>
        <button
          type="button"
          onClick={p.onOpenNotifications}
          className="spa-surface relative flex flex-col items-center p-3 text-center transition hover:-translate-y-0.5 sm:p-3.5"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f4efe6] text-[#7c5c22]">
            <IconBell className="h-4 w-4" />
          </span>
          {(p.portalData.notifications?.length ?? 0) > 0 && (
            <span className="absolute right-2.5 top-2.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[color:var(--brand-deep)] px-1 text-[9px] font-bold text-white">
              {p.portalData.notifications!.length > 9 ? "9+" : p.portalData.notifications!.length}
            </span>
          )}
          <span className="mt-1.5 text-[11px] font-bold text-[color:var(--ink)] sm:text-xs">Alerts</span>
          <span className="text-[10px] text-[color:var(--muted)]">Updates</span>
        </button>
        <button
          type="button"
          onClick={() => p.onNavigate("SUPPORT")}
          className="spa-surface flex flex-col items-center p-3 text-center transition hover:-translate-y-0.5 sm:p-3.5"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f3f4f2] text-[color:var(--ink-2)]">
            <IconLifeBuoy className="h-4 w-4" />
          </span>
          <span className="mt-1.5 text-[11px] font-bold text-[color:var(--ink)] sm:text-xs">Concierge</span>
          <span className="text-[10px] text-[color:var(--muted)]">Get help</span>
        </button>
      </div>

      {/* ── 3. Next Ritual Spotlight (with 1-tap Reschedule!) ── */}
      {nextAppointment && (() => {
        const mainTreatment = nextAppointment.treatments[0];
        const hasJoinableRoom =
          nextAppointment.consultationRoom &&
          !["CANCELLED", "NO_SHOW", "ENDED"].includes(nextAppointment.consultationRoom.status);
        const startDate = new Date(nextAppointment.scheduledStart);
        return (
          <section className="spa-surface overflow-hidden border-[color:var(--brand-line)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="spa-eyebrow text-[color:var(--brand-text)]">
                  <IconClock className="h-3.5 w-3.5" />
                  Next Ritual · {formatCountdown(nextAppointment.scheduledStart)}
                </span>
                <h2 className="spa-display mt-1.5 text-2xl font-semibold leading-tight text-[color:var(--ink)]">
                  {mainTreatment?.name || "Upcoming Spa Visit"}
                </h2>
                <p className="mt-1 text-xs text-[color:var(--ink-2)]">
                  {startDate.toLocaleString([], {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                  {nextAppointment.locationName ? ` · ${nextAppointment.locationName}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={statusBadgeClass(nextAppointment.status)}>
                  {nextAppointment.status.replace(/_/g, " ")}
                </span>
                {nextAppointment.isPaid && <span className="spa-badge spa-badge-success">Paid</span>}
              </div>
            </div>

            {(mainTreatment?.therapist || mainTreatment?.room) && (
              <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                {mainTreatment.therapist && (
                  <span className="spa-badge spa-badge-ink">Specialist: {mainTreatment.therapist}</span>
                )}
                {mainTreatment.room && (
                  <span className="spa-badge spa-badge-ink">Suite: {mainTreatment.room}</span>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2 border-t border-[color:var(--line)] pt-3.5">
              {hasJoinableRoom && (
                <a
                  href={`/spa-book/${encodeURIComponent(p.slug)}/consultations/${nextAppointment.consultationRoom!.id}/waiting${nextAppointment.consultationRoom!.accessToken ? `?token=${encodeURIComponent(nextAppointment.consultationRoom!.accessToken)}` : ""}`}
                  className="spa-button spa-button-brand spa-button-sm"
                >
                  <IconVideo className="h-3.5 w-3.5" /> Join session
                </a>
              )}
              {(nextAppointment.canReschedule ?? nextAppointment.canCancel) && (
                <button
                  type="button"
                  onClick={() => {
                    setRescheduleTarget(nextAppointment);
                    setRescheduleDate(buildUpcomingDates(1)[0]);
                    setChosenSlot(null);
                  }}
                  className="spa-button spa-button-ink spa-button-sm"
                >
                  <IconRefresh className="h-3.5 w-3.5" /> Reschedule
                </button>
              )}
              <button
                type="button"
                onClick={() => downloadIcs(nextAppointment.confirmationIcs, nextAppointment.appointmentNumber)}
                className="spa-button spa-button-outline spa-button-sm"
              >
                <IconDownload className="h-3.5 w-3.5" /> Add to calendar
              </button>
              <button
                type="button"
                onClick={() => p.onNavigate("BOOKINGS")}
                className="spa-button spa-button-soft spa-button-sm"
              >
                Manage
              </button>
            </div>
          </section>
        );
      })()}

      {/* ── 4. Rate Your Last Visit Card ── */}
      {lastUnratedCompleted && (
        <section className="spa-surface space-y-3.5 border-[color:var(--champagne-line)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="spa-eyebrow text-[#8a6320]">
                <IconStar className="h-3.5 w-3.5" /> Share your experience
              </span>
              <h2 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
                How was {lastUnratedCompleted.treatments[0]?.therapist || "your last visit"}?
              </h2>
              <p className="mt-0.5 text-xs text-[color:var(--muted)]">
                {lastUnratedCompleted.treatments[0]?.name || "Spa Visit"} ·{" "}
                {new Date(lastUnratedCompleted.scheduledStart).toLocaleDateString([], {
                  dateStyle: "medium",
                })}
              </p>
            </div>
            <span className="spa-badge spa-badge-gold font-mono text-[10px]">
              {lastUnratedCompleted.appointmentNumber}
            </span>
          </div>
          <RateVisitForm
            slug={p.slug}
            selectedLocCode={p.selectedLocCode}
            appointment={lastUnratedCompleted}
            onSubmitted={p.onRefreshPortal}
            onRebook={p.onRebookAppointment}
            compact
          />
        </section>
      )}

      {/* ── 5. VIP Memberships & Passes Wallet ── */}
      <section className="spa-surface space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">Wallet</span>
            <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
              VIP Memberships &amp; Passes
            </h2>
          </div>
          {hasAnyPass && hasAvailableOffers && (
            <button
              type="button"
              onClick={() => setShowOffers((v) => !v)}
              className="text-xs font-semibold text-[color:var(--brand-text)] hover:underline"
            >
              {showOffers ? "Hide plans" : "Explore VIP plans"}
            </button>
          )}
        </div>

        {/* Active / owned memberships & packages */}
        {hasAnyPass && (
          <div className="grid gap-3 sm:grid-cols-2">
            {p.portalData.memberships.map((m) => {
              const pct =
                m.totalCycleCredits > 0
                  ? Math.min(100, Math.round((m.remainingCycleCredits / m.totalCycleCredits) * 100))
                  : 0;
              return (
                <div
                  key={m.id}
                  className="spa-ink-panel flex flex-col justify-between gap-3 rounded-2xl p-4 text-white"
                >
                  <div className="relative z-10 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#e5cfa4]">
                        <IconCrown className="h-3 w-3" /> {m.billingCycle} VIP
                      </span>
                      <h3 className="spa-display mt-1 truncate text-xl font-semibold text-white">
                        {m.planName}
                      </h3>
                      <p className="mt-0.5 font-mono text-[10px] text-white/65">{m.membershipNumber}</p>
                    </div>
                    {m.discountPercent > 0 && (
                      <span className="shrink-0 rounded-full border border-[#e5cfa4]/40 bg-[#b89458]/25 px-2.5 py-0.5 text-[10px] font-bold text-[#fff1c9]">
                        {m.discountPercent}% off
                      </span>
                    )}
                  </div>
                  <div className="relative z-10 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-white">
                        {m.remainingCycleCredits} / {m.totalCycleCredits} credits left
                      </span>
                      <span className="text-white/65">
                        Exp {new Date(m.endDate).toLocaleDateString([], { month: "short", day: "numeric" })}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          background: "linear-gradient(90deg, #b89458, #f2d999)",
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}

            {p.portalData.packages.map((pkg) => {
              const pct =
                pkg.totalCredits > 0
                  ? Math.min(100, Math.round((pkg.remainingCredits / pkg.totalCredits) * 100))
                  : 0;
              return (
                <div
                  key={pkg.id}
                  className="spa-surface-soft flex flex-col justify-between gap-3 rounded-2xl border border-[color:var(--champagne-line)] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--brand-text)]">
                        <IconGift className="h-3 w-3" /> Session Pass
                      </span>
                      <h3 className="spa-display mt-1 truncate text-xl font-semibold text-[color:var(--ink)]">
                        {pkg.packageName}
                      </h3>
                      <p className="mt-0.5 font-mono text-[10px] text-[color:var(--muted)]">{pkg.packageCode}</p>
                    </div>
                    <span className={statusBadgeClass(pkg.status)}>{pkg.status}</span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[color:var(--ink)]">
                        {pkg.remainingCredits} / {pkg.totalCredits} sessions left
                      </span>
                      <span className="text-[color:var(--muted)]">
                        {pkg.expiresAt
                          ? `Exp ${new Date(pkg.expiresAt).toLocaleDateString([], { month: "short", day: "numeric" })}`
                          : "No expiry"}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[color:var(--line-strong)]">
                      <div
                        className="h-full rounded-full bg-[color:var(--brand-deep)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Empty state or expanded available VIP plans / packages */}
        {!hasAnyPass && !hasAvailableOffers && (
          <div className="spa-surface-soft flex items-center gap-3 p-4 text-xs text-[color:var(--muted)]">
            <IconCrown className="h-5 w-5 shrink-0 text-[#8a6320]" />
            <span>No active memberships or session passes yet. Check back or ask reception about VIP privileges.</span>
          </div>
        )}

        {(showOffersByDefault || showOffers) && hasAvailableOffers && (
          <div className={hasAnyPass ? "border-t border-[color:var(--line)] pt-4" : ""}>
            {!hasAnyPass && (
              <p className="mb-3 text-xs text-[color:var(--muted)]">
                Unlock exclusive member savings, complimentary session credits, and priority booking:
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {(p.membershipPlans ?? []).slice(0, 2).map((plan) => (
                <div
                  key={plan.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[color:var(--champagne-line)] bg-[linear-gradient(155deg,#fffdf9_0%,#f6efe2_100%)] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="spa-badge spa-badge-gold">
                        <IconCrown className="h-3 w-3" /> {plan.billingCycle} VIP
                      </span>
                      {plan.discountPercent > 0 && (
                        <span className="text-[11px] font-bold text-[#1a6847]">
                          Save {plan.discountPercent}%
                        </span>
                      )}
                    </div>
                    <h3 className="spa-display mt-2 text-xl font-semibold text-[color:var(--ink)]">{plan.name}</h3>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[color:var(--muted)]">
                      {plan.description || `${plan.includedCreditsPerCycle} included sanctuary credits every cycle.`}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-[color:var(--champagne-line)] pt-3">
                    <span className="font-mono text-sm font-bold tabular-nums text-[color:var(--ink)]">
                      {fmtNaira(plan.price)}
                    </span>
                    {p.onAddToCart ? (
                      <button
                        type="button"
                        onClick={() => {
                          p.onAddToCart!({
                            type: "MEMBERSHIP",
                            id: plan.id,
                            name: plan.name,
                            unitPrice: plan.price,
                          });
                          p.onNavigate("SHOP");
                        }}
                        className="spa-button spa-button-ink spa-button-sm"
                      >
                        <IconPlus className="h-3.5 w-3.5" /> Join VIP
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => p.onNavigate("SHOP")}
                        className="spa-button spa-button-outline spa-button-sm"
                      >
                        View
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {(p.packages ?? []).slice(0, 2).map((pkg) => (
                <div
                  key={pkg.id}
                  className="spa-surface-soft flex flex-col justify-between gap-3 rounded-2xl p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="spa-badge spa-badge-soft">
                        <IconGift className="h-3 w-3" /> {pkg.totalCredits} Sessions
                      </span>
                      <span className="text-[11px] text-[color:var(--muted)]">{pkg.validityDays}d validity</span>
                    </div>
                    <h3 className="spa-display mt-2 text-xl font-semibold text-[color:var(--ink)]">{pkg.name}</h3>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[color:var(--muted)]">
                      {pkg.description || "Bundle your favorite rituals and redeem credits anytime."}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-[color:var(--line)] pt-3">
                    <span className="font-mono text-sm font-bold tabular-nums text-[color:var(--ink)]">
                      {fmtNaira(pkg.price)}
                    </span>
                    {p.onAddToCart ? (
                      <button
                        type="button"
                        onClick={() => {
                          p.onAddToCart!({
                            type: "PACKAGE",
                            id: pkg.id,
                            name: pkg.name,
                            unitPrice: pkg.price,
                          });
                          p.onNavigate("SHOP");
                        }}
                        className="spa-button spa-button-outline spa-button-sm"
                      >
                        <IconPlus className="h-3.5 w-3.5" /> Add Pass
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => p.onNavigate("SHOP")}
                        className="spa-button spa-button-outline spa-button-sm"
                      >
                        View
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ── 6. One-Tap Rebook Shelf ── */}
      {rebookItems.length > 0 && p.onRebookAppointment && (
        <section className="spa-surface space-y-3.5 p-5">
          <div>
            <span className="spa-eyebrow text-[color:var(--brand-text)]">Favorites</span>
            <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
              Rebook in one tap
            </h2>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {rebookItems.map((appt) => {
              const t = appt.treatments[0];
              if (!t) return null;
              return (
                <div
                  key={appt.id}
                  className="spa-surface-soft flex flex-col justify-between gap-3 rounded-2xl p-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[color:var(--ink)]">{t.name}</p>
                    <p className="mt-0.5 truncate text-[11px] text-[color:var(--muted)]">
                      {t.therapist ? `with ${t.therapist}` : "Any specialist"}
                    </p>
                    <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-[color:var(--brand-text)]">
                      {t.price > 0 ? fmtNaira(t.price) : "Custom pricing"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => p.onRebookAppointment!(appt)}
                    className="spa-button spa-button-ink spa-button-sm w-full"
                  >
                    <IconRefresh className="h-3.5 w-3.5" /> Rebook
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ── 7. Rewards Ledger & Earn/Redeem Guide ── */}
      {activeLoyalty?.isEnabled && loyaltyAccount && (
        <section className="spa-surface space-y-3.5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="spa-eyebrow text-[#7c5c22]">Coins Activity</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                Rewards Ledger
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowRules((v) => !v)}
              className="text-xs font-semibold text-[#7c5c22] hover:underline"
            >
              {showRules ? "Hide rules" : "How it works"}
            </button>
          </div>

          {showRules && (
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)]/70 p-3 text-center text-xs">
              <div>
                <p className="font-mono text-sm font-bold text-[color:var(--ink)]">
                  {activeLoyalty.earnPointsPerUnit} pts
                </p>
                <p className="mt-0.5 text-[10px] text-[#7c5c22]">
                  per {fmtNaira(activeLoyalty.earnCurrencyUnit)}
                </p>
              </div>
              <div>
                <p className="font-mono text-sm font-bold text-[color:var(--ink)]">
                  {activeLoyalty.minRedeemPoints} pts
                </p>
                <p className="mt-0.5 text-[10px] text-[#7c5c22]">Min. redeem</p>
              </div>
              <div>
                <p className="font-mono text-sm font-bold text-[color:var(--ink)]">
                  {activeLoyalty.maxRedeemPercentOfBill}%
                </p>
                <p className="mt-0.5 text-[10px] text-[#7c5c22]">Max bill cover</p>
              </div>
            </div>
          )}

          {visibleTx.length === 0 ? (
            <div className="spa-surface-soft p-4 text-center text-xs text-[color:var(--muted)]">
              Complete your first booking or order to start earning {activeLoyalty.programName} coins.
            </div>
          ) : (
            <div className="divide-y divide-[color:var(--line)]">
              {visibleTx.map((t) => {
                const earned = t.points >= 0;
                return (
                  <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[color:var(--ink)]">
                        {t.description || t.type.replace(/_/g, " ")}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[color:var(--muted)]">
                        {new Date(t.createdAt).toLocaleDateString([], { dateStyle: "medium" })} · Balance{" "}
                        {t.balanceAfter.toLocaleString()} pts
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums ${
                        earned ? "bg-[#e7f4ed] text-[#1a6847]" : "bg-[#fdecea] text-[#9e352e]"
                      }`}
                    >
                      {earned ? "+" : ""}
                      {t.points.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {(p.portalData.loyalty?.transactions?.length ?? 0) > 4 && (
            <button
              type="button"
              onClick={() => setShowAllTx((v) => !v)}
              className="spa-button spa-button-outline spa-button-sm w-full"
            >
              {showAllTx
                ? "Show less"
                : `View all ${p.portalData.loyalty!.transactions.length} transactions`}
            </button>
          )}
        </section>
      )}

      {/* ── 8. Recent Orders & Receipts ── */}
      {p.portalData.orders.length > 0 && (
        <section className="spa-surface space-y-3.5 p-5">
          <div>
            <span className="spa-eyebrow text-[color:var(--muted)]">Billing</span>
            <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
              Orders &amp; Receipts
            </h2>
          </div>
          <div className="space-y-2.5 text-xs">
            {visibleOrders.map((o) => (
              <div key={o.id} className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 p-3.5">
                <div className="min-w-0">
                  <div className="font-bold text-[color:var(--ink)]">Order #{o.orderNumber}</div>
                  <div className="mt-0.5 truncate text-[color:var(--muted)]">
                    {new Date(o.createdAt).toLocaleDateString([], { dateStyle: "medium" })} ·{" "}
                    {o.items.map((it) => `${it.name} ×${it.quantity}`).join(", ")}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono font-bold tabular-nums text-[color:var(--ink)]">
                    {fmtNaira(o.total)}
                  </div>
                  <span className={statusBadgeClass(o.paymentStatus)}>{o.paymentStatus}</span>
                </div>
              </div>
            ))}
          </div>
          {p.portalData.orders.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllOrders((v) => !v)}
              className="spa-button spa-button-outline spa-button-sm w-full"
            >
              {showAllOrders ? "Show fewer orders" : `View all ${p.portalData.orders.length} orders`}
            </button>
          )}
        </section>
      )}

      {/* ── 9. Saved Ritual Preferences (tactile chips + clean form) ── */}
      <section className="spa-surface p-5">
        <button
          type="button"
          onClick={() => setPrefsOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              <IconLeaf className="h-5 w-5" />
            </span>
            <div>
              <h2 className="spa-display text-2xl font-semibold leading-tight text-[color:var(--ink)]">
                Ritual Preferences
              </h2>
              <p className="mt-0.5 text-xs text-[color:var(--muted)]">
                {p.profileForm.massagePressure} pressure
                {p.profileForm.favoriteScent ? ` · ${p.profileForm.favoriteScent}` : ""}
                {p.profileForm.allergies ? ` · Allergy noted` : ""}
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-[color:var(--brand-text)]">
            {prefsOpen ? "Close" : "Edit"}
          </span>
        </button>

        {prefsOpen && (
          <form onSubmit={p.onSaveProfile} className="mt-4 space-y-4 border-t border-[color:var(--line)] pt-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="spa-label" htmlFor="prof-first">First name</label>
                <input
                  id="prof-first"
                  required
                  value={p.profileForm.firstName}
                  onChange={(e) => p.onProfileFormChange({ ...p.profileForm, firstName: e.target.value })}
                  className="spa-field"
                />
              </div>
              <div>
                <label className="spa-label" htmlFor="prof-last">Last name</label>
                <input
                  id="prof-last"
                  required
                  value={p.profileForm.lastName}
                  onChange={(e) => p.onProfileFormChange({ ...p.profileForm, lastName: e.target.value })}
                  className="spa-field"
                />
              </div>
            </div>

            <div>
              <label className="spa-label" htmlFor="prof-phone">Phone number</label>
              <input
                id="prof-phone"
                value={p.profileForm.phone}
                onChange={(e) => p.onProfileFormChange({ ...p.profileForm, phone: e.target.value })}
                className="spa-field"
              />
            </div>

            {/* Tactile Massage Pressure Selector */}
            <div>
              <p className="spa-label">Preferred massage pressure</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PRESSURE_OPTIONS.map((opt) => {
                  const active = p.profileForm.massagePressure === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => p.onProfileFormChange({ ...p.profileForm, massagePressure: opt.value })}
                      className={`rounded-2xl border p-2.5 text-left transition ${
                        active
                          ? "border-[color:var(--ink)] bg-[color:var(--ink)] text-white"
                          : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink)] hover:border-[color:var(--champagne)]"
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.label}</div>
                      <div className={`mt-0.5 text-[10px] ${active ? "text-white/75" : "text-[color:var(--muted)]"}`}>
                        {opt.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Favorite Aroma with Quick Chips */}
            <div className="space-y-2">
              <label className="spa-label" htmlFor="prof-scent">Favorite aroma / scent</label>
              <input
                id="prof-scent"
                value={p.profileForm.favoriteScent}
                onChange={(e) => p.onProfileFormChange({ ...p.profileForm, favoriteScent: e.target.value })}
                placeholder="Eucalyptus, lavender..."
                className="spa-field"
              />
              <div className="flex flex-wrap gap-1.5">
                {AROMA_SUGGESTIONS.map((scent) => {
                  const active = p.profileForm.favoriteScent.toLowerCase() === scent.toLowerCase();
                  return (
                    <button
                      key={scent}
                      type="button"
                      onClick={() => p.onProfileFormChange({ ...p.profileForm, favoriteScent: scent })}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                        active
                          ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                          : "border-[color:var(--line)] bg-white text-[color:var(--muted)] hover:text-[color:var(--ink)]"
                      }`}
                    >
                      {scent}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="spa-label" htmlFor="prof-allergy">Allergies / sensitivities</label>
              <input
                id="prof-allergy"
                value={p.profileForm.allergies}
                onChange={(e) => p.onProfileFormChange({ ...p.profileForm, allergies: e.target.value })}
                placeholder="Nut oils, fragrances, sensitive skin..."
                className="spa-field"
              />
            </div>

            <div>
              <label className="spa-label" htmlFor="prof-notes">Wellness notes</label>
              <textarea
                id="prof-notes"
                rows={2}
                value={p.profileForm.notes}
                onChange={(e) => p.onProfileFormChange({ ...p.profileForm, notes: e.target.value })}
                placeholder="Focus areas, room temperature, quiet session preference..."
                className="spa-field"
              />
            </div>

            {p.profileNotice && <p className="text-xs font-semibold text-[#1a6847]">{p.profileNotice}</p>}
            <button type="submit" disabled={p.profileSaving} className="spa-button spa-button-ink w-full sm:w-auto">
              {p.profileSaving ? "Saving..." : "Save ritual preferences"}
            </button>
          </form>
        )}
      </section>

      {/* ── Inline Reschedule Sheet ── */}
      {rescheduleTarget && (
        <div
          className="spa-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setRescheduleTarget(null)}
        >
          <div className="spa-sheet-panel space-y-4 p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Reschedule visit</span>
                <h2 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
                  {rescheduleTarget.treatments[0]?.name || rescheduleTarget.appointmentNumber}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                aria-label="Close reschedule sheet"
                className="spa-icon-button"
              >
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
              {rescheduling
                ? "Updating..."
                : chosenSlot
                  ? `Confirm ${chosenSlot.label}`
                  : "Select a new time"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
