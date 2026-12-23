"use client";

import React from "react";
import {
  fmtNaira,
  statusBadgeClass,
  type LoyaltyProgramPublic,
  type PortalData,
  type PortalTab,
} from "./types";
import {
  IconBell,
  IconCalendar,
  IconChevronRight,
  IconCrown,
  IconGift,
  IconLifeBuoy,
  IconLogout,
  IconMail,
  IconShield,
} from "./Icons";

type ProfileViewProps = {
  portalData: PortalData | null;
  loyaltyProgram: LoyaltyProgramPublic | null;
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

  if (!p.portalData?.authenticated) {
    return (
      <div className="mx-auto max-w-lg space-y-5 pb-4">
        <section className="spa-ink-panel p-6 sm:p-8">
          <div className="relative z-10">
            <span className="spa-eyebrow text-[#e5cfa4]">Member Sanctuary</span>
            <h1 className="spa-display mt-2 text-3xl font-semibold leading-tight text-white sm:text-4xl">
              Your wellness profile
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-white/75 sm:text-sm">
              Sign in or register with your email — no password needed. Access your bookings, loyalty points, packages, receipts and saved preferences.
            </p>
          </div>
        </section>

        <section className="spa-surface space-y-4 p-5 sm:p-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              <IconMail className="h-5 w-5" />
            </span>
            <div>
              <h2 className="spa-display text-2xl font-semibold leading-none text-[color:var(--ink)]">
                {p.otpSent ? "Enter verification code" : "Continue with email"}
              </h2>
              <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                {p.otpSent ? `We sent a 6-digit code to ${p.otpEmail}` : "We'll send a one-time 6-digit sign-in code."}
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
                placeholder="6-digit code"
                className="spa-field text-center font-mono text-xl tracking-[0.35em]"
                aria-label="6-digit verification code"
              />
              {p.otpDevHint && (
                <p className="rounded-xl bg-[color:var(--champagne-soft)] px-3 py-2 text-center text-[11px] font-medium text-[#7c5c22]">
                  Development code: <strong className="font-mono">{p.otpDevHint}</strong>
                </p>
              )}
              {p.authError && <p className="text-xs font-medium text-[#9e352e]">{p.authError}</p>}
              <button type="submit" disabled={p.authBusy || p.otpCode.length !== 6} className="spa-button spa-button-ink w-full">
                {p.authBusy ? "Verifying..." : "Verify & sign in"}
              </button>
              <button type="button" onClick={p.onResetOtp} className="spa-button spa-button-outline spa-button-sm w-full">
                Use a different email
              </button>
            </form>
          )}

          <p className="flex items-start gap-1.5 text-[11px] text-[color:var(--muted)]">
            <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Passwordless sign-in keeps your booking history and preferences safe.
          </p>
        </section>

        {/* Quick support shortcut */}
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
              <div className="text-xs text-[color:var(--muted)]">Contact Spa reception or open a support ticket</div>
            </div>
          </div>
          <IconChevronRight className="h-4 w-4 text-[color:var(--muted)]" />
        </button>
      </div>
    );
  }

  const fullName =
    `${p.portalData.guest?.firstName || ""} ${p.portalData.guest?.lastName || ""}`.trim() || p.portalData.email;
  const initials = fullName
    .split(/\s+/)
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="space-y-5 pb-4">
      {/* Identity card */}
      <section className="spa-ink-panel p-5 sm:p-7">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-white/15 text-lg font-bold text-white">
              {initials}
            </span>
            <div>
              <span className="spa-eyebrow text-[#e5cfa4]">
                {p.portalData.guest?.isVip ? `VIP · ${p.portalData.guest.vipLevel || "Member"}` : "Wellness Member"}
              </span>
              <h1 className="spa-display text-3xl font-semibold leading-tight text-white">{fullName}</h1>
              <p className="text-xs text-white/75">{p.portalData.email}</p>
            </div>
          </div>
          <button type="button" onClick={p.onLogout} className="spa-button spa-button-ghost-light spa-button-sm">
            <IconLogout className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </section>

      {/* Quick actions row */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
        <button type="button" onClick={() => p.onNavigate("BOOKINGS")} className="spa-surface flex flex-col items-center p-3.5 text-center">
          <IconCalendar className="h-5 w-5 text-[color:var(--brand-text)]" />
          <span className="mt-1.5 text-xs font-bold text-[color:var(--ink)]">Bookings</span>
          <span className="text-[10px] text-[color:var(--muted)]">{p.portalData.appointments.length} total</span>
        </button>
        <button type="button" onClick={p.onOpenNotifications} className="spa-surface flex flex-col items-center p-3.5 text-center">
          <IconBell className="h-5 w-5 text-[#7c5c22]" />
          <span className="mt-1.5 text-xs font-bold text-[color:var(--ink)]">Alerts</span>
          <span className="text-[10px] text-[color:var(--muted)]">{p.portalData.notifications?.length ?? 0} updates</span>
        </button>
        <button type="button" onClick={() => p.onNavigate("SUPPORT")} className="spa-surface flex flex-col items-center p-3.5 text-center">
          <IconLifeBuoy className="h-5 w-5 text-[color:var(--ink-2)]" />
          <span className="mt-1.5 text-xs font-bold text-[color:var(--ink)]">Support</span>
          <span className="text-[10px] text-[color:var(--muted)]">Get help</span>
        </button>
      </div>

      {/* Loyalty wallet */}
      {activeLoyalty?.isEnabled && p.portalData.loyalty?.account && (
        <section className="spa-surface bg-[linear-gradient(150deg,#fffdf9_0%,#f5ecdc_100%)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="spa-eyebrow text-[#7c5c22]">
                <IconCrown className="h-3.5 w-3.5" /> {activeLoyalty.programName}
              </span>
              <div className="spa-display mt-1 text-4xl font-semibold text-[color:var(--ink)]">
                {p.portalData.loyalty.account.pointsBalance.toLocaleString()} pts
              </div>
              <p className="text-xs text-[color:var(--muted)]">
                Worth {fmtNaira(p.portalData.loyalty.account.nairaValue)} · {p.portalData.loyalty.account.tierName} tier ({p.portalData.loyalty.account.multiplier}x earn)
              </p>
            </div>
            {p.portalData.loyalty.account.nextTier && (
              <span className="spa-badge spa-badge-gold">
                {p.portalData.loyalty.account.pointsToNextTier.toLocaleString()} pts to {p.portalData.loyalty.account.nextTier}
              </span>
            )}
          </div>
          {p.portalData.loyalty.transactions.length > 0 && (
            <div className="mt-4 space-y-1.5 border-t border-[color:var(--champagne-line)] pt-3 text-xs">
              {p.portalData.loyalty.transactions.slice(0, 4).map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-[color:var(--ink-2)]">{t.description || t.type}</span>
                  <span className={`font-bold tabular-nums ${t.points >= 0 ? "text-[#1a6847]" : "text-[#9e352e]"}`}>
                    {t.points >= 0 ? "+" : ""}{t.points.toLocaleString()} pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Memberships & Packages */}
      {(p.portalData.memberships.length > 0 || p.portalData.packages.length > 0) && (
        <section className="spa-surface space-y-3 p-5">
          <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Memberships &amp; Passes</h2>
          <div className="space-y-2.5 text-xs">
            {p.portalData.memberships.map((m) => (
              <div key={m.id} className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 p-3.5">
                <div>
                  <div className="flex items-center gap-2 font-bold text-[color:var(--ink)]">
                    <IconCrown className="h-3.5 w-3.5 text-[#8a6320]" /> {m.planName}
                  </div>
                  <div className="mt-0.5 text-[color:var(--muted)]">
                    {m.membershipNumber} · Valid until {new Date(m.endDate).toLocaleDateString()}
                  </div>
                </div>
                <span className="spa-badge spa-badge-gold">
                  {m.remainingCycleCredits}/{m.totalCycleCredits} credits
                </span>
              </div>
            ))}
            {p.portalData.packages.map((pkg) => (
              <div key={pkg.id} className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 p-3.5">
                <div>
                  <div className="flex items-center gap-2 font-bold text-[color:var(--ink)]">
                    <IconGift className="h-3.5 w-3.5 text-[color:var(--brand-text)]" /> {pkg.packageName}
                  </div>
                  <div className="mt-0.5 font-mono text-[color:var(--muted)]">{pkg.packageCode}</div>
                </div>
                <span className="spa-badge spa-badge-soft">
                  {pkg.remainingCredits}/{pkg.totalCredits} left
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Orders */}
      {p.portalData.orders.length > 0 && (
        <section className="spa-surface space-y-3 p-5">
          <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Recent orders</h2>
          <div className="space-y-2.5 text-xs">
            {p.portalData.orders.slice(0, 6).map((o) => (
              <div key={o.id} className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 p-3.5">
                <div>
                  <div className="font-bold text-[color:var(--ink)]">Order #{o.orderNumber}</div>
                  <div className="mt-0.5 text-[color:var(--muted)]">
                    {new Date(o.createdAt).toLocaleDateString([], { dateStyle: "medium" })} ·{" "}
                    {o.items.map((it) => `${it.name} ×${it.quantity}`).join(", ")}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(o.total)}</div>
                  <span className={statusBadgeClass(o.paymentStatus)}>{o.paymentStatus}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Profile & wellness preferences form */}
      <form onSubmit={p.onSaveProfile} className="spa-surface space-y-3.5 p-5">
        <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Personal preferences</h2>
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
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="spa-label" htmlFor="prof-phone">Phone number</label>
            <input
              id="prof-phone"
              value={p.profileForm.phone}
              onChange={(e) => p.onProfileFormChange({ ...p.profileForm, phone: e.target.value })}
              className="spa-field"
            />
          </div>
          <div>
            <label className="spa-label" htmlFor="prof-pressure">Massage pressure</label>
            <select
              id="prof-pressure"
              value={p.profileForm.massagePressure}
              onChange={(e) =>
                p.onProfileFormChange({
                  ...p.profileForm,
                  massagePressure: e.target.value as "LIGHT" | "MEDIUM" | "FIRM" | "DEEP",
                })
              }
              className="spa-field spa-field-select"
            >
              <option value="LIGHT">Light</option>
              <option value="MEDIUM">Medium</option>
              <option value="FIRM">Firm</option>
              <option value="DEEP">Deep Tissue</option>
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="spa-label" htmlFor="prof-scent">Favorite aroma / scent</label>
            <input
              id="prof-scent"
              value={p.profileForm.favoriteScent}
              onChange={(e) => p.onProfileFormChange({ ...p.profileForm, favoriteScent: e.target.value })}
              placeholder="Eucalyptus, lavender..."
              className="spa-field"
            />
          </div>
          <div>
            <label className="spa-label" htmlFor="prof-allergy">Allergies / sensitivities</label>
            <input
              id="prof-allergy"
              value={p.profileForm.allergies}
              onChange={(e) => p.onProfileFormChange({ ...p.profileForm, allergies: e.target.value })}
              placeholder="None"
              className="spa-field"
            />
          </div>
        </div>
        <div>
          <label className="spa-label" htmlFor="prof-notes">Wellness notes</label>
          <textarea
            id="prof-notes"
            rows={2}
            value={p.profileForm.notes}
            onChange={(e) => p.onProfileFormChange({ ...p.profileForm, notes: e.target.value })}
            placeholder="Share anything that helps us personalize your visit"
            className="spa-field"
          />
        </div>
        {p.profileNotice && (
          <p className="text-xs font-semibold text-[#1a6847]">{p.profileNotice}</p>
        )}
        <button type="submit" disabled={p.profileSaving} className="spa-button spa-button-ink w-full sm:w-auto">
          {p.profileSaving ? "Saving..." : "Save preferences"}
        </button>
      </form>
    </div>
  );
}
