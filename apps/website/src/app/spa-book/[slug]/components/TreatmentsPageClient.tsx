"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  SPA_ASSETS,
  fmtNaira,
  getQualifiedSpecialists,
  getServiceFallbackImage,
  isSpaTreatmentService,
  spaPortalHref,
  type ServiceItem,
  type SpaInfo,
  type TherapistItem,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import {
  IconCalendar,
  IconChevronRight,
  IconClock,
  IconLeaf,
  IconSearch,
  IconShield,
  IconX,
} from "./Icons";

type TreatmentsPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
  popularServiceIds: string[];
};

const RITUAL_BUCKETS = [
  { key: "ALL", label: "All Rituals" },
  { key: "MASSAGE", label: "Massage Therapy" },
  { key: "FACIAL", label: "Facial Treatments" },
  { key: "SCRUB", label: "Body Scrubs & Exfoliation" },
  { key: "BODY_WRAP", label: "Body Wraps" },
  { key: "WELLNESS", label: "Wellness Therapies" },
  { key: "AROMATHERAPY", label: "Aromatherapy" },
  { key: "HYDROTHERAPY", label: "Hydrotherapy" },
  { key: "OTHER", label: "Other Treatments" },
] as const;

type RitualKey = (typeof RITUAL_BUCKETS)[number]["key"];

function classifyRitual(service: ServiceItem): RitualKey {
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  const hay = `${service.name} ${service.categoryName} ${service.description || ""}`.toLowerCase();

  if (type === "MASSAGE" || hay.includes("massage") || hay.includes("deep tissue") || hay.includes("swedish")) {
    return "MASSAGE";
  }
  if (type === "FACIAL" || hay.includes("facial") || hay.includes("hydrafacial") || hay.includes("peel")) {
    return "FACIAL";
  }
  if (type === "SCRUB" || hay.includes("scrub") || hay.includes("exfoliat") || hay.includes("polish")) {
    return "SCRUB";
  }
  if (hay.includes("wrap") || hay.includes("mud") || hay.includes("clay cocoon")) {
    return "BODY_WRAP";
  }
  if (type === "AROMATHERAPY" || hay.includes("aromatherap") || hay.includes("essential oil")) {
    return "AROMATHERAPY";
  }
  if (type === "HYDROTHERAPY" || hay.includes("hydro") || hay.includes("steam") || hay.includes("sauna") || hay.includes("hammam") || hay.includes("bath")) {
    return "HYDROTHERAPY";
  }
  if (type === "WELLNESS" || (service.department || "").toUpperCase() === "WELLNESS" || hay.includes("wellness") || hay.includes("reflexology") || hay.includes("reiki")) {
    return "WELLNESS";
  }
  return "OTHER";
}

