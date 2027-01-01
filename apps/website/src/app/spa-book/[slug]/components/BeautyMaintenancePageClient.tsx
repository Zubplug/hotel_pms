"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SpaPortalSelect } from "./SpaPortalSelect";
import {
  SPA_ASSETS,
  classifyBeautyMaintenanceService,
  extractTherapistExperience,
  fmtNaira,
  formatWorkingDaysSummary,
  getQualifiedSpecialists,
  getServiceFallbackImage,
  getTherapistRateInfo,
  isBeautyMaintenanceService,
  isHubCategoryEnabled,
  spaPortalHref,
  type BeautyMaintenancePillar,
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
  IconShield,
  IconSparkle,
  IconStar,
  IconX,
} from "./Icons";

type BeautyMaintenancePageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
};

type PillarFilterKey = "ALL" | BeautyMaintenancePillar | "PEDICURE" | "MANICURE";
type SortOption = "RECOMMENDED" | "PRICE_ASC" | "PRICE_DESC" | "SHORTEST";

const PILLAR_CARDS: Array<{
  key: BeautyMaintenancePillar;
  title: string;
  eyebrow: string;
  description: string;
  highlights: string;
}> = [
  {
    key: "MANI_PEDI",
    title: "Pedicure & Manicure",
    eyebrow: "Hand & Foot Care",
    description: "Classic, spa & gel manicures and soothing pedicures with cuticle care and exfoliation.",
    highlights: "Classic · Gel · Spa",
  },
  {
    key: "NAIL_FIXING",
    title: "Fixing of Nails",
    eyebrow: "Extensions & Artistry",
    description: "Acrylics, BIAB, builder gel, nail extensions, French tips, custom nail art & repairs.",
    highlights: "Acrylic · BIAB · Repairs",
  },
  {
    key: "LASH_BROW",
    title: "Lash Extension & Brow Tinting",
    eyebrow: "Eyes & Framing",
    description: "Classic, hybrid & volume lash extensions, lash lifts, brow shaping, tinting & lamination.",
    highlights: "Lashes · Tinting · Shaping",
  },
];

const FILTER_PILLS: Array<{ key: PillarFilterKey; label: string }> = [
  { key: "ALL", label: "All Maintenance" },
  { key: "MANI_PEDI", label: "Pedicure & Manicure" },
  { key: "PEDICURE", label: "Pedicure" },
  { key: "MANICURE", label: "Manicure" },
  { key: "NAIL_FIXING", label: "Fixing of Nails" },
  { key: "LASH_BROW", label: "Lash Extension & Brow Tinting" },
];

const PILLAR_BADGE_LABEL: Record<BeautyMaintenancePillar, string> = {
  MANI_PEDI: "Pedicure & Manicure",
  NAIL_FIXING: "Fixing of Nails",
  LASH_BROW: "Lash & Brow",
};

function matchesFilter(service: ServiceItem, filter: PillarFilterKey): boolean {
  if (filter === "ALL") return true;
  const hay = `${service.name} ${service.categoryName} ${service.description || ""}`.toLowerCase();
  if (filter === "PEDICURE") return /\b(pedicure|pedi|foot\s+spa|callus)\b/i.test(hay);
  if (filter === "MANICURE") return /\b(manicure|mani|hand\s+spa)\b/i.test(hay);
  return classifyBeautyMaintenanceService(service) === filter;
}

