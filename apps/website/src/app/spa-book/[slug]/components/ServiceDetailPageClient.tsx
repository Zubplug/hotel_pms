"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { computeSpaServiceSelectionPricing, resolveSpaVariantUnitPrice } from "@hotel-pms/types";
import {
  DELIVERY_MODE_META,
  extractTherapistExperience,
  fmtNaira,
  formatWorkingDaysSummary,
  getQualifiedSpecialists,
  getServiceFallbackImage,
  spaPortalHref,
  type DeliveryMode,
  type ServiceItem,
  type SpaInfo,
  type TherapistItem,
} from "./types";
import { SpaPortalShell, type SpaNavKey, type SpaPortalTheme } from "./SpaPortalShell";
import { SpecialistAvatar, SpecialistProfileModal } from "./SpecialistCard";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import {
  IconCalendar,
  IconCheck,
  IconClock,
  IconShield,
  IconStar,
  IconVideo,
} from "./Icons";

type ServiceDetailPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  service: ServiceItem;
  therapists: TherapistItem[];
  relatedServices: ServiceItem[];
  categoryKey: "treatments" | "salon" | "beauty-maintenance" | "barber";
  initialTherapistId?: string | null;
};

const CATEGORY_META: Record<
  "treatments" | "salon" | "beauty-maintenance" | "barber",
  { nav: SpaNavKey; theme: SpaPortalTheme; eyebrow: string; backLabel: string; ctaLabel: string }
> = {
  treatments: {
    nav: "TREATMENTS",
    theme: "default",
    eyebrow: "Spa Treatments",
    backLabel: "Back to Spa Treatments",
    ctaLabel: "Book now",
  },
  salon: {
    nav: "SALON",
    theme: "salon",
    eyebrow: "Salon & Beauty",
    backLabel: "Back to Salon & Beauty",
    ctaLabel: "Book service",
  },
  "beauty-maintenance": {
    nav: "BEAUTY_MAINTENANCE",
    theme: "beauty",
    eyebrow: "Beauty & Maintenance",
    backLabel: "Back to Beauty & Maintenance",
    ctaLabel: "Book session",
  },
  barber: {
    nav: "BARBER",
    theme: "barber",
    eyebrow: "Barber Services",
    backLabel: "Back to Barber Lounge",
    ctaLabel: "Book chair",
  },
};

