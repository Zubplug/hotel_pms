"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  SPA_ASSETS,
  fmtNaira,
  spaPortalHref,
  type MembershipPlanItem,
  type PackageItem,
  type SpaInfo,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import {
  IconCheck,
  IconChevronRight,
  IconCrown,
  IconGift,
  IconPlus,
  IconShield,
  IconSparkle,
} from "./Icons";

type PackagesPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  packages: PackageItem[];
  membershipPlans: MembershipPlanItem[];
};

const PACKAGE_FILTERS = [
  { key: "ALL", label: "All Offers" },
  { key: "MEMBERSHIPS", label: "VIP Memberships" },
  { key: "COUPLES", label: "Couples" },
  { key: "SESSION_BUNDLE", label: "Spa & Wellness Bundles" },
  { key: "FAMILY", label: "Family & Group" },
  { key: "CORPORATE", label: "Corporate" },
] as const;

type FilterKey = (typeof PACKAGE_FILTERS)[number]["key"];

const PACKAGE_TYPE_LABEL: Record<string, string> = {
  SESSION_BUNDLE: "Wellness Bundle",
  COUPLES: "Couples Retreat",
  FAMILY: "Family Package",
  CORPORATE: "Corporate Wellness",
};

const TERMS = [
  "Prepaid packages and VIP memberships are issued instantly after confirmed online payment as digital codes linked to your email and phone number.",
  "Package credits remain valid for the duration stated on each offer from the date of purchase and can be redeemed across eligible services.",
  "Membership billing cycles renew according to your selected plan term; unused cycle credits follow your spa branch's rollover policy.",
  "Appointments booked with package or membership credits can be rescheduled up to 2 hours before start time through My Bookings.",
];

