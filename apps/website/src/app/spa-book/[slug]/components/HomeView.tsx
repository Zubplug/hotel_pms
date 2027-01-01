"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { SPA_DEPARTMENT_LABELS, type SpaDepartment } from "@hotel-pms/types";
import { FeaturedSpecialistCard, SpecialistProfileModal } from "./SpecialistCard";
import { GiftCardModal } from "./GiftCardModal";
import { GiftCardShowcaseSection } from "./GiftCardShowcaseSection";
import { SupportFloatButton } from "./SupportFloatButton";
import {
  SPA_ASSETS,
  fmtNaira,
  getDisplaySpaName,
  getFirstEnabledHubPath,
  getGreeting,
  getServiceFallbackImage,
  isBarberService,
  isBeautyMaintenanceService,
  isHubCategoryEnabled,
  isSalonBeautyService,
  isSpaTreatmentService,
  spaPortalHref,
  statusBadgeClass,
  type ExploreFilter,
  type LoyaltyProgramPublic,
  type MembershipPlanItem,
  type PackageItem,
  type PortalAppointment,
  type PortalData,
  type PortalTab,
  type RetailProductItem,
  type ServiceItem,
  type SpaInfo,
  type StorefrontCartLine,
  type TherapistItem,
} from "./types";
import {
  IconBag,
  IconCalendar,
  IconChat,
  IconChevronRight,
  IconClock,
  IconCrown,
  IconGem,
  IconGift,
  IconLeaf,
  IconLifeBuoy,
  IconPhone,
  IconPlus,
  IconScissors,
  IconSparkle,
  IconStar,
  IconVideo,
} from "./Icons";

type HomeViewProps = {
  slug: string;
  spa: SpaInfo;
  isInSpaMode: boolean;
  safeZone: string;
  services: ServiceItem[];
  therapists: TherapistItem[];
  packages: PackageItem[];
  membershipPlans: MembershipPlanItem[];
  retailProducts: RetailProductItem[];
  popularServiceIds: string[];
  loyaltyProgram: LoyaltyProgramPublic | null;
  portalData: PortalData | null;
  cart: StorefrontCartLine[];
  onNavigateTab: (tab: PortalTab) => void;
  onExploreCategory: (filter: ExploreFilter) => void;
  onBookService: (service: ServiceItem) => void;
  onOpenServiceDetail: (service: ServiceItem) => void;
  onAddToCart: (line: Omit<StorefrontCartLine, "quantity">) => void;
};