export function ServiceDetailPageClient({
  slug,
  locationCode,
  spa,
  locations,
  service,
  therapists,
  relatedServices,
  categoryKey,
  initialTherapistId,
}: ServiceDetailPageClientProps) {
  const meta = CATEGORY_META[categoryKey];
  const router = useRouter();
  const [profileSpecialist, setProfileSpecialist] = useState<TherapistItem | null>(null);
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const defaultVariant =
    service.variants?.find((v) => v.isDefault) ?? service.variants?.[0] ?? null;
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    defaultVariant?.id ?? null,
  );
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [selectedTherapistId, setSelectedTherapistId] = useState<string>(
    initialTherapistId || "",
  );

  const activeVariant =
    (selectedVariantId
      ? service.variants?.find((v) => v.id === selectedVariantId)
      : defaultVariant) ?? null;

  const availableAddons = useMemo(
    () => (service.addons ?? []).filter((a) => !a.variantId || a.variantId === activeVariant?.id),
    [service.addons, activeVariant?.id],
  );
  const selectedAddons = availableAddons.filter((a) => selectedAddonIds.includes(a.id));

  const pricing = computeSpaServiceSelectionPricing({
    basePrice: Number(service.price),
    baseDurationMinutes: Number(service.durationMinutes),
    variant: activeVariant
      ? {
          id: activeVariant.id,
          name: activeVariant.name,
          price: activeVariant.price,
          durationMinutes: activeVariant.durationMinutes,
          bufferMinutes: activeVariant.bufferMinutes,
        }
      : null,
    addons: selectedAddons.map((a) => ({
      id: a.id,
      name: a.name,
      price: a.price,
      durationMinutes: a.durationMinutes,
    })),
  });

  const qualifiedSpecialists = useMemo(
    () => getQualifiedSpecialists(service, therapists),
    [service, therapists],
  );

  const supportsHotelGuests = spa.propertyType !== "STANDALONE_SPA";
  const deliveryModes = (service.supportedDeliveryModes ?? ["IN_SPA"]).filter(
    (m): m is DeliveryMode =>
      m in DELIVERY_MODE_META && (supportsHotelGuests || m !== "HOTEL_ROOM"),
  );

  const imgSrc = service.imageUrl || getServiceFallbackImage(service);
  const effectivePatchHours = activeVariant?.patchTestRequiredHours ?? service.patchTestRequiredHours ?? 0;

  const bookHref = spaPortalHref(slug, "/book", {
    location: locationCode,
    serviceId: service.id,
    variantId: activeVariant?.id || undefined,
    addonIds: selectedAddonIds.length > 0 ? selectedAddonIds.join(",") : undefined,
    therapistId: selectedTherapistId || undefined,
    from: categoryKey,
  });

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav={meta.nav}
      theme={meta.theme}
      pageEyebrow={meta.eyebrow}
      pageTitle={service.name}
      backHref={spaPortalHref(slug, `/${categoryKey}`, { location: locationCode })}
      backLabel={meta.backLabel}
      hideFab
      extraBottomPadding
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-6 pb-8 sm:space-y-8">
        {/* ── Hero Image + Summary Split ───────────────────────────── */}
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          <div className="space-y-6">
            <section className="spa-rise relative overflow-hidden rounded-[28px] border border-[color:var(--line)] bg-[color:var(--canvas-warm)] shadow-[0_22px_48px_-26px_rgba(0,0,0,0.35)]">
              <img
                src={imgSrc}
                alt={service.name}
                className="h-64 w-full object-cover sm:h-80 lg:h-[400px]"
                loading="eager"
              />
              <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/60 to-transparent" />
              <div className="absolute bottom-4 left-4 flex flex-wrap gap-2">
                <span className="rounded-full bg-white/92 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#16241e] backdrop-blur">
                  {service.categoryName}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-3 py-1 text-[10px] font-semibold text-white backdrop-blur">
                  <IconClock className="h-3 w-3" /> {pricing.durationMinutes || service.durationMinutes} min
                </span>
              </div>
            </section>

            {/* Title & Description */}
            <section className="space-y-3">
              <span className="spa-eyebrow text-[color:var(--champagne)]">{meta.eyebrow}</span>
              <h1 className="spa-display text-3xl font-semibold leading-[1.06] text-[color:var(--ink)] sm:text-5xl">
                {service.name}
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-sm text-[color:var(--muted)]">
                <span className="text-xl font-bold tabular-nums text-[color:var(--ink)]">
                  {fmtNaira(pricing.unitPrice)}
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <IconClock className="h-4 w-4 text-[color:var(--champagne)]" />
                  {pricing.durationMinutes || service.durationMinutes} minutes
                </span>
                {service.isConsultation && (
                  <span className="spa-badge spa-badge-soft">
                    <IconVideo className="h-3 w-3" /> {(service.consultationChannels || ["CHAT"]).join(" / ")}
                  </span>
                )}
              </div>
              {service.description && (
                <p className="max-w-2xl text-sm leading-relaxed text-[color:var(--ink-2)]">
                  {service.description}
                </p>
              )}
            </section>

            {/* Patch test notice */}
            {effectivePatchHours > 0 && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] p-4 text-xs text-[color:var(--ink)]">
                <IconShield className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--champagne)]" />
                <div>
                  <strong className="font-bold">Patch test recommended</strong>
                  <p className="mt-0.5 opacity-85">
                    For your safety, this treatment requires a patch test at least {effectivePatchHours} hours prior to your session.
                  </p>
                </div>
              </div>
            )}

            {/* Variants Selection */}
            {service.variants && service.variants.length > 0 && (
              <section className="space-y-3">
                <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                  Choose duration or option
                </h2>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {service.variants.map((v) => {
                    const active = activeVariant?.id === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setSelectedVariantId(v.id);
                          setSelectedAddonIds([]);
                        }}
                        className={`spa-surface flex items-start justify-between gap-3 p-4 text-left transition ${
                          active
                            ? "border-[color:var(--champagne)] ring-2 ring-[color:var(--champagne)]/25"
                            : "hover:border-[color:var(--brand-line)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[color:var(--ink)]">{v.name}</span>
                            {active && (
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[color:var(--champagne)] text-white">
                                <IconCheck className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-[color:var(--muted)]">
                            {v.durationMinutes} min
                          </div>
                          {v.description && (
                            <p className="mt-1 text-[11px] leading-snug text-[color:var(--muted)]">
                              {v.description}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 text-sm font-bold tabular-nums text-[color:var(--ink)]">
                          {fmtNaira(resolveSpaVariantUnitPrice(service.price, v.price))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Optional Add-ons */}
            {availableAddons.length > 0 && (
              <section className="space-y-3">
                <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                  Enhance your experience
                </h2>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {availableAddons.map((addon) => {
                    const checked = selectedAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() =>
                          setSelectedAddonIds((prev) =>
                            prev.includes(addon.id) ? prev.filter((id) => id !== addon.id) : [...prev, addon.id],
                          )
                        }
                        className={`spa-surface flex items-center justify-between gap-3 p-3.5 text-left transition ${
                          checked ? "border-[color:var(--champagne)] ring-2 ring-[color:var(--champagne)]/25" : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[color:var(--ink)]">{addon.name}</div>
                          <div className="text-[11px] text-[color:var(--muted)]">
                            +{addon.durationMinutes} min
                            {addon.description ? ` · ${addon.description}` : ""}
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-bold tabular-nums text-[color:var(--champagne)]">
                          +{fmtNaira(addon.price)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Available Specialists */}
            {qualifiedSpecialists.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                    Select a specialist (optional)
                  </h2>
                  {selectedTherapistId && (
                    <button
                      type="button"
                      onClick={() => setSelectedTherapistId("")}
                      className="text-xs font-semibold text-[color:var(--champagne)] hover:underline"
                    >
                      Any available
                    </button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {qualifiedSpecialists.map((t) => {
                    const active = selectedTherapistId === t.id;
                    const schedule = formatWorkingDaysSummary(t.workingDays);
                    const experience = extractTherapistExperience(t);
                    const hasRating =
                      t.consultantRatingAvg != null && (t.consultantRatingCount ?? 0) > 0;
                    return (
                      <div
                        key={t.id}
                        className={`spa-surface flex flex-col gap-2.5 p-3.5 text-left transition ${
                          active ? "border-[color:var(--champagne)] ring-2 ring-[color:var(--champagne)]/25" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTherapistId(active ? "" : t.id)}
                          aria-pressed={active}
                          className="flex w-full items-start gap-3 text-left"
                        >
                          <SpecialistAvatar
                            therapist={t}
                            size="md"
                            shape={categoryKey === "barber" ? "rounded" : "circle"}
                            accent={categoryKey === "barber" ? "barber" : categoryKey === "salon" ? "salon" : "spa"}
                            active={active}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <span className="truncate text-xs font-bold text-[color:var(--ink)]">
                                {t.displayName}
                              </span>
                              {hasRating && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold text-[color:var(--champagne)]">
                                  <IconStar className="h-3 w-3" /> {t.consultantRatingAvg!.toFixed(1)}
                                  <span className="font-normal opacity-75">({t.consultantRatingCount})</span>
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] font-medium text-[color:var(--brand-text)]">
                              {t.specialties?.[0] || "Certified Specialist"}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {experience && (
                                <span className="rounded-full bg-[color:var(--champagne-soft)] px-2 py-0.5 text-[9px] font-bold text-[#7c5c22]">
                                  {experience}
                                </span>
                              )}
                              {schedule && (
                                <span className="truncate text-[10px] text-[color:var(--muted)]">
                                  {schedule}
                                </span>
                              )}
                            </div>
                            {(t.bio || t.consultantBio) && (
                              <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-[color:var(--muted)]">
                                {t.bio || t.consultantBio}
                              </p>
                            )}
                          </div>
                        </button>
                        <div className="flex items-center justify-between gap-2 border-t border-[color:var(--line)] pt-2">
                          <button
                            type="button"
                            onClick={() => setProfileSpecialist(t)}
                            className="text-[10px] font-bold text-[color:var(--brand-text)] hover:underline"
                          >
                            View profile
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedTherapistId(active ? "" : t.id)}
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                              active
                                ? "bg-[color:var(--brand)] text-white"
                                : "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                            }`}
                          >
                            {active ? "Selected" : "Choose"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          {/* ── Desktop Sticky Booking Summary Card ─────────────────── */}
          <aside className="spa-surface sticky top-24 hidden space-y-4 p-6 lg:block">
            <span className="spa-eyebrow text-[color:var(--champagne)]">Your selection</span>
            <div>
              <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">{service.name}</h2>
              {activeVariant && (
                <p className="mt-0.5 text-xs text-[color:var(--muted)]">Option: {activeVariant.name}</p>
              )}
            </div>

            <div className="space-y-2 border-y border-[color:var(--line)] py-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[color:var(--muted)]">Duration</span>
                <span className="font-semibold text-[color:var(--ink)]">
                  {pricing.durationMinutes || service.durationMinutes} min
                </span>
              </div>
              {selectedAddons.length > 0 && (
                <div className="flex justify-between">
                  <span className="text-[color:var(--muted)]">Enhancements</span>
                  <span className="font-semibold text-[color:var(--ink)]">
                    +{selectedAddons.length} selected
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[color:var(--muted)]">Specialist</span>
                <span className="font-semibold text-[color:var(--ink)]">
                  {selectedTherapistId
                    ? qualifiedSpecialists.find((t) => t.id === selectedTherapistId)?.displayName || "Selected"
                    : "First available"}
                </span>
              </div>
              <div className="flex justify-between pt-2 text-base font-bold text-[color:var(--ink)]">
                <span>Total</span>
                <span className="tabular-nums">{fmtNaira(pricing.unitPrice)}</span>
              </div>
            </div>

            {deliveryModes.length > 0 && (
              <div>
                <div className="spa-label">Where it&apos;s offered</div>
                <div className="flex flex-wrap gap-1.5">
                  {deliveryModes.map((mode) => (
                    <span key={mode} className="spa-badge spa-badge-soft">
                      {DELIVERY_MODE_META[mode].short}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <Link href={bookHref} className="spa-button spa-button-ink w-full">
              <IconCalendar className="h-4 w-4" /> {meta.ctaLabel}
            </Link>
            <p className="text-center text-[11px] text-[color:var(--muted)]">
              Choose your preferred date &amp; time on the next step.
            </p>
          </aside>
        </div>

        {/* ── Delivery Modes (Mobile) ─────────────────────────────── */}
        {deliveryModes.length > 0 && (
          <section className="spa-surface space-y-2.5 p-4 lg:hidden">
            <div className="spa-label mb-0">Available locations</div>
            <div className="flex flex-wrap gap-1.5">
              {deliveryModes.map((mode) => (
                <span key={mode} className="spa-badge spa-badge-soft">
                  {DELIVERY_MODE_META[mode].label}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* ── Related Services ────────────────────────────────────── */}
        {relatedServices.length > 0 && (
          <section className="space-y-3.5 pt-2">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">You may also enjoy</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                Related {meta.eyebrow.toLowerCase()}
              </h2>
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {relatedServices.slice(0, 3).map((rel) => (
                <Link
                  key={rel.id}
                  href={spaPortalHref(slug, `/${categoryKey}/${rel.id}`, { location: locationCode })}
                  className="spa-surface flex items-center gap-3.5 p-3 transition hover:border-[color:var(--brand-line)]"
                >
                  <img
                    src={rel.imageUrl || getServiceFallbackImage(rel)}
                    alt={rel.name}
                    className="h-18 w-18 shrink-0 rounded-2xl object-cover"
                    loading="lazy"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-[color:var(--ink)]">{rel.name}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[color:var(--muted)]">
                      <span className="font-semibold tabular-nums text-[color:var(--ink)]">
                        {fmtNaira(rel.price)}
                      </span>
                      <span>· {rel.durationMinutes} min</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* ── Sticky Mobile Book Now Bar ────────────────────────────── */}
      <div className="spa-sticky-cta">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">
              {pricing.durationMinutes || service.durationMinutes} min
              {activeVariant ? ` · ${activeVariant.name}` : ""}
            </span>
            <span className="text-lg font-bold tabular-nums text-[color:var(--ink)]">
              {fmtNaira(pricing.unitPrice)}
            </span>
          </div>
          <Link href={bookHref} className="spa-button spa-button-ink shrink-0 px-6">
            <IconCalendar className="h-4 w-4" /> {meta.ctaLabel}
          </Link>
        </div>
      </div>

      <SpecialistProfileModal
        therapist={profileSpecialist}
        services={[service, ...relatedServices]}
        accent={categoryKey === "barber" ? "barber" : categoryKey === "salon" ? "salon" : "spa"}
        onClose={() => setProfileSpecialist(null)}
        onBook={(svc, therapistId) =>
          router.push(
            spaPortalHref(slug, "/book", {
              location: locationCode,
              serviceId: svc.id,
              therapistId,
              from: categoryKey,
            }),
          )
        }
      />
    </SpaPortalShell>
  );
}
