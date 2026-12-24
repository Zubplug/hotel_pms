"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  SPA_ASSETS,
  extractTherapistExperience,
  fmtNaira,
  formatWorkingDaysSummary,
  getQualifiedSpecialists,
  getTherapistRateInfo,
  isBarberService,
  spaPortalHref,
  type ServiceItem,
  type SpaInfo,
  type TherapistItem,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { SpecialistAvatar, SpecialistProfileModal } from "./SpecialistCard";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import {
  IconCalendar,
  IconChevronRight,
  IconClock,
  IconScissors,
  IconStar,
} from "./Icons";

type BarberPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
};

const GROOMING_CATEGORIES = [
  { key: "ALL", label: "All Grooming" },
  { key: "HAIRCUTS", label: "Haircuts" },
  { key: "BEARD_TRIM", label: "Beard Trimming" },
  { key: "BEARD_SCULPT", label: "Beard Sculpting" },
  { key: "HAIR_WASH", label: "Hair Washing" },
  { key: "PACKAGES", label: "Grooming Packages" },
  { key: "OTHER", label: "Other Services" },
] as const;

type GroomingKey = (typeof GROOMING_CATEGORIES)[number]["key"];

function classifyGrooming(service: ServiceItem): GroomingKey {
  const hay = `${service.name} ${service.categoryName} ${service.description || ""}`.toLowerCase();
  if (hay.includes("package") || hay.includes("combo") || hay.includes("signature ritual") || hay.includes("executive")) {
    return "PACKAGES";
  }
  if (hay.includes("sculpt") || hay.includes("shave") || hay.includes("razor") || hay.includes("lineup") || hay.includes("hot towel")) {
    return "BEARD_SCULPT";
  }
  if (hay.includes("beard") || hay.includes("trim")) {
    return "BEARD_TRIM";
  }
  if (hay.includes("wash") || hay.includes("shampoo") || hay.includes("scalp") || hay.includes("conditioning")) {
    return "HAIR_WASH";
  }
  if (hay.includes("cut") || hay.includes("fade") || hay.includes("taper") || hay.includes("crop") || hay.includes("hair")) {
    return "HAIRCUTS";
  }
  return "OTHER";
}

