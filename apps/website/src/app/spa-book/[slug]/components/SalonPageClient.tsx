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
  getServiceFallbackImage,
  getTherapistRateInfo,
  isHubCategoryEnabled,
  isSalonBeautyService,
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
  IconGem,
  IconSearch,
  IconSparkle,
  IconStar,
  IconX,
} from "./Icons";

type SalonPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
};

const SALON_GROUPS = [
  { key: "ALL", label: "All Salon" },
  { key: "HAIR_STYLING", label: "Hair Styling" },
  { key: "HAIR_TREATMENT", label: "Hair Treatment" },
  { key: "HAIR_WASH", label: "Hair Washing" },
  { key: "MAKEUP", label: "Makeup" },
  { key: "BEAUTY", label: "Beauty Treatments" },
] as const;

type SalonGroupKey = (typeof SALON_GROUPS)[number]["key"];

function classifySalonService(service: ServiceItem): SalonGroupKey {
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  const dept = (service.department || "").toUpperCase();
  const hay = `${service.name} ${service.categoryName} ${service.description || ""}`.toLowerCase();

  if (type === "MAKEUP" || dept === "MAKEUP" || hay.includes("makeup") || hay.includes("glam") || hay.includes("bridal")) {
    return "MAKEUP";
  }
  if (hay.includes("wash") || hay.includes("shampoo") || hay.includes("scalp cleanse")) {
    return "HAIR_WASH";
  }
  if (hay.includes("hair treatment") || hay.includes("keratin") || hay.includes("deep condition") || hay.includes("steaming") || hay.includes("protein")) {
    return "HAIR_TREATMENT";
  }
  if (type === "HAIR" || dept === "SALON" || hay.includes("hair") || hay.includes("silk press") || hay.includes("blow") || hay.includes("braid") || hay.includes("wig")) {
    return "HAIR_STYLING";
  }
  return "BEAUTY";
}