export function HomeView({
  slug,
  spa,
  isInSpaMode,
  safeZone,
  services,
  therapists,
  packages,
  membershipPlans,
  retailProducts,
  popularServiceIds,
  loyaltyProgram,
  portalData,
  cart,
  onNavigateTab,
  onExploreCategory,
  onBookService,
  onOpenServiceDetail,
  onAddToCart,
}: HomeViewProps) {
  const displaySpaName = getDisplaySpaName(spa.name);
  const guestFirstName = portalData?.guest?.firstName?.trim() || null;
  const [activeSpecialist, setActiveSpecialist] = useState<TherapistItem | null>(null);
  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const [showGiftPill, setShowGiftPill] = useState(false);
  const [giftPillDismissed, setGiftPillDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.sessionStorage.getItem(`spa_gift_pill_dismissed_${slug}`) === "1") {
      setGiftPillDismissed(true);
      return;
    }
    const onScroll = () => {
      setShowGiftPill(window.scrollY > 320);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [slug]);

  const counts = useMemo(() => {
    const spaCount = services.filter(isSpaTreatmentService).length;
    const salonCount = services.filter(isSalonBeautyService).length;
    const beautyCount = services.filter((s) => !s.isConsultation && isBeautyMaintenanceService(s)).length;
    const barberCount = services.filter(isBarberService).length;
    const consultCount = services.filter((s) => s.isConsultation).length;
    const offersCount = packages.length + membershipPlans.length;
    return { spaCount, salonCount, beautyCount, barberCount, consultCount, offersCount };
  }, [services, packages.length, membershipPlans.length]);

  const upcomingAppointment = useMemo<PortalAppointment | null>(() => {
    if (!portalData?.appointments?.length) return null;
    const now = Date.now();
    const upcoming = portalData.appointments
      .filter(
        (a) =>
          ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(a.status.toUpperCase()) &&
          new Date(a.scheduledEnd).getTime() >= now - 30 * 60_000,
      )
      .sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime());
    return upcoming[0] ?? null;
  }, [portalData]);

  const featuredTreatments = useMemo(() => {
    const nonConsult = services.filter((s) => !s.isConsultation);
    const pool = nonConsult.length ? nonConsult : services;
    const withImages = pool.filter((s) => Boolean(s.imageUrl));
    const rest = pool.filter((s) => !s.imageUrl);
    return [...withImages, ...rest].slice(0, 6);
  }, [services]);

  const recommendedServices = useMemo(() => {
    const pastDepartments = new Set<string>();
    const pastServiceIds = new Set<string>();
    for (const appt of portalData?.appointments ?? []) {
      for (const t of appt.treatments) {
        if (t.department) pastDepartments.add(t.department.toUpperCase());
        if (t.spaServiceId) pastServiceIds.add(t.spaServiceId);
      }
    }

    const popularRank = new Map(popularServiceIds.map((id, idx) => [id, idx]));
    const scored = services.map((s) => {
      let score = 0;
      let reason = "Signature selection";
      if (popularRank.has(s.id)) {
        score += 100 - (popularRank.get(s.id) ?? 0);
        reason = "Popular with guests";
      }
      if (s.department && pastDepartments.has(s.department.toUpperCase()) && !pastServiceIds.has(s.id)) {
        score += 40;
        reason = "Picked for you";
      } else if (pastServiceIds.has(s.id)) {
        score += 20;
        reason = "Book again";
      }
      if (s.imageUrl) score += 5;
      return { service: s, score, reason };
    });

    const featuredIds = new Set(featuredTreatments.slice(0, 3).map((f) => f.id));
    const prioritized = scored
      .sort((a, b) => b.score - a.score)
      .filter((item) => !featuredIds.has(item.service.id));
    return (prioritized.length >= 2 ? prioritized : scored).slice(0, 4);
  }, [services, popularServiceIds, portalData, featuredTreatments]);

  const offers = useMemo(() => {
    const pkgCards = packages.slice(0, 3).map((p) => ({
      kind: "PACKAGE" as const,
      id: p.id,
      title: p.name,
      subtitle: `${p.totalCredits} session${p.totalCredits === 1 ? "" : "s"} · Valid ${p.validityDays} days`,
      description: p.description,
      badge: "Package",
      price: p.price,
      priceSuffix: "",
    }));
    const mbrCards = membershipPlans.slice(0, 3).map((m) => ({
      kind: "MEMBERSHIP" as const,
      id: m.id,
      title: m.name,
      subtitle: `${m.includedCreditsPerCycle} credits / ${m.billingCycle.toLowerCase()}`,
      description: m.description,
      badge: m.discountPercent > 0 ? `${m.discountPercent}% Member Savings` : "Membership",
      price: m.price,
      priceSuffix: ` / ${m.billingCycle.toLowerCase()}`,
    }));
    return [...pkgCards, ...mbrCards].slice(0, 6);
  }, [packages, membershipPlans]);

  const activeLoyalty = portalData?.loyalty?.program ?? loyaltyProgram;
  const upcomingCount = portalData?.appointments?.filter((a) =>
    ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(a.status.toUpperCase()),
  ).length ?? 0;

  return (
    <div className="space-y-6 pb-4 sm:space-y-8">
      {/* ── A. Premium Welcome Banner ────────────────────────────────── */}
      <section className="spa-rise relative overflow-hidden rounded-[28px] shadow-[0_24px_56px_-28px_rgba(16,32,26,0.55)]">
        <img
          src={spa.heroImageUrl || SPA_ASSETS.hero}
          alt={displaySpaName}
          className="absolute inset-0 h-full w-full object-cover"
          loading="eager"
          onError={(e) => {
            if (e.currentTarget.src !== SPA_ASSETS.hero) {
              e.currentTarget.src = SPA_ASSETS.hero;
            }
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0e1b16]/90 via-[#0e1b16]/45 to-[#0e1b16]/15"
        />
        <div className="relative flex min-h-[260px] flex-col justify-between gap-6 p-5 sm:min-h-[300px] sm:gap-8 sm:p-8 lg:min-h-[340px] lg:p-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="spa-badge spa-badge-dark max-w-full whitespace-normal text-left">
              <IconLeaf className="h-3 w-3 shrink-0 text-[#e6cfa2]" />
              <span>{isInSpaMode ? `In-Spa · ${safeZone || "Sanctuary Menu"}` : displaySpaName}</span>
            </span>
            {portalData?.authenticated && activeLoyalty?.isEnabled && portalData.loyalty?.account && (
              <button
                type="button"
                onClick={() => onNavigateTab("PROFILE")}
                className="spa-badge spa-badge-dark hover:bg-white/20 transition"
              >
                <IconCrown className="h-3 w-3 shrink-0 text-[#e6cfa2]" />
                {portalData.loyalty.account.pointsBalance.toLocaleString()} pts · {portalData.loyalty.account.tierName}
              </button>
            )}
          </div>

          <div className="max-w-xl">
            <p className="text-xs font-medium tracking-wide text-[#ead8b5] sm:text-sm">
              {guestFirstName ? `${getGreeting()}, ${guestFirstName}` : `${getGreeting()} · Welcome`}
            </p>
            <h1 className="spa-display mt-1 text-[2rem] font-semibold leading-[1.03] text-[#fffdf9] sm:text-[2.75rem] lg:text-5xl">
              Your quiet ritual starts here.
            </h1>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-white/85 sm:text-sm">
              {(() => {
                const offerings: string[] = [];
                if (isHubCategoryEnabled(spa, "TREATMENTS")) offerings.push("spa treatments");
                if (isHubCategoryEnabled(spa, "PRODUCTS")) offerings.push("skincare essentials");
                if (isHubCategoryEnabled(spa, "CONSULTATIONS")) offerings.push("specialist consultations");
                if (isHubCategoryEnabled(spa, "SALON")) offerings.push("salon services");
                if (isHubCategoryEnabled(spa, "BEAUTY_MAINTENANCE")) offerings.push("beauty care");
                if (isHubCategoryEnabled(spa, "BARBER")) offerings.push("grooming");
                if (isHubCategoryEnabled(spa, "PACKAGES")) offerings.push("curated packages");
                if (offerings.length === 0) {
                  return "Experience restorative care tailored to your comfort — all in one calm place.";
                }
                if (offerings.length === 1) {
                  return `Discover ${offerings[0]} tailored to your comfort — all in one calm place.`;
                }
                const list = `${offerings.slice(0, -1).join(", ")} and ${offerings[offerings.length - 1]}`;
                return `Discover ${list} — all in one calm place.`;
              })()}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {(() => {
                const primaryPath = isHubCategoryEnabled(spa, "TREATMENTS")
                  ? "/treatments"
                  : getFirstEnabledHubPath(spa);
                if (!primaryPath) return null;
                return (
                  <Link
                    href={spaPortalHref(slug, primaryPath, { location: spa.code })}
                    className="spa-button spa-button-light spa-button-sm px-5"
                  >
                    <IconSparkle className="h-3.5 w-3.5" />{" "}
                    {isHubCategoryEnabled(spa, "TREATMENTS") ? "Book a treatment" : "Explore services"}
                  </Link>
                );
              })()}
              {isHubCategoryEnabled(spa, "PRODUCTS") && (
                <Link
                  href={spaPortalHref(slug, "/products", { location: spa.code })}
                  className="spa-button spa-button-ghost-light spa-button-sm px-4"
                >
                  Products <IconChevronRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Slim E-Gift Card Strip (High Visibility, Zero Clutter) ──── */}
      <button
        type="button"
        onClick={() => setGiftModalOpen(true)}
        className="spa-surface spa-rise group flex w-full items-center justify-between gap-3 border-[color:var(--champagne-line)] bg-[linear-gradient(135deg,#f8f1e4_0%,#ffffff_65%,#eef5f2_100%)] px-4 py-3 text-left transition hover:border-[color:var(--champagne)] hover:shadow-md sm:px-5"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[color:var(--champagne)]/15 text-[color:var(--champagne)]">
            <IconGift className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[color:var(--ink)] sm:text-[13px]">
              Send an Instant E-Gift Card
            </p>
            <p className="truncate text-[11px] text-[color:var(--muted)]">
              Birthdays, Mother&apos;s Day &amp; thank-you treats — delivered digitally in seconds.
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[color:var(--ink)] px-3 py-1.5 text-[11px] font-semibold text-white transition group-hover:opacity-90">
          Gift Now
          <IconChevronRight className="h-3.5 w-3.5" />
        </span>
      </button>

      {/* ── F. Upcoming Appointment (Logged-in Customers) ────────────── */}
      {upcomingAppointment && (
        <section className="spa-ink-panel spa-rise p-5 sm:p-6">
          <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="spa-eyebrow text-[#e5cfa4]">Next appointment</span>
                <span className={statusBadgeClass(upcomingAppointment.status)}>
                  {upcomingAppointment.status.replace(/_/g, " ")}
                </span>
              </div>
              <h2 className="spa-display mt-1.5 truncate text-2xl font-semibold text-white">
                {upcomingAppointment.treatments[0]?.name || "Spa Reservation"}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/75">
                <span className="inline-flex items-center gap-1.5">
                  <IconCalendar className="h-3.5 w-3.5 text-[#e5cfa4]" />
                  {new Date(upcomingAppointment.scheduledStart).toLocaleString([], {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
                {upcomingAppointment.treatments[0]?.therapist && (
                  <span>with {upcomingAppointment.treatments[0].therapist}</span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {upcomingAppointment.consultationRoom &&
                !["ENDED", "CANCELLED", "NO_SHOW"].includes(upcomingAppointment.consultationRoom.status) && (
                  <a
                    href={`/spa-book/${encodeURIComponent(slug)}/consultations/${upcomingAppointment.consultationRoom.id}/waiting${upcomingAppointment.consultationRoom.accessToken ? `?token=${encodeURIComponent(upcomingAppointment.consultationRoom.accessToken)}` : ""}`}
                    className="spa-button spa-button-light spa-button-sm"
                  >
                    <IconVideo className="h-3.5 w-3.5" /> Join consult
                  </a>
                )}
              <Link
                href={spaPortalHref(slug, "/my-bookings", { location: spa.code })}
                className="spa-button spa-button-ghost-light spa-button-sm"
              >
                View booking <IconChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* ── B. Quick Service Selection (Per-Spa Enabled Categories) ──── */}
      <section aria-labelledby="quick-services-heading" className="spa-rise">
        <div className="mb-3.5 flex items-end justify-between gap-3">
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">Service hub</span>
            <h2 id="quick-services-heading" className="spa-display mt-0.5 text-[1.65rem] font-semibold leading-tight text-[color:var(--ink)] sm:text-3xl">
              How may we care for you?
            </h2>
          </div>
          {getFirstEnabledHubPath(spa) && (
            <Link
              href={spaPortalHref(slug, getFirstEnabledHubPath(spa)!, { location: spa.code })}
              className="hidden items-center gap-1 text-xs font-semibold text-[color:var(--brand-text)] hover:underline sm:inline-flex"
            >
              Explore menu <IconChevronRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {(() => {
          const showTreatments = isHubCategoryEnabled(spa, "TREATMENTS");
          const showProducts = isHubCategoryEnabled(spa, "PRODUCTS");
          const showConsult = isHubCategoryEnabled(spa, "CONSULTATIONS");
          const showSalon = isHubCategoryEnabled(spa, "SALON");
          const showBeauty = isHubCategoryEnabled(spa, "BEAUTY_MAINTENANCE");
          const showBarber = isHubCategoryEnabled(spa, "BARBER");
          const showPackages = isHubCategoryEnabled(spa, "PACKAGES");
          const visibleImageCount =
            Number(showTreatments) +
            Number(showProducts) +
            Number(showConsult) +
            Number(showSalon) +
            Number(showBeauty) +
            Number(showBarber) +
            Number(showPackages);
          const packagesFullMobile = showPackages && visibleImageCount % 2 === 1;
          const desktopCols = visibleImageCount + 2 === 8 ? "lg:grid-cols-4" : "lg:grid-cols-3";

          const hubSrc = (key: keyof NonNullable<typeof spa.hubImages>, fallback: string) =>
            spa.hubImages?.[key] || fallback;
          const hubImgError = (fallback: string) => (e: React.SyntheticEvent<HTMLImageElement>) => {
            if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
          };

          return (
            <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${desktopCols}`}>
              {/* 1. Spa Treatments */}
              {showTreatments && (
                <Link
                  href={spaPortalHref(slug, "/treatments", { location: spa.code })}
                  id="home-cat-treatments"
                  className="spa-cat-tile group"
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#efe8da] sm:h-36">
                    <img
                      src={hubSrc("TREATMENTS", SPA_ASSETS.treatments)}
                      alt="Spa Treatments"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="eager"
                      onError={hubImgError(SPA_ASSETS.treatments)}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
                    <span className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[color:var(--brand-text)] shadow-sm backdrop-blur">
                      <IconLeaf className="h-4 w-4" />
                    </span>
                    {counts.spaCount > 0 && (
                      <span className="absolute bottom-2 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        {counts.spaCount}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Spa Treatments</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[color:var(--muted)]">
                      Massages, facials, scrubs &amp; wellness rituals
                    </span>
                  </div>
                </Link>
              )}

              {/* 2. Products */}
              {showProducts && (
                <Link
                  href={spaPortalHref(slug, "/products", { location: spa.code })}
                  id="home-cat-products"
                  className="spa-cat-tile group"
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#efe8da] sm:h-36">
                    <img
                      src={hubSrc("PRODUCTS", SPA_ASSETS.products)}
                      alt="Skincare and Retail Products"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="eager"
                      onError={hubImgError(SPA_ASSETS.products)}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
                    <span className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[color:var(--brand-text)] shadow-sm backdrop-blur">
                      <IconBag className="h-4 w-4" />
                    </span>
                    {retailProducts.length > 0 && (
                      <span className="absolute bottom-2 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        {retailProducts.length}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Products</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[color:var(--muted)]">
                      Skincare, beauty &amp; curated retail essentials
                    </span>
                  </div>
                </Link>
              )}

              {/* 3. Consultation */}
              {showConsult && (
                <Link
                  href={spaPortalHref(slug, "/consultations", { location: spa.code })}
                  id="home-cat-consultation"
                  className="spa-cat-tile group"
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#efe8da] sm:h-36">
                    <img
                      src={hubSrc("CONSULTATIONS", SPA_ASSETS.consultation)}
                      alt="Specialist Consultation"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="eager"
                      onError={hubImgError(SPA_ASSETS.consultation)}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
                    <span className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[color:var(--brand-text)] shadow-sm backdrop-blur">
                      <IconChat className="h-4 w-4" />
                    </span>
                    {counts.consultCount > 0 && (
                      <span className="absolute bottom-2 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        {counts.consultCount}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Consultation</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[color:var(--muted)]">
                      Virtual video, chat or in-person specialists
                    </span>
                  </div>
                </Link>
              )}

              {/* 4. Salon & Beauty */}
              {showSalon && (
                <Link
                  href={spaPortalHref(slug, "/salon", { location: spa.code })}
                  id="home-cat-salon"
                  className="spa-cat-tile group"
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#f5ebe5] sm:h-36">
                    <img
                      src={hubSrc("SALON", SPA_ASSETS.salon)}
                      alt="Salon and Beauty"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="lazy"
                      onError={hubImgError(SPA_ASSETS.salon)}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
                    <span className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[#8a5646] shadow-sm backdrop-blur">
                      <IconSparkle className="h-4 w-4" />
                    </span>
                    {counts.salonCount > 0 && (
                      <span className="absolute bottom-2 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        {counts.salonCount}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Salon &amp; Beauty</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[color:var(--muted)]">
                      Hair styling, treatments, makeup &amp; beauty care
                    </span>
                  </div>
                </Link>
              )}

              {/* 5. Beauty & Maintenance */}
              {showBeauty && (
                <Link
                  href={spaPortalHref(slug, "/beauty-maintenance", { location: spa.code })}
                  id="home-cat-beauty-maintenance"
                  className="spa-cat-tile group"
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#f5ebee] sm:h-36">
                    <img
                      src={hubSrc("BEAUTY_MAINTENANCE", SPA_ASSETS.beautyMaintenance)}
                      alt="Beauty and Maintenance"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="lazy"
                      onError={hubImgError(SPA_ASSETS.beautyMaintenance)}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/32 via-transparent to-transparent" />
                    <span className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[#864556] shadow-sm backdrop-blur">
                      <IconGem className="h-4 w-4" />
                    </span>
                    {counts.beautyCount > 0 && (
                      <span className="absolute bottom-2 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        {counts.beautyCount}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Beauty &amp; Maintenance</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[color:var(--muted)]">
                      Pedicure, manicure, nail fixing, lashes &amp; brow tinting
                    </span>
                  </div>
                </Link>
              )}

              {/* 6. Barber Services */}
              {showBarber && (
                <Link
                  href={spaPortalHref(slug, "/barber", { location: spa.code })}
                  id="home-cat-barber"
                  className="spa-cat-tile group"
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#2b2018] sm:h-36">
                    <img
                      src={hubSrc("BARBER", SPA_ASSETS.barber)}
                      alt="Barber Services"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="lazy"
                      onError={hubImgError(SPA_ASSETS.barber)}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
                    <span className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[#5c3e26] shadow-sm backdrop-blur">
                      <IconScissors className="h-4 w-4" />
                    </span>
                    {counts.barberCount > 0 && (
                      <span className="absolute bottom-2 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        {counts.barberCount}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Barber Services</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[color:var(--muted)]">
                      Precision cuts, grooming &amp; beard sculpting
                    </span>
                  </div>
                </Link>
              )}

              {/* 7. Packages & Memberships */}
              {showPackages && (
                <Link
                  href={spaPortalHref(slug, "/packages", { location: spa.code })}
                  id="home-cat-packages"
                  className={`spa-cat-tile group ${
                    packagesFullMobile ? "col-span-2 flex-row lg:col-span-1 lg:flex-col" : ""
                  }`}
                >
                  <div
                    className={`relative overflow-hidden bg-[#efe8da] ${
                      packagesFullMobile
                        ? "h-auto w-[42%] shrink-0 lg:h-36 lg:w-full"
                        : "h-28 w-full sm:h-36"
                    }`}
                  >
                    <img
                      src={hubSrc("PACKAGES", SPA_ASSETS.packages)}
                      alt="Packages and Memberships"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="lazy"
                      onError={hubImgError(SPA_ASSETS.packages)}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/28 via-transparent to-transparent" />
                    <span className="absolute left-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/92 text-[#805f24] shadow-sm backdrop-blur">
                      <IconGift className="h-4 w-4" />
                    </span>
                    {counts.offersCount > 0 && (
                      <span className="absolute bottom-2 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        {counts.offersCount}
                      </span>
                    )}
                  </div>
                  <div
                    className={`flex flex-1 flex-col p-3.5 ${
                      packagesFullMobile ? "justify-center lg:justify-start" : ""
                    }`}
                  >
                    <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Packages &amp; VIP</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[color:var(--muted)]">
                      Bundles, memberships &amp; special offers
                    </span>
                  </div>
                </Link>
              )}

          {/* 8. My Bookings */}
          <Link
            href={spaPortalHref(slug, "/my-bookings", { location: spa.code })}
            id="home-cat-bookings"
            className="spa-cat-tile group bg-[linear-gradient(155deg,#ffffff_0%,#f1f6f4_100%)] p-3.5"
          >
            <div className="flex items-start justify-between">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                <IconCalendar className="h-5 w-5" />
              </span>
              {upcomingCount > 0 ? (
                <span className="spa-badge spa-badge-success">{upcomingCount} upcoming</span>
              ) : (
                <IconChevronRight className="h-4 w-4 text-[color:var(--muted-light)] transition group-hover:translate-x-0.5" />
              )}
            </div>
            <div className="mt-4 flex flex-1 flex-col justify-end">
              <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">My Bookings</span>
              <span className="mt-0.5 text-[11px] leading-snug text-[color:var(--muted)]">
                Upcoming visits, history &amp; reschedule
              </span>
            </div>
          </Link>

              {/* 9. Support */}
              <Link
                href={spaPortalHref(slug, "/support", { location: spa.code })}
                id="home-cat-support"
                className="spa-cat-tile group bg-[linear-gradient(155deg,#ffffff_0%,#f7f1e7_100%)] p-3.5"
              >
                <div className="flex items-start justify-between">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[color:var(--champagne-soft)] text-[#7c5c22]">
                    <IconLifeBuoy className="h-5 w-5" />
                  </span>
                  <IconChevronRight className="h-4 w-4 text-[color:var(--muted-light)] transition group-hover:translate-x-0.5" />
                </div>
                <div className="mt-4 flex flex-1 flex-col justify-end">
                  <span className="text-[14px] font-bold leading-snug text-[color:var(--ink)]">Support</span>
                  <span className="mt-0.5 text-[11px] leading-snug text-[color:var(--muted)]">
                    Call reception, get help or message us
                  </span>
                </div>
              </Link>
            </div>
          );
        })()}
      </section>

      {/* ── C. Featured Treatments ───────────────────────────────────── */}
      {featuredTreatments.length > 0 && (
        <section aria-labelledby="featured-treatments-heading" className="spa-rise">
          <div className="mb-3.5 flex items-end justify-between gap-3">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Curated menu</span>
              <h2 id="featured-treatments-heading" className="spa-display mt-0.5 text-[1.65rem] font-semibold leading-tight sm:text-3xl">
                Featured treatments
              </h2>
            </div>
            <Link
              href={spaPortalHref(slug, "/treatments", { location: spa.code })}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[color:var(--brand-text)] hover:underline"
            >
              See all <IconChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="spa-scroll-snap no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
            {featuredTreatments.map((svc) => {
              const deptLabel =
                SPA_DEPARTMENT_LABELS[(svc.department?.toUpperCase() || "SPA") as SpaDepartment] || svc.categoryName;
              const imgSrc = svc.imageUrl || getServiceFallbackImage(svc);
              return (
                <article
                  key={svc.id}
                  className="spa-surface group flex w-[76vw] max-w-[300px] shrink-0 flex-col overflow-hidden sm:w-auto sm:max-w-none"
                >
                  <button
                    type="button"
                    onClick={() => onOpenServiceDetail(svc)}
                    className="relative h-40 w-full overflow-hidden bg-[#efe8da] text-left sm:h-44"
                  >
                    <img
                      src={imgSrc}
                      alt={svc.name}
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="lazy"
                    />
                    <span className="absolute left-3 top-3 rounded-full bg-white/92 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--ink)] backdrop-blur">
                      {deptLabel}
                    </span>
                  </button>
                  <div className="flex flex-1 flex-col p-4">
                    <button type="button" onClick={() => onOpenServiceDetail(svc)} className="text-left">
                      <h3 className="line-clamp-1 text-[15px] font-bold text-[color:var(--ink)]">{svc.name}</h3>
                      {svc.description && (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[color:var(--muted)]">
                          {svc.description}
                        </p>
                      )}
                    </button>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-3.5">
                      <div>
                        <div className="text-[15px] font-bold tabular-nums text-[color:var(--ink)]">
                          {fmtNaira(svc.price)}
                        </div>
                        <div className="inline-flex items-center gap-1 text-[11px] text-[color:var(--muted)]">
                          <IconClock className="h-3 w-3" /> {svc.durationMinutes} min
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onBookService(svc)}
                        className="spa-button spa-button-ink spa-button-sm px-4"
                      >
                        Book
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ── Dedicated E-Gift Cards Showcase (Elevated Placement) ────── */}
      <GiftCardShowcaseSection
        slug={slug}
        spaName={displaySpaName}
        locationCode={spa.code}
      />

      {/* ── D. Special Offers & Packages ─────────────────────────────── */}
      {offers.length > 0 && (
        <section aria-labelledby="special-offers-heading" className="spa-rise">
          <div className="mb-3.5 flex items-end justify-between gap-3">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Privileges</span>
              <h2 id="special-offers-heading" className="spa-display mt-0.5 text-[1.65rem] font-semibold leading-tight sm:text-3xl">
                Special offers &amp; packages
              </h2>
            </div>
            <Link
              href={spaPortalHref(slug, "/packages", { location: spa.code })}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[color:var(--brand-text)] hover:underline"
            >
              All offers <IconChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="spa-scroll-snap no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
            {offers.map((offer) => {
              const inBag = cart.find((c) => c.type === offer.kind && c.id === offer.id)?.quantity ?? 0;
              return (
                <div
                  key={`${offer.kind}-${offer.id}`}
                  className="spa-surface flex w-[80vw] max-w-[320px] shrink-0 flex-col justify-between gap-4 bg-[linear-gradient(160deg,#ffffff_0%,#f8f2e7_100%)] p-5 sm:w-auto sm:max-w-none"
                >
                  <div>
                    <span className={offer.kind === "MEMBERSHIP" ? "spa-badge spa-badge-gold" : "spa-badge spa-badge-soft"}>
                      {offer.kind === "MEMBERSHIP" ? <IconCrown className="h-3 w-3" /> : <IconGift className="h-3 w-3" />}
                      {offer.badge}
                    </span>
                    <h3 className="spa-display mt-2.5 text-2xl font-semibold leading-tight text-[color:var(--ink)]">
                      {offer.title}
                    </h3>
                    <p className="mt-1 text-xs font-medium text-[color:var(--brand-text)]">{offer.subtitle}</p>
                    {offer.description && (
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[color:var(--muted)]">
                        {offer.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[color:var(--line)] pt-3.5">
                    <div>
                      <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                        {fmtNaira(offer.price)}
                      </span>
                      {offer.priceSuffix && (
                        <span className="text-[11px] text-[color:var(--muted)]">{offer.priceSuffix}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onAddToCart({
                          type: offer.kind,
                          id: offer.id,
                          name: offer.title,
                          unitPrice: offer.price,
                        });
                        onNavigateTab("SHOP");
                      }}
                      className="spa-button spa-button-ink spa-button-sm"
                    >
                      <IconPlus className="h-3.5 w-3.5" /> {inBag > 0 ? `In bag (${inBag})` : "Get offer"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ── E. Recommended Services ──────────────────────────────────── */}
      {recommendedServices.length > 0 && (
        <section aria-labelledby="recommended-heading" className="spa-rise">
          <div className="mb-3.5">
            <span className="spa-eyebrow text-[color:var(--champagne)]">
              {portalData?.authenticated ? "Tailored to you" : "Guest favourites"}
            </span>
            <h2 id="recommended-heading" className="spa-display mt-0.5 text-[1.65rem] font-semibold leading-tight sm:text-3xl">
              Recommended for you
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {recommendedServices.map(({ service, reason }) => (
              <div
                key={service.id}
                className="spa-surface flex min-w-0 items-center gap-3 overflow-hidden p-3 transition hover:border-[color:var(--brand-line)] sm:gap-3.5"
              >
                <button
                  type="button"
                  onClick={() => onOpenServiceDetail(service)}
                  className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-[#efe8da] sm:h-20 sm:w-20"
                >
                  <img
                    src={service.imageUrl || getServiceFallbackImage(service)}
                    alt={service.name}
                    className="h-full w-full object-cover"
                    loading="lazy"
                    onError={(e) => {
                      const fallback = getServiceFallbackImage(service);
                      if (e.currentTarget.src !== fallback) {
                        e.currentTarget.src = fallback;
                      }
                    }}
                  />
                </button>
                <div className="min-w-0 flex-1 overflow-hidden">
                  <span className="block truncate text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                    {reason}
                  </span>
                  <button type="button" onClick={() => onOpenServiceDetail(service)} className="block w-full min-w-0 text-left">
                    <h3 className="truncate text-sm font-bold text-[color:var(--ink)]">{service.name}</h3>
                  </button>
                  <div className="mt-1 flex items-center gap-2 text-xs text-[color:var(--muted)]">
                    <span className="font-semibold tabular-nums text-[color:var(--ink)]">{fmtNaira(service.price)}</span>
                    <span>·</span>
                    <span className="shrink-0">{service.durationMinutes} min</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onBookService(service)}
                  className="spa-button spa-button-soft spa-button-sm shrink-0 px-3"
                >
                  Book
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Specialists Strip ────────────────────────────────────────── */}
      {therapists.length > 0 && (
        <section className="spa-rise">
          <div className="mb-3.5 flex items-end justify-between gap-3">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">Our experts</span>
              <h2 className="spa-display mt-0.5 text-[1.65rem] font-semibold leading-tight sm:text-3xl">
                Meet the specialists
              </h2>
            </div>
            {isHubCategoryEnabled(spa, "CONSULTATIONS") && (
              <Link
                href={spaPortalHref(slug, "/consultations", { location: spa.code })}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[color:var(--brand-text)] hover:underline"
              >
                Consult <IconChevronRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
          <div className="spa-scroll-snap no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-3 xl:grid-cols-4">
            {therapists.slice(0, 8).map((t) => (
              <FeaturedSpecialistCard
                key={t.id}
                therapist={t}
                services={services}
                onSelect={(selected) => setActiveSpecialist(selected)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── Join Our Mobile Specialist Team (MOBILE_ONLY) ────────────── */}
      {spa.operatingMode === "MOBILE_ONLY" && (
        <section className="spa-surface spa-rise flex flex-col gap-4 border-[color:var(--brand-line)] bg-[linear-gradient(135deg,#eef5f2_0%,#ffffff_100%)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="max-w-md">
            <span className="spa-eyebrow text-[color:var(--brand-text)]">Careers &amp; Partners</span>
            <h3 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
              Are you a therapist, stylist or barber?
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
              Choose your city zone, accept mobile bookings near you, and earn commission on every completed visit.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/spa-book/${encodeURIComponent(slug)}/apply`}
              className="spa-button spa-button-brand spa-button-sm"
            >
              Apply as a Specialist <IconChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      )}

      {/* ── Concierge / Support Quick Banner ─────────────────────────── */}
      <section className="spa-surface spa-rise flex flex-col gap-4 bg-[linear-gradient(135deg,#f6efe2_0%,#ffffff_100%)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="max-w-md">
          <span className="spa-eyebrow text-[#7c5c22]">Concierge assistance</span>
          <h3 className="spa-display mt-1 text-2xl font-semibold text-[color:var(--ink)]">
            Need help choosing a ritual?
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">
            Speak with our sanctuary reception or book a private consultation for tailored recommendations.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {spa.phone && (
            <a href={`tel:${spa.phone}`} className="spa-button spa-button-outline spa-button-sm">
              <IconPhone className="h-3.5 w-3.5" /> Call spa
            </a>
          )}
          <button
            type="button"
            onClick={() => onNavigateTab("SUPPORT")}
            className="spa-button spa-button-ink spa-button-sm"
          >
            <IconLifeBuoy className="h-3.5 w-3.5" /> Contact support
          </button>
        </div>
      </section>

      <SpecialistProfileModal
        therapist={activeSpecialist}
        services={services}
        onClose={() => setActiveSpecialist(null)}
        onBook={(service) => onBookService(service)}
      />

      <SupportFloatButton
        slug={slug}
        spaName={displaySpaName}
        phone={spa.phone}
        email={spa.email}
        locationCode={spa.code}
        hidden={giftModalOpen}
      />

      {showGiftPill && !giftPillDismissed && !giftModalOpen && (
        <div className="fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom))] right-4 z-[38] flex min-h-[46px] items-center gap-1 rounded-full border border-[color:var(--champagne-line)] bg-[color:var(--ink)] p-1 pl-2 text-white shadow-[0_14px_34px_-10px_rgba(16,32,26,0.65)] md:bottom-7 md:right-7 md:min-h-[50px]">
          <button
            type="button"
            onClick={() => setGiftModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-full px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-90"
          >
            <IconGift className="h-3.5 w-3.5 text-[#e6cfa2]" />
            <span>Gift Card</span>
          </button>
          <button
            type="button"
            aria-label="Dismiss gift card shortcut"
            onClick={() => {
              setGiftPillDismissed(true);
              try {
                window.sessionStorage.setItem(`spa_gift_pill_dismissed_${slug}`, "1");
              } catch {
                // ignore storage errors
              }
            }}
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/65 transition hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      <GiftCardModal
        open={giftModalOpen}
        onClose={() => setGiftModalOpen(false)}
        slug={slug}
        spaName={displaySpaName}
      />
    </div>
  );
}