export function BarberPageClient({
  slug,
  locationCode,
  spa,
  locations,
  services,
  therapists,
}: BarberPageClientProps) {
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const router = useRouter();
  const [category, setCategory] = useState<GroomingKey>("ALL");
  const [selectedBarberId, setSelectedBarberId] = useState<string>("");
  const [profileBarber, setProfileBarber] = useState<TherapistItem | null>(null);

  const barberServices = useMemo(
    () => services.filter((s) => !s.isConsultation && isBarberService(s)),
    [services],
  );

  const barbers = useMemo(() => {
    const ids = new Set(barberServices.map((s) => s.id));
    return therapists.filter((t) => {
      if (!t.qualifiedServiceIds || t.qualifiedServiceIds.length === 0) return true;
      return t.qualifiedServiceIds.some((id) => ids.has(id));
    });
  }, [therapists, barberServices]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: barberServices.length };
    for (const s of barberServices) {
      const k = classifyGrooming(s);
      map[k] = (map[k] ?? 0) + 1;
    }
    return map;
  }, [barberServices]);

  const filtered = useMemo(() => {
    return barberServices.filter((s) => {
      if (category !== "ALL" && classifyGrooming(s) !== category) return false;
      if (selectedBarberId) {
        const qual = getQualifiedSpecialists(s, therapists);
        if (!qual.some((t) => t.id === selectedBarberId)) return false;
      }
      return true;
    });
  }, [barberServices, category, selectedBarberId, therapists]);

  const activeBarber = barbers.find((b) => b.id === selectedBarberId) ?? null;

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="BARBER"
      theme="barber"
      pageEyebrow="The Grooming Lounge"
      pageTitle="Barber Services"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-4 sm:space-y-8">
        {/* ── Masculine Dark Walnut & Brass Lounge Hero ────────────── */}
        <section className="spa-rise relative overflow-hidden rounded-[28px] border border-[color:var(--line)] shadow-[0_28px_64px_-28px_rgba(0,0,0,0.8)]">
          <img
            src={SPA_ASSETS.bannerBarber}
            alt={`${spa.name} Grooming Lounge`}
            className="absolute inset-0 h-full w-full object-cover"
            loading="eager"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#120d09]/95 via-[#120d09]/62 to-[#120d09]/25"
          />
          <div className="relative flex min-h-[250px] flex-col justify-end p-5 sm:min-h-[300px] sm:p-8 lg:p-10">
            <span className="spa-badge mb-3 w-fit border-[#cfa668]/40 bg-[#1a130e]/75 text-[#e6c284] backdrop-blur">
              <IconScissors className="h-3 w-3" /> Precision Cuts · Hot Towel · Beard Craft
            </span>
            <h1 className="spa-display max-w-xl text-[2.1rem] font-semibold leading-[1.03] text-[#f9f1e4] sm:text-5xl">
              Sharp lines. Quiet craft.
            </h1>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-[#d9cbb7] sm:text-sm">
              Tailored cuts, sculpted beards, hot-towel shaves, and executive grooming rituals delivered by master barbers in our private walnut lounge.
            </p>
            {barberServices[0] && (
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link
                  href={spaPortalHref(slug, "/book", {
                    location: locationCode,
                    serviceId: barberServices[0].id,
                    therapistId: selectedBarberId || undefined,
                    from: "barber",
                  })}
                  className="spa-button spa-button-ink spa-button-sm px-5"
                >
                  <IconCalendar className="h-3.5 w-3.5" /> Reserve a chair
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* ── Category Selector ────────────────────────────────────── */}
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {GROOMING_CATEGORIES.map((c) => {
            const count = counts[c.key] ?? 0;
            if (c.key !== "ALL" && count === 0) return null;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => setCategory(c.key)}
                className={`spa-pill ${category === c.key ? "spa-pill-active" : ""}`}
              >
                {c.label}
                {count > 0 && <span className="text-[10px] opacity-75">({count})</span>}
              </button>
            );
          })}
        </div>

        {/* ── Two-Column Lounge Layout: Service Ledger + Master Barbers ─ */}
        <div className="grid gap-6 lg:grid-cols-[1.45fr_0.95fr] lg:items-start">
          {/* Grooming Service Menu Ledger */}
          <section className="space-y-3.5">
            <div className="flex items-end justify-between gap-2">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">
                  {activeBarber ? `With ${activeBarber.displayName}` : "The Menu"}
                </span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)] sm:text-3xl">
                  {GROOMING_CATEGORIES.find((c) => c.key === category)?.label || "Grooming Services"}
                </h2>
              </div>
              {activeBarber && (
                <button
                  type="button"
                  onClick={() => setSelectedBarberId("")}
                  className="text-xs font-semibold text-[color:var(--champagne)] hover:underline"
                >
                  All barbers
                </button>
              )}
            </div>

            {filtered.length === 0 ? (
              <div className="spa-surface flex flex-col items-center p-10 text-center">
                <IconScissors className="h-8 w-8 text-[color:var(--champagne)]" />
                <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                  {barberServices.length === 0
                    ? "Barber menu coming soon"
                    : "No grooming services in this filter"}
                </h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-[color:var(--muted)]">
                  {barberServices.length === 0
                    ? "Our grooming lounge menu is being prepared. Contact reception to schedule a cut."
                    : "Try switching grooming categories or clearing your barber selection."}
                </p>
                {barberServices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCategory("ALL");
                      setSelectedBarberId("");
                    }}
                    className="spa-button spa-button-outline spa-button-sm mt-4"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <div className="spa-surface divide-y divide-[color:var(--line)] overflow-hidden">
                {filtered.map((svc) => {
                  const detailHref = spaPortalHref(slug, `/barber/${svc.id}`, {
                    location: locationCode,
                    therapistId: selectedBarberId || undefined,
                  });
                  const bookHref = spaPortalHref(slug, "/book", {
                    location: locationCode,
                    serviceId: svc.id,
                    therapistId: selectedBarberId || undefined,
                    from: "barber",
                  });
                  return (
                    <div
                      key={svc.id}
                      className="flex flex-col gap-3 p-4 transition hover:bg-white/[0.03] sm:flex-row sm:items-center sm:p-5"
                    >
                      <Link
                        href={detailHref}
                        className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl border border-[color:var(--line)] bg-[#2b2018] hidden sm:block"
                      >
                        <img
                          src={svc.imageUrl || SPA_ASSETS.barber}
                          alt={svc.name}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link href={detailHref} className="block">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="spa-display text-2xl font-semibold leading-tight text-[color:var(--ink)]">
                              {svc.name}
                            </h3>
                            <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--champagne-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--champagne)]">
                              <IconClock className="h-2.5 w-2.5" /> {svc.durationMinutes} min
                            </span>
                          </div>
                          {svc.description && (
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[color:var(--muted)]">
                              {svc.description}
                            </p>
                          )}
                        </Link>
                      </div>
                      <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-2">
                        <span className="text-lg font-bold tabular-nums text-[color:var(--champagne)]">
                          {fmtNaira(svc.price)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Link href={detailHref} className="spa-button spa-button-outline spa-button-sm min-h-[36px] px-3 text-[11px]">
                            Details
                          </Link>
                          <Link href={bookHref} className="spa-button spa-button-ink spa-button-sm min-h-[36px] px-4 text-[11px]">
                            Book Chair
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Master Barbers Directory */}
          <section className="space-y-3.5">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Master Craftsmen</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)] sm:text-3xl">
                Our barbers
              </h2>
            </div>

            {barbers.length === 0 ? (
              <div className="spa-surface p-6 text-center text-xs text-[color:var(--muted)]">
                Barber profiles will appear here once assigned to this lounge.
              </div>
            ) : (
              <div className="space-y-3">
                {barbers.map((barber) => {
                  const selected = selectedBarberId === barber.id;
                  const schedule = formatWorkingDaysSummary(barber.workingDays);
                  const experience = extractTherapistExperience(barber);
                  const rate = getTherapistRateInfo(barber, barberServices);
                  const hasRating =
                    barber.consultantRatingAvg != null && (barber.consultantRatingCount ?? 0) > 0;
                  return (
                    <div
                      key={barber.id}
                      className={`spa-surface space-y-3 p-4 transition ${
                        selected ? "border-[#cfa668] ring-1 ring-[#cfa668]/40" : ""
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => setProfileBarber(barber)}
                          className="shrink-0 focus:outline-none"
                          aria-label={`View ${barber.displayName}'s profile`}
                        >
                          <SpecialistAvatar therapist={barber} size="md" shape="rounded" accent="barber" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="truncate text-sm font-bold text-[color:var(--ink)]">
                              {barber.displayName}
                            </h3>
                            {hasRating && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold text-[#e6c284]">
                                <IconStar className="h-3 w-3" /> {barber.consultantRatingAvg!.toFixed(1)}
                                <span className="font-normal opacity-75">({barber.consultantRatingCount})</span>
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {experience && (
                              <span className="spa-badge border-[#cfa668]/30 bg-[#cfa668]/15 text-[#e6c284]">
                                {experience}
                              </span>
                            )}
                            {rate && (
                              <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink)]">
                                {rate.label}
                              </span>
                            )}
                          </div>
                          {barber.bio && (
                            <p className="mt-1 line-clamp-2 text-xs text-[color:var(--muted)]">
                              {barber.bio}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {barber.acceptingWalkIns && (
                              <span className="spa-badge border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
                                Walk-ins welcome
                              </span>
                            )}
                            {schedule && (
                              <span className="text-[10px] text-[color:var(--muted)]">{schedule}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {barber.specialties?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {barber.specialties.slice(0, 4).map((sp) => (
                            <span key={sp} className="spa-badge spa-badge-ink">
                              {sp}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setProfileBarber(barber)}
                          className="spa-button spa-button-outline spa-button-sm"
                        >
                          Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedBarberId(selected ? "" : barber.id)}
                          className="spa-button spa-button-outline spa-button-sm flex-1"
                        >
                          {selected ? "Selected" : "Services"}
                        </button>
                        {barberServices[0] && (
                          <Link
                            href={spaPortalHref(slug, "/book", {
                              location: locationCode,
                              serviceId: barberServices[0].id,
                              therapistId: barber.id,
                              from: "barber",
                            })}
                            className="spa-button spa-button-ink spa-button-sm flex-1"
                          >
                            Book <IconChevronRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <SpecialistProfileModal
        therapist={profileBarber}
        services={barberServices}
        accent="barber"
        onClose={() => setProfileBarber(null)}
        onBook={(svc, therapistId) =>
          router.push(
            spaPortalHref(slug, "/book", {
              location: locationCode,
              serviceId: svc.id,
              therapistId,
              from: "barber",
            }),
          )
        }
      />
    </SpaPortalShell>
  );
}
