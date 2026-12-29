"use client";

import React from "react";
import Link from "next/link";
import { extractSpaMobileDispatchConfig } from "@hotel-pms/types";
import { SpaPortalShell } from "./SpaPortalShell";
import {
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconShield,
  IconSparkle,
  IconStar,
  IconUser,
} from "./Icons";
import { spaPortalHref, type SpaInfo } from "./types";

type ApplyIntroClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
};

const STEPS = [
  {
    step: "01",
    title: "Submit Your Application",
    desc: "Fill out your profile, choose your preferred city zones, upload 2–5 clear photos, and attach a valid government ID (takes ~5 minutes).",
  },
  {
    step: "02",
    title: "Verification & Admin Review",
    desc: "Our team verifies your identity, background consent, and experience to keep both clients and specialists protected.",
  },
  {
    step: "03",
    title: "Activate Account & Pick Services",
    desc: "Once approved, we email you a secure password-setup link. Log in to choose the exact services you perform and link your payout method.",
  },
  {
    step: "04",
    title: "Accept Bookings & Get Paid",
    desc: "Receive prepaid bookings strictly within your chosen zones. Complete sessions, get client confirmation, and receive payouts on your schedule.",
  },
];

const CHECKLIST = [
  "Valid government-issued ID (National ID / NIN, Passport, or Driver's License)",
  "2 to 5 clear, professional photos of yourself",
  "Active phone / WhatsApp number & email address",
  "Emergency contact name & phone number",
  "Optional certification or portfolio link",
  "Bank account details (linked after approval for automatic payouts)",
];