export function SalonPageClient({
  slug,
  locationCode,
  spa,
  locations,
  services,
  therapists,
}: SalonPageClientProps) {
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const router = useRouter();
  const [group, setGroup] = useState<SalonGroupKey>("ALL");
  const [selectedStylistId, setSelectedStylistId] = useState<string>("");
  const [profileStylist, setProfileStylist] = useState<TherapistItem | null>(null);
  const [query, setQuery] = useState("");

  const salonServices = useMemo(
    () => services.filter((s) => !s.isConsultation && isSalonBeautyService(s)),
    [services],
  );

  // Show therapists qualified for at least one salon service (or all if none explicitly mapped).
  const stylists = useMemo(() => {
    const salonIds = new Set(salonServices.map((s) => s.id));
    const matched = therapists.filter((t) => {
      if (!t.qualifiedServiceIds || t.qualifiedServiceIds.length === 0) return true;
      return t.qualifiedServiceIds.some((id) => salonIds.has(id));
    });
    return matched;
  }, [therapists, salonServices]);

  const groupCounts = useMemo(() => {
    const map: Record<string, number> = { ALL: salonServices.length };
    for (const s of salonServices) {
      const k = classifySalonService(s);
      map[k] = (map[k] ?? 0) + 1;
    }
    return map;
  }, [salonServices]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return salonServices.filter((s) => {
      if (group !== "ALL" && classifySalonService(s) !== group) return false;
      if (selectedStylistId) {
        const qual = getQualifiedSpecialists(s, therapists);
        if (!qual.some((t) => t.id === selectedStylistId)) return false;
      }
      if (q) {
        const hit =
          s.name.toLowerCase().includes(q) ||
          (s.description || "").toLowerCase().includes(q) ||
          s.categoryName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [salonServices, group, selectedStylistId, therapists, query]);

  const activeStylist = stylists.find((t) => t.id === selectedStylistId) ?? null;

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="SALON"
      theme="salon"
      pageEyebrow="Beauty Atelier"
      pageTitle="Salon & Beauty"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-4 sm:space-y-8">
        {/* ── Editorial Beauty Studio Hero ─────────────────────────── */}
        <section className="spa-rise relative overflow-hidden rounded-[28px] shadow-[0_24px_56px_-28px_rgba(75,47,39,0.45)]">
          <img
            src={SPA_ASSETS.bannerSalon}
            alt={`${spa.name} Salon and Beauty Atelier`}
            className="absolute inset-0 h-full w-full object-cover"
            loading="eager"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#2c1b16]/88 via-[#2c1b16]/52 to-transparent"
          />
          <div className="relative flex min-h-[245px] flex-col justify-end p-5 sm:min-h-[290px] sm:p-8 lg:p-10">
            <span className="spa-badge mb-3 w-fit border-white/25 bg-white/15 text-[#f7e2d5] backdrop-blur">
              <IconSparkle className="h-3 w-3" /> Hair · Treatments · Makeup · Beauty
            </span>
            <h1 className="spa-display max-w-lg text-[2rem] font-semibold leading-[1.05] text-white sm:text-5xl">
              Effortless radiance, artfully styled.
            </h1>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-white/85 sm:text-sm">
              From signature blowouts and restorative scalp rituals to luminous makeup and finishing beauty care — pick your look and preferred stylist.
            </p>
          </div>
        </section>

        {/* ── Cross-Link to Beauty & Maintenance ──────────────────── */}
        {isHubCategoryEnabled(spa, "BEAUTY_MAINTENANCE") && (
          <Link
            href={spaPortalHref(slug, "/beauty-maintenance", { location: locationCode })}
            className="spa-surface flex items-center justify-between gap-3 border-[color:var(--champagne-line)] bg-[linear-gradient(135deg,#f9eff2_0%,#ffffff_100%)] p-4 transition hover:border-[#9a5b6a]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white text-[#864556] shadow-sm ring-1 ring-[#ebd2d9]">
                <IconGem className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#9a5b6a]">
                  Beauty &amp; Maintenance
                </span>
                <span className="block truncate text-xs font-semibold text-[color:var(--ink)] sm:text-sm">
                  Pedicure, manicure, nail fixing, lash extensions &amp; brow tinting
                </span>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#7d4252]">
              Explore <IconChevronRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        )}

        {/* ── Interactive Stylist & Technician Spotlight Strip ─────── */}
        {stylists.length > 0 && salonServices.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-end justify-between gap-2">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Artists &amp; Technicians</span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                  Choose your preferred stylist
                </h2>
              </div>
              {selectedStylistId && (
                <button
                  type="button"
                  onClick={() => setSelectedStylistId("")}
                  className="text-xs font-semibold text-[color:var(--champagne)] hover:underline"
                >
                  Show all
                </button>
              )}
            </div>
            <div className="spa-scroll-snap no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
              {stylists.map((t) => {
                const active = selectedStylistId === t.id;
                const schedule = formatWorkingDaysSummary(t.workingDays);
                const experience = extractTherapistExperience(t);
                const rate = getTherapistRateInfo(t, salonServices);
                const hasRating = t.consultantRatingAvg != null && (t.consultantRatingCount ?? 0) > 0;
                return (
                  <div
                    key={t.id}
                    className={`flex w-[252px] shrink-0 flex-col gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                      active
                        ? "border-[#5b3b32] bg-[#5b3b32] text-white shadow-md"
                        : "border-[color:var(--champagne-line)] bg-white text-[color:var(--ink)] hover:border-[#a56e5c]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedStylistId(active ? "" : t.id)}
                      aria-pressed={active}
                      className="flex w-full items-start gap-3 text-left"
                    >
                      <SpecialistAvatar therapist={t} size="md" accent="salon" active={active} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="truncate text-xs font-bold">{t.displayName}</div>
                          {hasRating && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold">
                              <IconStar className="h-2.5 w-2.5 text-[#d79e59]" />
                              {t.consultantRatingAvg!.toFixed(1)}
                            </span>
                          )}
                        </div>
                        <div
                          className={`mt-0.5 truncate text-[10px] font-medium ${
                            active ? "text-white/85" : "text-[#7d4e3f]"
                          }`}
                        >
                          {t.specialties?.[0] || "Beauty Artist"}
                        </div>
                        <div
                          className={`mt-1 flex flex-wrap items-center gap-1 text-[9px] ${
                            active ? "text-white/80" : "text-[color:var(--muted)]"
                          }`}
                        >
                          {experience && (
                            <span className={`rounded-full px-1.5 py-0.5 font-semibold ${active ? "bg-white/15" : "bg-[color:var(--champagne-soft)] text-[#7d4e3f]"}`}>
                              {experience}
                            </span>
                          )}
                          {rate && (
                            <span className="font-bold tabular-nums">{rate.label}</span>
                          )}
                        </div>
                        {schedule && (
                          <div
                            className={`mt-1 truncate text-[9px] ${
                              active ? "text-white/70" : "text-[color:var(--muted-light)]"
                            }`}
                          >
                            {schedule}
                          </div>
                        )}
                      </div>
                    </button>
                    <div className={`flex items-center justify-between gap-2 border-t pt-2 ${active ? "border-white/15" : "border-[color:var(--line)]"}`}>
                      <button
                        type="button"
                        onClick={() => setProfileStylist(t)}
                        className={`text-[10px] font-bold hover:underline ${active ? "text-white" : "text-[#7d4e3f]"}`}
                      >
                        View profile
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStylistId(active ? "" : t.id)}
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                          active ? "bg-white text-[#5b3b32]" : "bg-[#f5e6df] text-[#5b3b32]"
                        }`}
                      >
                        {active ? "Selected" : "Filter services"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Search & Lookbook Category Pills ─────────────────────── */}
        <section className="space-y-3">
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search hair styling, scalp treatment, hair wash, makeup..."
              className="spa-field pl-10 pr-10"
              aria-label="Search salon and beauty services"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-[color:var(--muted)] hover:bg-black/5"
              >
                <IconX className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {SALON_GROUPS.map((g) => {
              const count = groupCounts[g.key] ?? 0;
              if (g.key !== "ALL" && count === 0) return null;
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => setGroup(g.key)}
                  className={`spa-pill ${group === g.key ? "spa-pill-active" : ""}`}
                >
                  {g.label}
                  {count > 0 && <span className="text-[10px] opacity-70">({count})</span>}
                </button>
              );
            })}
          </div>
        </section>

        {/* ── Magazine-Style Salon Menu ────────────────────────────── */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">
                {activeStylist ? `Curated for ${activeStylist.displayName}` : "Atelier Menu"}
              </span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)] sm:text-3xl">
                {SALON_GROUPS.find((g) => g.key === group)?.label || "All Salon"}
              </h2>
            </div>
            <span className="text-xs font-medium text-[color:var(--muted)]">
              {filtered.length} service{filtered.length === 1 ? "" : "s"}
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="spa-surface flex flex-col items-center p-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--champagne-soft)] text-[color:var(--champagne)]">
                <IconSparkle className="h-6 w-6" />
              </span>
              <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                {salonServices.length === 0
                  ? "Salon menu coming soon"
                  : "No beauty services match your filter"}
              </h3>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-[color:var(--muted)]">
                {salonServices.length === 0
                  ? "We're refreshing our hair and makeup offerings. Looking for nails, lashes or brows? Visit Beauty & Maintenance."
                  : "Try selecting another category or clearing your stylist filter."}
              </p>
              {salonServices.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setGroup("ALL");
                    setSelectedStylistId("");
                    setQuery("");
                  }}
                  className="spa-button spa-button-outline spa-button-sm mt-4"
                >
                  Show all salon services
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {filtered.map((svc) => {
                const imgSrc = svc.imageUrl || getServiceFallbackImage(svc);
                const bookHref = spaPortalHref(slug, "/book", {
                  location: locationCode,
                  serviceId: svc.id,
                  therapistId: selectedStylistId || undefined,
                  from: "salon",
                });
                return (
                  <article
                    key={svc.id}
                    className="spa-surface group flex flex-col overflow-hidden sm:flex-row"
                  >
                    <Link
                      href={spaPortalHref(slug, `/salon/${svc.id}`, {
                        location: locationCode,
                        therapistId: selectedStylistId || undefined,
                      })}
                      className="relative h-44 w-full shrink-0 overflow-hidden bg-[#f5ebe5] sm:h-auto sm:w-44"
                    >
                      <img
                        src={imgSrc}
                        alt={svc.name}
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        loading="lazy"
                      />
                    </Link>

                    <div className="flex flex-1 flex-col p-4 sm:p-5">
                      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--champagne)]">
                        {svc.categoryName}
                      </span>
                      <Link
                        href={spaPortalHref(slug, `/salon/${svc.id}`, {
                          location: locationCode,
                          therapistId: selectedStylistId || undefined,
                        })}
                        className="mt-1 block"
                      >
                        <h3 className="spa-display text-2xl font-semibold leading-tight text-[color:var(--ink)] group-hover:text-[#7d4e3f]">
                          {svc.name}
                        </h3>
                        {svc.description && (
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[color:var(--muted)]">
                            {svc.description}
                          </p>
                        )}
                      </Link>

                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[color:var(--muted)]">
                        <span className="inline-flex items-center gap-1">
                          <IconClock className="h-3.5 w-3.5 text-[color:var(--champagne)]" />
                          {svc.durationMinutes} min
                        </span>
                        {svc.variants && svc.variants.length > 1 && (
                          <span className="spa-badge spa-badge-gold">
                            {svc.variants.length} options
                          </span>
                        )}
                      </div>

                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[color:var(--line)] pt-3.5 mt-4">
                        <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                          {fmtNaira(svc.price)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={spaPortalHref(slug, `/salon/${svc.id}`, {
                              location: locationCode,
                              therapistId: selectedStylistId || undefined,
                            })}
                            className="spa-button spa-button-outline spa-button-sm px-3"
                          >
                            Details
                          </Link>
                          <Link href={bookHref} className="spa-button spa-button-ink spa-button-sm px-4">
                            <IconCalendar className="h-3.5 w-3.5" /> Book
                          </Link>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <SpecialistProfileModal
        therapist={profileStylist}
        services={salonServices}
        accent="salon"
        onClose={() => setProfileStylist(null)}
        onBook={(svc, therapistId) =>
          router.push(
            spaPortalHref(slug, "/book", {
              location: locationCode,
              serviceId: svc.id,
              therapistId,
              from: "salon",
            }),
          )
        }
      />
    </SpaPortalShell>
  );
}