export function PackagesPageClient({
  slug,
  locationCode,
  spa,
  locations,
  packages,
  membershipPlans,
}: PackagesPageClientProps) {
  const router = useRouter();
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [termsOpen, setTermsOpen] = useState(false);

  const visiblePackages = useMemo(() => {
    if (filter === "MEMBERSHIPS") return [];
    if (filter === "ALL") return packages;
    return packages.filter((p) => p.packageType.toUpperCase() === filter);
  }, [packages, filter]);

  const visibleMemberships = useMemo(() => {
    if (filter !== "ALL" && filter !== "MEMBERSHIPS") return [];
    return membershipPlans;
  }, [membershipPlans, filter]);

  const handleBuyNow = (line: { type: "PACKAGE" | "MEMBERSHIP"; id: string; name: string; unitPrice: number }) => {
    addToCart(line);
    router.push(spaPortalHref(slug, "/products", { location: locationCode, view: "checkout" }));
  };

  const qtyOf = (type: "PACKAGE" | "MEMBERSHIP", id: string) =>
    cart.find((c) => c.type === type && c.id === id)?.quantity ?? 0;

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="PACKAGES"
      theme="vip"
      pageEyebrow="Privileges & Club"
      pageTitle="Packages & VIP"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-4 sm:space-y-8">
        {/* ── Imperial VIP Lounge Hero ─────────────────────────────── */}
        <section className="spa-rise relative overflow-hidden rounded-[28px] shadow-[0_28px_60px_-28px_rgba(16,32,26,0.58)]">
          <img
            src={SPA_ASSETS.bannerVip}
            alt={`${spa.name} VIP Wellness Lounge`}
            className="absolute inset-0 h-full w-full object-cover"
            loading="eager"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#101e18]/92 via-[#101e18]/58 to-[#101e18]/18"
          />
          <div className="relative flex min-h-[250px] flex-col justify-end p-5 sm:min-h-[300px] sm:p-8 lg:p-10">
            <span className="spa-badge mb-3 w-fit border-[#e6cfa2]/40 bg-white/12 text-[#f0dab0] backdrop-blur">
              <IconCrown className="h-3 w-3" /> Exclusive Memberships &amp; Bundles
            </span>
            <h1 className="spa-display max-w-xl text-[2rem] font-semibold leading-[1.04] text-[#fffdf9] sm:text-5xl">
              Wellness, elevated into privilege.
            </h1>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-white/85 sm:text-sm">
              Save on recurring rituals with VIP memberships, shareable spa bundles, couples escapes, and curated seasonal packages.
            </p>
          </div>
        </section>

        {/* ── Filter Pills ─────────────────────────────────────────── */}
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {PACKAGE_FILTERS.map((f) => {
            let count = 0;
            if (f.key === "ALL") count = packages.length + membershipPlans.length;
            else if (f.key === "MEMBERSHIPS") count = membershipPlans.length;
            else count = packages.filter((p) => p.packageType.toUpperCase() === f.key).length;
            if (f.key !== "ALL" && count === 0) return null;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`spa-pill ${filter === f.key ? "spa-pill-active" : ""}`}
              >
                {f.label}
                {count > 0 && <span className="text-[10px] opacity-70">({count})</span>}
              </button>
            );
          })}
        </div>

        {/* ── Empty State ──────────────────────────────────────────── */}
        {visiblePackages.length === 0 && visibleMemberships.length === 0 && (
          <section className="spa-surface flex flex-col items-center p-10 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--champagne-soft)] text-[color:var(--champagne)]">
              <IconCrown className="h-6 w-6" />
            </span>
            <h2 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
              No active packages or memberships
            </h2>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-[color:var(--muted)]">
              We&apos;re curating new seasonal offers and VIP privileges. Explore individual treatments or contact reception for bespoke group bookings.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link
                href={spaPortalHref(slug, "/treatments", { location: locationCode })}
                className="spa-button spa-button-ink spa-button-sm"
              >
                Browse treatments
              </Link>
              <Link
                href={spaPortalHref(slug, "/support", { location: locationCode })}
                className="spa-button spa-button-outline spa-button-sm"
              >
                Inquire with reception
              </Link>
            </div>
          </section>
        )}

        {/* ── VIP Memberships (Black & Gold Card Showcase) ─────────── */}
        {visibleMemberships.length > 0 && (
          <section className="space-y-4">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Inner Circle</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)] sm:text-3xl">
                VIP Memberships
              </h2>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {visibleMemberships.map((plan) => {
                const inBag = qtyOf("MEMBERSHIP", plan.id);
                return (
                  <article
                    key={plan.id}
                    className="spa-ink-panel flex flex-col justify-between gap-5 p-6"
                  >
                    <div className="relative z-10 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="spa-badge border-[#e6cfa2]/40 bg-[#e6cfa2]/15 text-[#f0dab0]">
                          <IconCrown className="h-3 w-3" /> {plan.billingCycle}
                        </span>
                        {plan.discountPercent > 0 && (
                          <span className="text-xs font-bold text-[#e6cfa2]">
                            {plan.discountPercent}% Member Savings
                          </span>
                        )}
                      </div>
                      <h3 className="spa-display text-3xl font-semibold leading-tight text-white">
                        {plan.name}
                      </h3>
                      {plan.description && (
                        <p className="text-xs leading-relaxed text-white/75">{plan.description}</p>
                      )}

                      <ul className="space-y-1.5 border-t border-white/12 pt-3 text-xs text-white/85">
                        <li className="flex items-center gap-2">
                          <IconCheck className="h-3.5 w-3.5 shrink-0 text-[#e6cfa2]" />
                          {plan.includedCreditsPerCycle} included treatment credit
                          {plan.includedCreditsPerCycle === 1 ? "" : "s"} per{" "}
                          {plan.billingCycle.toLowerCase()}
                        </li>
                        {plan.discountPercent > 0 && (
                          <li className="flex items-center gap-2">
                            <IconCheck className="h-3.5 w-3.5 shrink-0 text-[#e6cfa2]" />
                            {plan.discountPercent}% off additional eligible services
                          </li>
                        )}
                        {plan.eligibleServiceTypes && plan.eligibleServiceTypes.length > 0 && (
                          <li className="flex items-start gap-2">
                            <IconCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#e6cfa2]" />
                            <span>
                              Applies to:{" "}
                              {plan.eligibleServiceTypes
                                .slice(0, 4)
                                .map((t) => t.replace(/_/g, " ").toLowerCase())
                                .join(", ")}
                            </span>
                          </li>
                        )}
                      </ul>
                    </div>

                    <div className="relative z-10 space-y-3 border-t border-white/12 pt-4">
                      <div>
                        <span className="text-2xl font-bold tabular-nums text-white">
                          {fmtNaira(plan.price)}
                        </span>
                        <span className="text-xs text-white/65">
                          {" "}
                          / {plan.billingCycle.toLowerCase()}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            addToCart({
                              type: "MEMBERSHIP",
                              id: plan.id,
                              name: plan.name,
                              unitPrice: plan.price,
                            })
                          }
                          className="spa-button spa-button-ghost-light spa-button-sm flex-1"
                        >
                          <IconPlus className="h-3.5 w-3.5" />
                          {inBag > 0 ? `In bag (${inBag})` : "Add to bag"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleBuyNow({
                              type: "MEMBERSHIP",
                              id: plan.id,
                              name: plan.name,
                              unitPrice: plan.price,
                            })
                          }
                          className="spa-button spa-button-light spa-button-sm flex-1"
                        >
                          Join now <IconChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Prepaid Spa, Couples & Wellness Packages ─────────────── */}
        {visiblePackages.length > 0 && (
          <section className="space-y-4">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Curated Bundles</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)] sm:text-3xl">
                Spa &amp; wellness packages
              </h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visiblePackages.map((pkg) => {
                const inBag = qtyOf("PACKAGE", pkg.id);
                const includedList = (pkg.eligibleItems ?? [])
                  .map((it) => it.serviceName || it.department || it.serviceType)
                  .filter((x): x is string => Boolean(x));
                if (includedList.length === 0 && pkg.eligibleServiceName) {
                  includedList.push(pkg.eligibleServiceName);
                }

                return (
                  <article
                    key={pkg.id}
                    className="spa-surface flex flex-col overflow-hidden bg-[linear-gradient(165deg,#ffffff_0%,#f9f2e4_100%)]"
                  >
                    <div className="relative h-36 w-full overflow-hidden bg-[#efe8da]">
                      <img
                        src={SPA_ASSETS.packages}
                        alt={pkg.name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
                      <span className="absolute left-3 top-3 spa-badge spa-badge-gold">
                        <IconGift className="h-3 w-3" />{" "}
                        {PACKAGE_TYPE_LABEL[pkg.packageType.toUpperCase()] || "Package"}
                      </span>
                      {pkg.isShareable && (
                        <span className="absolute right-3 top-3 rounded-full bg-white/92 px-2.5 py-0.5 text-[10px] font-semibold text-[color:var(--ink)]">
                          Shareable
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col p-5">
                      <h3 className="spa-display text-2xl font-semibold leading-tight text-[color:var(--ink)]">
                        {pkg.name}
                      </h3>
                      <p className="mt-1 text-xs font-semibold text-[color:var(--brand-text)]">
                        {pkg.totalCredits} session{pkg.totalCredits === 1 ? "" : "s"} · Valid{" "}
                        {pkg.validityDays} days
                      </p>
                      {pkg.description && (
                        <p className="mt-2 text-xs leading-relaxed text-[color:var(--muted)]">
                          {pkg.description}
                        </p>
                      )}

                      {includedList.length > 0 && (
                        <div className="mt-3 space-y-1 border-t border-[color:var(--line)] pt-3">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--muted)]">
                            Includes
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {Array.from(new Set(includedList))
                              .slice(0, 4)
                              .map((name) => (
                                <span key={name} className="spa-badge spa-badge-soft">
                                  <IconSparkle className="h-2.5 w-2.5" /> {name}
                                </span>
                              ))}
                          </div>
                        </div>
                      )}

                      <div className="mt-auto space-y-3 border-t border-[color:var(--line)] pt-4 mt-4">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xl font-bold tabular-nums text-[color:var(--ink)]">
                            {fmtNaira(pkg.price)}
                          </span>
                          {pkg.totalCredits > 1 && (
                            <span className="text-[11px] text-[color:var(--muted)]">
                              {fmtNaira(pkg.price / pkg.totalCredits)} / credit
                            </span>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              addToCart({
                                type: "PACKAGE",
                                id: pkg.id,
                                name: pkg.name,
                                unitPrice: pkg.price,
                              })
                            }
                            className="spa-button spa-button-outline spa-button-sm flex-1"
                          >
                            <IconPlus className="h-3.5 w-3.5" />
                            {inBag > 0 ? `(${inBag})` : "Add"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleBuyNow({
                                type: "PACKAGE",
                                id: pkg.id,
                                name: pkg.name,
                                unitPrice: pkg.price,
                              })
                            }
                            className="spa-button spa-button-ink spa-button-sm flex-1"
                          >
                            Purchase
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Terms & Conditions ───────────────────────────────────── */}
        <section className="spa-surface p-5">
          <button
            type="button"
            onClick={() => setTermsOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-2.5">
              <IconShield className="h-4.5 w-4.5 text-[color:var(--champagne)]" />
              <span className="text-sm font-bold text-[color:var(--ink)]">
                Terms, validity &amp; redemption policy
              </span>
            </div>
            <span className="text-lg text-[color:var(--muted)]">{termsOpen ? "−" : "+"}</span>
          </button>
          {termsOpen && (
            <ul className="mt-3.5 space-y-2 border-t border-[color:var(--line)] pt-3.5 text-xs leading-relaxed text-[color:var(--muted)]">
              {TERMS.map((t) => (
                <li key={t} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--champagne)]" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </SpaPortalShell>
  );
}