export function ApplyIntroClient({
  slug,
  locationCode,
  spa,
  locations,
}: ApplyIntroClientProps) {
  const mobileConfig = extractSpaMobileDispatchConfig(spa.deliveryFeeConfig);
  const travelPassThrough = Math.min(
    100,
    Math.max(0, Number(mobileConfig.travelFeePassThroughPercent ?? 100)),
  );
  const formHref = spaPortalHref(slug, "/apply/form", { location: locationCode });
  const homeHref = spaPortalHref(slug, "", { location: locationCode });

  const benefits = [
    {
      icon: IconStar,
      title: "Earn Strong Commission + Travel Fee",
      desc:
        travelPassThrough > 0
          ? `Earn commission on every completed treatment plus ${travelPassThrough}% of the zone travel fee to cover your round-trip transport.`
          : "Earn a competitive commission on every completed treatment directly through the platform.",
    },
    {
      icon: IconCalendar,
      title: "Daily, Weekly, or Monthly Payouts",
      desc: "Choose the payout schedule that fits your lifestyle. Verified bank accounts receive automated transfers; other methods are paid manually by admin.",
    },
    {
      icon: IconShield,
      title: "Prepaid & Safety-First Bookings",
      desc: "Every mobile session is paid online before dispatch. Optional arrival PIN verification and emergency contact records help keep you safe.",
    },
    {
      icon: IconUser,
      title: "Work Only in Your Chosen Zones",
      desc: "Pick the city zones you cover so you never get assigned an interstate or unreasonably distant booking.",
    },
    {
      icon: IconSparkle,
      title: "Choose Your Exact Services",
      desc: "From massage and facials to barber cuts, nails, hair, and beauty — pick the exact service items you specialize in from your dashboard.",
    },
    {
      icon: IconCheck,
      title: "Showcase Your 5-Photo Profile",
      desc: "Build client trust with up to 5 approved profile photos, ratings, specialties, and direct online bookings.",
    },
  ];

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="HOME"
      pageEyebrow="Careers & Partners"
      pageTitle="Become a Specialist"
      backHref={homeHref}
      hideFab
      portalData={null}
      cart={[]}
    >
      <div className="mx-auto max-w-4xl space-y-6 pb-10">
        {/* Hero Card */}
        <section className="spa-surface relative overflow-hidden p-6 sm:p-9">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[color:var(--champagne-soft)] opacity-70 blur-3xl"
          />
          <div className="relative max-w-2xl space-y-4">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#7c5c22]">
              <IconSparkle className="h-3 w-3" /> Mobile Specialist Network
            </span>
            <h1 className="spa-display text-3xl font-semibold leading-tight text-[color:var(--ink)] sm:text-4xl">
              Partner with {spa.name}
            </h1>
            <p className="text-sm leading-relaxed text-[color:var(--muted)] sm:text-base">
              Join our vetted network of massage therapists, barbers, nail technicians, hair stylists, and beauty specialists. Serve prepaid clients in your own city zones and get paid reliably on your preferred schedule.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href={formHref}
                className="inline-flex items-center gap-2 rounded-full bg-[color:var(--brand)] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110"
              >
                Start Application <IconChevronRight className="h-4 w-4" />
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--line)] bg-white px-5 py-3 text-xs font-semibold text-[color:var(--ink)] transition hover:border-[color:var(--champagne)]"
              >
                See How It Works
              </a>
            </div>
          </div>
        </section>

        {/* Commission & Payout Highlights */}
        <section className="grid gap-3 sm:grid-cols-3">
          <div className="spa-surface p-5">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
              Service Commission
            </div>
            <div className="spa-display mt-1.5 text-2xl font-semibold text-[color:var(--ink)]">
              Competitive Split
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
              Your exact commission rate is confirmed by admin upon approval based on your specialty and experience.
            </p>
          </div>
          <div className="spa-surface p-5">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
              Travel Fee Reimbursement
            </div>
            <div className="spa-display mt-1.5 text-2xl font-semibold text-[color:var(--brand-text)]">
              {travelPassThrough}%
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
              Of the client&apos;s city zone travel fee goes toward your round-trip transport separately from your service commission.
            </p>
          </div>
          <div className="spa-surface p-5">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--muted)]">
              Payout Schedule
            </div>
            <div className="spa-display mt-1.5 text-2xl font-semibold text-[color:var(--ink)]">
              Daily · Weekly · Monthly
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
              Released once the client confirms completion. Bank transfer, mobile money, crypto, or cash supported.
            </p>
          </div>
        </section>

        {/* Benefits Grid */}
        <section className="space-y-3">
          <div className="px-1">
            <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
              Why Specialists Love Working With Us
            </h2>
            <p className="mt-0.5 text-xs text-[color:var(--muted)]">
              Built for independent mobile professionals who want steady bookings without the guesswork.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {benefits.map((b) => {
              const Icon = b.icon;
              return (
                <div key={b.title} className="spa-surface flex flex-col gap-2.5 p-5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] text-[color:var(--brand-text)]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-bold text-[color:var(--ink)]">{b.title}</h3>
                  <p className="text-xs leading-relaxed text-[color:var(--muted)]">{b.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="spa-surface space-y-5 p-6 sm:p-7">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[color:var(--brand-text)]">
              Simple 4-Step Flow
            </span>
            <h2 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
              How It Works From Application to Payout
            </h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {STEPS.map((item) => (
              <div
                key={item.step}
                className="flex items-start gap-3.5 rounded-2xl border border-[color:var(--line)] bg-[color:var(--bg)] p-4"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[color:var(--brand)] text-xs font-bold text-white">
                  {item.step}
                </span>
                <div>
                  <h3 className="text-sm font-bold text-[color:var(--ink)]">{item.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Checklist */}
        <section className="spa-surface space-y-4 p-6 sm:p-7">
          <div>
            <h2 className="spa-display text-xl font-semibold text-[color:var(--ink)]">
              What You&apos;ll Need to Apply
            </h2>
            <p className="mt-0.5 text-xs text-[color:var(--muted)]">
              Have these ready before clicking Start Application — the form takes about 5 minutes.
            </p>
          </div>
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {CHECKLIST.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 text-xs leading-relaxed text-[color:var(--ink-soft)]"
              >
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                  <IconCheck className="h-2.5 w-2.5" />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-[color:var(--muted)]">
            Your government ID and residential address are stored securely and only used for internal verification — never displayed to clients.
          </p>
        </section>

        {/* Bottom CTA */}
        <section className="spa-surface flex flex-col items-start justify-between gap-4 border-[color:var(--champagne-line)] bg-[linear-gradient(135deg,#f6efe2_0%,#fffdf9_100%)] p-6 sm:flex-row sm:items-center sm:p-7">
          <div>
            <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
              Ready to join {spa.name}?
            </h2>
            <p className="mt-1 text-xs text-[color:var(--muted)]">
              Start your application now and our team will review your profile promptly.
            </p>
          </div>
          <Link
            href={formHref}
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[color:var(--brand)] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110"
          >
            Start Application <IconChevronRight className="h-4 w-4" />
          </Link>
        </section>
      </div>
    </SpaPortalShell>
  );
}