export function BeautyMaintenancePageClient({
  slug,
  locationCode,
  spa,
  locations,
  services,
  therapists,
}: BeautyMaintenancePageClientProps) {
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const router = useRouter();
  const [activeFilter, setActiveFilter] = useState<PillarFilterKey>("ALL");
  const [selectedTechId, setSelectedTechId] = useState<string>("");
  const [profileTech, setProfileTech] = useState<TherapistItem | null>(null);
  const [sortBy, setSortBy] = useState<SortOption>("RECOMMENDED");
  const [query, setQuery] = useState("");

  const beautyServices = useMemo(
    () => services.filter((s) => !s.isConsultation && isBeautyMaintenanceService(s)),
    [services],
  );

  const specialists = useMemo(() => {
    const ids = new Set(beautyServices.map((s) => s.id));
    return therapists.filter((t) => {
      if (!t.qualifiedServiceIds || t.qualifiedServiceIds.length === 0) return true;
      return t.qualifiedServiceIds.some((id) => ids.has(id));
    });
  }, [therapists, beautyServices]);

  const pillarCounts = useMemo(() => {
    const counts: Record<PillarFilterKey, number> = {
      ALL: beautyServices.length,
      MANI_PEDI: 0,
      PEDICURE: 0,
      MANICURE: 0,
      NAIL_FIXING: 0,
      LASH_BROW: 0,
    };
    for (const s of beautyServices) {
      const p = classifyBeautyMaintenanceService(s);
      counts[p] += 1;
      if (matchesFilter(s, "PEDICURE")) counts.PEDICURE += 1;
      if (matchesFilter(s, "MANICURE")) counts.MANICURE += 1;
    }
    return counts;
  }, [beautyServices]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = beautyServices.filter((s) => {
      if (!matchesFilter(s, activeFilter)) return false;
      if (selectedTechId) {
        const qual = getQualifiedSpecialists(s, therapists);
        if (!qual.some((t) => t.id === selectedTechId)) return false;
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

    const sorted = [...list];
    if (sortBy === "PRICE_ASC") sorted.sort((a, b) => a.price - b.price);
    else if (sortBy === "PRICE_DESC") sorted.sort((a, b) => b.price - a.price);
    else if (sortBy === "SHORTEST") sorted.sort((a, b) => a.durationMinutes - b.durationMinutes);
    return sorted;
  }, [beautyServices, activeFilter, selectedTechId, therapists, query, sortBy]);

  const activeTech = specialists.find((t) => t.id === selectedTechId) ?? null;
  const hasPatchTestService = beautyServices.some((s) => (s.patchTestRequiredHours ?? 0) > 0);

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="BEAUTY_MAINTENANCE"
      theme="beauty"
      pageEyebrow="Nails · Lashes · Brows"
      pageTitle="Beauty & Maintenance"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-4 sm:space-y-8">
        {/* ── Rose-Quartz Atelier Hero ─────────────────────────────── */}
        <section className="spa-rise relative overflow-hidden rounded-[28px] shadow-[0_24px_56px_-28px_rgba(74,41,51,0.45)]">
          <img
            src={SPA_ASSETS.bannerBeautyMaintenance}
            alt={`${spa.name} Beauty and Maintenance Studio`}
            className="absolute inset-0 h-full w-full object-cover"
            loading="eager"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#2c171e]/90 via-[#2c171e]/56 to-[#2c171e]/12"
          />
          <div className="relative flex min-h-[250px] flex-col justify-end p-5 sm:min-h-[295px] sm:p-8 lg:p-10">
            <span className="spa-badge mb-3 w-fit border-white/25 bg-white/15 text-[#f6dce3] backdrop-blur">
              <IconGem className="h-3 w-3" /> Pedicure &amp; Manicure · Nail Fixing · Lash &amp; Brow
            </span>
            <h1 className="spa-display max-w-xl text-[2rem] font-semibold leading-[1.05] text-white sm:text-5xl">
              Refined finishing touches, effortlessly kept.
            </h1>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-white/85 sm:text-sm">
              Keep your look immaculate with restorative pedicures and manicures, precision nail fixing and extensions, and tailored lash extensions and brow tinting.
            </p>
          </div>
        </section>

        {/* ── 3 Signature Care Pillars ─────────────────────────────── */}
        <section aria-labelledby="beauty-pillars-heading" className="spa-rise space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Signature Care</span>
              <h2 id="beauty-pillars-heading" className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                Choose your maintenance focus
              </h2>
            </div>
            {activeFilter !== "ALL" && (
              <button
                type="button"
                onClick={() => setActiveFilter("ALL")}
                className="text-xs font-semibold text-[color:var(--champagne)] hover:underline"
              >
                View all
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {PILLAR_CARDS.map((pillar) => {
              const selected = activeFilter === pillar.key;
              const count = pillarCounts[pillar.key];
              return (
                <button
                  key={pillar.key}
                  type="button"
                  onClick={() => setActiveFilter(selected ? "ALL" : pillar.key)}
                  aria-pressed={selected}
                  className={`group flex flex-col rounded-[22px] border p-4 text-left transition sm:p-5 ${
                    selected
                      ? "border-[#4a2933] bg-[linear-gradient(145deg,#4a2933_0%,#6b3d4b_100%)] text-white shadow-[0_18px_36px_-22px_rgba(74,41,51,0.75)]"
                      : "border-[color:var(--champagne-line)] bg-white/95 text-[color:var(--ink)] hover:-translate-y-0.5 hover:border-[#b78290] hover:shadow-md"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-[0.14em] ${
                        selected ? "text-[#f2cfd8]" : "text-[color:var(--champagne)]"
                      }`}
                    >
                      {pillar.eyebrow}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                        selected
                          ? "bg-white/20 text-white"
                          : "bg-[color:var(--champagne-soft)] text-[#7d4252]"
                      }`}
                    >
                      {count > 0 ? `${count}` : "Soon"}
                    </span>
                  </div>
                  <h3 className="spa-display mt-2 text-xl font-semibold leading-tight">
                    {pillar.title}
                  </h3>
                  <p
                    className={`mt-1.5 text-xs leading-relaxed ${
                      selected ? "text-white/82" : "text-[color:var(--muted)]"
                    }`}
                  >
                    {pillar.description}
                  </p>
                  <div
                    className={`mt-auto pt-3 text-[10px] font-semibold uppercase tracking-wider ${
                      selected ? "text-[#f2cfd8]" : "text-[color:var(--muted-light)]"
                    }`}
                  >
                    {pillar.highlights}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* ── Technician Spotlight Strip ───────────────────────────── */}
        {specialists.length > 0 && beautyServices.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-end justify-between gap-2">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Nail, Lash &amp; Brow Artists</span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                  Select your preferred technician
                </h2>
              </div>
              {selectedTechId && (
                <button
                  type="button"
                  onClick={() => setSelectedTechId("")}
                  className="text-xs font-semibold text-[color:var(--champagne)] hover:underline"
                >
                  Show all
                </button>
              )}
            </div>
            <div className="spa-scroll-snap no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
              {specialists.map((t) => {
                const active = selectedTechId === t.id;
                const schedule = formatWorkingDaysSummary(t.workingDays);
                const experience = extractTherapistExperience(t);
                const rate = getTherapistRateInfo(t, beautyServices);
                const hasRating = t.consultantRatingAvg != null && (t.consultantRatingCount ?? 0) > 0;
                return (
                  <div
                    key={t.id}
                    className={`flex w-[252px] shrink-0 flex-col gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                      active
                        ? "border-[#4a2933] bg-[#4a2933] text-white shadow-md"
                        : "border-[color:var(--champagne-line)] bg-white text-[color:var(--ink)] hover:border-[#9a5b6a]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedTechId(active ? "" : t.id)}
                      aria-pressed={active}
                      className="flex w-full items-start gap-3 text-left"
                    >
                      <SpecialistAvatar therapist={t} size="md" accent="beauty" active={active} />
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
                            active ? "text-white/85" : "text-[#7d4252]"
                          }`}
                        >
                          {t.specialties?.[0] || "Beauty Technician"}
                        </div>
                        <div
                          className={`mt-1 flex flex-wrap items-center gap-1 text-[9px] ${
                            active ? "text-white/80" : "text-[color:var(--muted)]"
                          }`}
                        >
                          {experience && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 font-semibold ${
                                active ? "bg-white/15" : "bg-[#f4dfe5] text-[#7d4252]"
                              }`}
                            >
                              {experience}
                            </span>
                          )}
                          {rate && <span className="font-bold tabular-nums">{rate.label}</span>}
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
                    <div
                      className={`flex items-center justify-between gap-2 border-t pt-2 ${
                        active ? "border-white/15" : "border-[color:var(--line)]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setProfileTech(t)}
                        className={`text-[10px] font-bold hover:underline ${
                          active ? "text-white" : "text-[#7d4252]"
                        }`}
                      >
                        View profile
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedTechId(active ? "" : t.id)}
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                          active ? "bg-white text-[#4a2933]" : "bg-[#f4dfe5] text-[#4a2933]"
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

        {/* ── Search, Filters & Sort ───────────────────────────────── */}
        <section className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pedicure, manicure, BIAB, acrylic, lash extension, brow tint..."
                className="spa-field pl-10 pr-10"
                aria-label="Search beauty and maintenance services"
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
            {beautyServices.length > 1 && (
              <div className="sm:w-52">
                <SpaPortalSelect
                  size="sm"
                  value={sortBy}
                  searchable={false}
                  onValueChange={(v) => setSortBy(v as SortOption)}
                  aria-label="Sort services"
                  options={[
                    { value: "RECOMMENDED", label: "Featured order" },
                    { value: "PRICE_ASC", label: "Price: Low to high" },
                    { value: "PRICE_DESC", label: "Price: High to low" },
                    { value: "SHORTEST", label: "Shortest duration" },
                  ]}
                />
              </div>
            )}
          </div>

          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {FILTER_PILLS.map((pill) => {
              const count = pillarCounts[pill.key];
              if (pill.key !== "ALL" && count === 0) return null;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setActiveFilter(pill.key)}
                  className={`spa-pill ${activeFilter === pill.key ? "spa-pill-active" : ""}`}
                >
                  {pill.label}
                  {count > 0 && <span className="text-[10px] opacity-70">({count})</span>}
                </button>
              );
            })}
          </div>
        </section>

        {/* ── Service Menu Grid ────────────────────────────────────── */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">
                {activeTech ? `Available with ${activeTech.displayName}` : "Maintenance Menu"}
              </span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)] sm:text-3xl">
                {FILTER_PILLS.find((p) => p.key === activeFilter)?.label || "Beauty & Maintenance"}
              </h2>
            </div>
            <span className="text-xs font-medium text-[color:var(--muted)]">
              {filtered.length} service{filtered.length === 1 ? "" : "s"}
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="spa-surface flex flex-col items-center p-8 text-center sm:p-10">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--champagne-soft)] text-[color:var(--champagne)]">
                <IconGem className="h-6 w-6" />
              </span>
              <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                {beautyServices.length === 0
                  ? "Beauty & Maintenance menu coming soon"
                  : "No services match your filter"}
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[color:var(--muted)]">
                {beautyServices.length === 0
                  ? "Our pedicure & manicure, nail fixing, and lash extension & brow tinting sessions are being published. Contact reception to book directly or explore Salon & Beauty."
                  : "Try choosing another focus pill, clearing your technician filter, or resetting your search."}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {beautyServices.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFilter("ALL");
                      setSelectedTechId("");
                      setQuery("");
                    }}
                    className="spa-button spa-button-ink spa-button-sm"
                  >
                    Show all services
                  </button>
                ) : (
                  <>
                    <Link
                      href={spaPortalHref(slug, "/support", { location: locationCode })}
                      className="spa-button spa-button-ink spa-button-sm"
                    >
                      Contact reception
                    </Link>
                    {isHubCategoryEnabled(spa, "SALON") && (
                      <Link
                        href={spaPortalHref(slug, "/salon", { location: locationCode })}
                        className="spa-button spa-button-outline spa-button-sm"
                      >
                        Explore Salon &amp; Beauty <IconChevronRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {filtered.map((svc) => {
                const pillar = classifyBeautyMaintenanceService(svc);
                const imgSrc = svc.imageUrl || getServiceFallbackImage(svc);
                const detailHref = spaPortalHref(slug, `/beauty-maintenance/${svc.id}`, {
                  location: locationCode,
                  therapistId: selectedTechId || undefined,
                });
                const bookHref = spaPortalHref(slug, "/book", {
                  location: locationCode,
                  serviceId: svc.id,
                  therapistId: selectedTechId || undefined,
                  from: "beauty-maintenance",
                });
                const qualCount = getQualifiedSpecialists(svc, therapists).length;

                return (
                  <article
                    key={svc.id}
                    className="spa-surface group flex flex-col overflow-hidden sm:flex-row"
                  >
                    <Link
                      href={detailHref}
                      className="relative h-44 w-full shrink-0 overflow-hidden bg-[#f5ebee] sm:h-auto sm:w-44"
                    >
                      <img
                        src={imgSrc}
                        alt={svc.name}
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        loading="lazy"
                      />
                      <span className="absolute left-2.5 top-2.5 rounded-full bg-white/92 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#4a2933] shadow-sm backdrop-blur">
                        {PILLAR_BADGE_LABEL[pillar]}
                      </span>
                    </Link>

                    <div className="flex flex-1 flex-col p-4 sm:p-5">
                      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[color:var(--champagne)]">
                        {svc.categoryName}
                      </span>
                      <Link href={detailHref} className="mt-1 block">
                        <h3 className="spa-display text-2xl font-semibold leading-tight text-[color:var(--ink)] group-hover:text-[#7d4252]">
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
                        {qualCount > 0 && (
                          <span className="text-[11px] text-[color:var(--muted-light)]">
                            · {qualCount} specialist{qualCount === 1 ? "" : "s"}
                          </span>
                        )}
                        {svc.variants && svc.variants.length > 1 && (
                          <span className="spa-badge spa-badge-gold">
                            {svc.variants.length} options
                          </span>
                        )}
                        {(svc.patchTestRequiredHours ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--champagne-soft)] px-2 py-0.5 text-[10px] font-semibold text-[#7d4252]">
                            <IconShield className="h-3 w-3" /> Patch test {svc.patchTestRequiredHours}h
                          </span>
                        )}
                      </div>

                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[color:var(--line)] pt-3.5 mt-4">
                        <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                          {fmtNaira(svc.price)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Link href={detailHref} className="spa-button spa-button-outline spa-button-sm px-3">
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

        {/* ── Prep & Care Guidance Card ────────────────────────────── */}
        <section className="spa-surface grid gap-4 bg-[linear-gradient(135deg,#f9eff2_0%,#ffffff_100%)] p-5 sm:grid-cols-[auto_1fr_auto] sm:items-center sm:p-6">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[color:var(--champagne)] shadow-sm ring-1 ring-[color:var(--champagne-line)]">
            <IconSparkle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <span className="spa-eyebrow text-[color:var(--champagne)]">Appointment Prep</span>
            <h3 className="spa-display mt-0.5 text-xl font-semibold text-[color:var(--ink)]">
              Before your nail, lash or brow visit
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
              {hasPatchTestService
                ? "Some lash extension and brow tinting treatments require a quick patch test prior to your session. Let us know during booking if you need soak-off or nail removal."
                : "Arrive with clean lashes and oil-free skin for longer-lasting lash extensions and brow tinting. Need acrylic or gel removal? Mention it when booking your slot."}
            </p>
          </div>
          {isHubCategoryEnabled(spa, "SALON") && (
            <Link
              href={spaPortalHref(slug, "/salon", { location: locationCode })}
              className="spa-button spa-button-outline spa-button-sm shrink-0"
            >
              Salon &amp; Beauty <IconChevronRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </section>
      </div>

      <SpecialistProfileModal
        therapist={profileTech}
        services={beautyServices}
        accent="beauty"
        onClose={() => setProfileTech(null)}
        onBook={(svc, therapistId) =>
          router.push(
            spaPortalHref(slug, "/book", {
              location: locationCode,
              serviceId: svc.id,
              therapistId,
              from: "beauty-maintenance",
            }),
          )
        }
      />
    </SpaPortalShell>
  );
}