export function TreatmentsPageClient({
  slug,
  locationCode,
  spa,
  locations,
  services,
  therapists,
  popularServiceIds,
}: TreatmentsPageClientProps) {
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Record<string, boolean>>({});
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const [ritualFilter, setRitualFilter] = useState<RitualKey>("ALL");
  const [durationFilter, setDurationFilter] = useState<"ALL" | "SHORT" | "STANDARD" | "EXTENDED">("ALL");
  const [priceFilter, setPriceFilter] = useState<"ALL" | "UNDER_30K" | "30K_70K" | "OVER_70K">("ALL");
  const [query, setQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const treatments = useMemo(
    () => services.filter(isSpaTreatmentService),
    [services],
  );

  const bucketCounts = useMemo(() => {
    const map: Record<string, number> = { ALL: treatments.length };
    for (const s of treatments) {
      const k = classifyRitual(s);
      map[k] = (map[k] ?? 0) + 1;
    }
    return map;
  }, [treatments]);

  const popularSet = useMemo(() => new Set(popularServiceIds), [popularServiceIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return treatments.filter((s) => {
      if (ritualFilter !== "ALL" && classifyRitual(s) !== ritualFilter) return false;
      if (durationFilter === "SHORT" && s.durationMinutes > 45) return false;
      if (durationFilter === "STANDARD" && (s.durationMinutes < 46 || s.durationMinutes > 75)) return false;
      if (durationFilter === "EXTENDED" && s.durationMinutes < 76) return false;
      if (priceFilter === "UNDER_30K" && s.price > 30000) return false;
      if (priceFilter === "30K_70K" && (s.price < 30000 || s.price > 70000)) return false;
      if (priceFilter === "OVER_70K" && s.price < 70000) return false;
      if (q) {
        const hit =
          s.name.toLowerCase().includes(q) ||
          (s.description || "").toLowerCase().includes(q) ||
          s.categoryName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [treatments, ritualFilter, durationFilter, priceFilter, query]);

  const signatureTreatment = useMemo(() => {
    const pop = treatments.find((t) => popularSet.has(t.id) && t.imageUrl);
    return pop || treatments.find((t) => popularSet.has(t.id)) || treatments[0] || null;
  }, [treatments, popularSet]);

  const activeFilterCount =
    (durationFilter !== "ALL" ? 1 : 0) + (priceFilter !== "ALL" ? 1 : 0);

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="TREATMENTS"
      pageEyebrow="Sanctuary Menu"
      pageTitle="Spa Treatments"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-4 sm:space-y-8">
        {/* ── Botanical Sanctuary Hero ─────────────────────────────── */}
        <section className="spa-rise relative overflow-hidden rounded-[28px] shadow-[0_26px_58px_-30px_rgba(16,32,26,0.58)]">
          <img
            src={SPA_ASSETS.bannerTreatments}
            alt={`${spa.name} treatment suite`}
            className="absolute inset-0 h-full w-full object-cover"
            loading="eager"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0e1c16]/92 via-[#0e1c16]/48 to-[#0e1c16]/18"
          />
          <div className="relative flex min-h-[250px] flex-col justify-between gap-6 p-5 sm:min-h-[300px] sm:p-8 lg:p-10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="spa-badge spa-badge-dark">
                <IconLeaf className="h-3 w-3 text-[#e6cfa2]" /> Botanical Sanctuary
              </span>
              {treatments.length > 0 && (
                <span className="spa-badge spa-badge-dark">
                  {treatments.length} curated ritual{treatments.length === 1 ? "" : "s"}
                </span>
              )}
            </div>

            <div className="max-w-xl">
              <h1 className="spa-display text-[2rem] font-semibold leading-[1.04] text-[#fffdf9] sm:text-5xl">
                Restore calm, body &amp; mind.
              </h1>
              <p className="mt-2.5 max-w-lg text-xs leading-relaxed text-white/85 sm:text-sm">
                Unwind with restorative massages, results-driven facials, aromatic body scrubs, warming wraps, and holistic therapies tailored to your pace.
              </p>
              {signatureTreatment && (
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <Link
                    href={spaPortalHref(slug, `/book`, {
                      location: locationCode,
                      serviceId: signatureTreatment.id,
                      from: "treatments",
                    })}
                    className="spa-button spa-button-light spa-button-sm px-5"
                  >
                    <IconCalendar className="h-3.5 w-3.5" /> Book signature ritual
                  </Link>
                  <Link
                    href={spaPortalHref(slug, `/treatments/${signatureTreatment.id}`, {
                      location: locationCode,
                    })}
                    className="spa-button spa-button-ghost-light spa-button-sm px-4"
                  >
                    Explore {signatureTreatment.name.split(" ").slice(0, 2).join(" ")}
                  </Link>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── Ritual Category Rail & Smart Filters ─────────────────── */}
        <section className="space-y-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search massage, facial, scrub, aromatherapy..."
                className="spa-field pl-10 pr-10"
                aria-label="Search spa treatments"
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
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`spa-button spa-button-sm shrink-0 ${
                showFilters || activeFilterCount > 0 ? "spa-button-ink" : "spa-button-outline"
              }`}
            >
              Duration &amp; Price{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
            </button>
          </div>

          {showFilters && (
            <div className="spa-surface grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
              <div>
                <div className="spa-label">Treatment duration</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { k: "ALL", l: "Any length" },
                    { k: "SHORT", l: "≤ 45 min" },
                    { k: "STANDARD", l: "50 – 75 min" },
                    { k: "EXTENDED", l: "90+ min" },
                  ].map((opt) => (
                    <button
                      key={opt.k}
                      type="button"
                      onClick={() => setDurationFilter(opt.k as typeof durationFilter)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                        durationFilter === opt.k
                          ? "bg-[color:var(--ink)] text-white"
                          : "border border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)]"
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="spa-label">Price range</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { k: "ALL", l: "Any price" },
                    { k: "UNDER_30K", l: "Under ₦30,000" },
                    { k: "30K_70K", l: "₦30k – ₦70k" },
                    { k: "OVER_70K", l: "₦70,000+" },
                  ].map((opt) => (
                    <button
                      key={opt.k}
                      type="button"
                      onClick={() => setPriceFilter(opt.k as typeof priceFilter)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                        priceFilter === opt.k
                          ? "bg-[color:var(--ink)] text-white"
                          : "border border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)]"
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Category Pills */}
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {RITUAL_BUCKETS.map((b) => {
              const count = bucketCounts[b.key] ?? 0;
              if (b.key !== "ALL" && count === 0) return null;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setRitualFilter(b.key)}
                  className={`spa-pill ${ritualFilter === b.key ? "spa-pill-active" : ""}`}
                >
                  {b.label}
                  {count > 0 && (
                    <span className="text-[10px] opacity-70">({count})</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* ── Treatment Cards Grid ─────────────────────────────────── */}
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Treatment Menu</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)] sm:text-3xl">
                {RITUAL_BUCKETS.find((b) => b.key === ritualFilter)?.label || "All Rituals"}
              </h2>
            </div>
            <span className="text-xs font-medium text-[color:var(--muted)]">
              {filtered.length} treatment{filtered.length === 1 ? "" : "s"}
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="spa-surface flex flex-col items-center p-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                <IconLeaf className="h-6 w-6" />
              </span>
              <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                {treatments.length === 0
                  ? "No spa treatments published yet"
                  : "No treatments match your selection"}
              </h3>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-[color:var(--muted)]">
                {treatments.length === 0
                  ? "Our sanctuary menu is being updated. Please check back shortly or reach out to spa reception."
                  : "Try clearing your search or adjusting the ritual category, duration, or price filters."}
              </p>
              {treatments.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setRitualFilter("ALL");
                    setDurationFilter("ALL");
                    setPriceFilter("ALL");
                    setQuery("");
                  }}
                  className="spa-button spa-button-outline spa-button-sm mt-4"
                >
                  Clear all filters
                </button>
              ) : (
                <Link
                  href={spaPortalHref(slug, "/support", { location: locationCode })}
                  className="spa-button spa-button-ink spa-button-sm mt-4"
                >
                  Contact reception
                </Link>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((svc) => {
                const specialists = getQualifiedSpecialists(svc, therapists).slice(0, 3);
                const imgSrc = svc.imageUrl || getServiceFallbackImage(svc);
                const isPopular = popularSet.has(svc.id);
                return (
                  <article
                    key={svc.id}
                    className="spa-surface group flex flex-col overflow-hidden transition hover:border-[color:var(--brand-line)]"
                  >
                    <Link
                      href={spaPortalHref(slug, `/treatments/${svc.id}`, { location: locationCode })}
                      className="relative h-48 w-full overflow-hidden bg-[#efe8da]"
                    >
                      <img
                        src={imgSrc}
                        alt={svc.name}
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
                      <span className="absolute left-3 top-3 rounded-full bg-white/92 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--ink)] backdrop-blur">
                        {svc.categoryName}
                      </span>
                      {isPopular && (
                        <span className="absolute right-3 top-3 rounded-full bg-[#16241e]/85 px-2.5 py-1 text-[10px] font-semibold text-[#e6cfa2] backdrop-blur">
                          Guest favourite
                        </span>
                      )}
                      {svc.patchTestRequiredHours && svc.patchTestRequiredHours > 0 ? (
                        <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-[#f6efe2]/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#6e5220]">
                          <IconShield className="h-3 w-3" /> Patch test {svc.patchTestRequiredHours}h
                        </span>
                      ) : null}
                    </Link>

                    <div className="flex flex-1 flex-col p-4 sm:p-5">
                      <Link
                        href={spaPortalHref(slug, `/treatments/${svc.id}`, { location: locationCode })}
                        className="block"
                      >
                        <h3 className="spa-display text-2xl font-semibold leading-tight text-[color:var(--ink)] group-hover:text-[color:var(--brand-text)]">
                          {svc.name}
                        </h3>
                        {svc.description && (
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[color:var(--muted)]">
                            {svc.description}
                          </p>
                        )}
                      </Link>

                      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[color:var(--muted)]">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <IconClock className="h-3.5 w-3.5 text-[color:var(--champagne)]" />
                          {svc.durationMinutes} min
                        </span>
                        {svc.variants && svc.variants.length > 1 && (
                          <span className="spa-badge spa-badge-soft">
                            {svc.variants.length} options
                          </span>
                        )}
                      </div>

                      {specialists.length > 0 && (
                        <div className="mt-3 flex items-center gap-2 border-t border-[color:var(--line)] pt-3">
                          <div className="flex -space-x-2">
                            {specialists.map((t) => {
                              const initials = t.displayName
                                .split(/\s+/)
                                .map((p) => p[0])
                                .join("")
                                .slice(0, 2)
                                .toUpperCase();
                              return t.consultantPhotoUrl ? (
                                <img
                                  key={t.id}
                                  src={t.consultantPhotoUrl}
                                  alt={t.displayName}
                                  className="h-6 w-6 rounded-full object-cover ring-2 ring-white"
                                />
                              ) : (
                                <span
                                  key={t.id}
                                  className="flex h-6 w-6 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[9px] font-bold text-[color:var(--brand-text)] ring-2 ring-white"
                                >
                                  {initials}
                                </span>
                              );
                            })}
                          </div>
                          <span className="truncate text-[11px] text-[color:var(--muted)]">
                            {specialists.map((t) => t.displayName.split(" ")[0]).join(", ")}
                          </span>
                        </div>
                      )}

                      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                        <div>
                          <span className="block text-[10px] uppercase tracking-wider text-[color:var(--muted)]">
                            {svc.variants && svc.variants.length > 1 ? "From" : "Price"}
                          </span>
                          <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                            {fmtNaira(svc.price)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={spaPortalHref(slug, `/treatments/${svc.id}`, { location: locationCode })}
                            className="spa-button spa-button-outline spa-button-sm px-3"
                          >
                            Details
                          </Link>
                          <Link
                            href={spaPortalHref(slug, "/book", {
                              location: locationCode,
                              serviceId: svc.id,
                              from: "treatments",
                            })}
                            className="spa-button spa-button-ink spa-button-sm px-4"
                          >
                            Book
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

        {/* ── Cross-sell Consultations Banner ──────────────────────── */}
        <section className="spa-ink-panel flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
          <div className="relative z-10 max-w-md">
            <span className="spa-eyebrow text-[#e5cfa4]">Unsure which ritual suits you?</span>
            <h2 className="spa-display mt-1 text-2xl font-semibold text-white sm:text-3xl">
              Begin with a specialist consultation
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-white/75">
              Connect via video, voice, live chat, or in-person for personalized skin &amp; wellness guidance.
            </p>
          </div>
          <Link
            href={spaPortalHref(slug, "/consultations", { location: locationCode })}
            className="spa-button spa-button-light spa-button-sm relative z-10 shrink-0 self-start sm:self-center"
          >
            Meet specialists <IconChevronRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      </div>
    </SpaPortalShell>
  );
}
