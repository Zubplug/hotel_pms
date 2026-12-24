"use client";

import React, { useMemo, useState } from "react";
import { SPA_DEPARTMENT_LABELS, type SpaDepartment } from "@hotel-pms/types";
import type { SpaServiceHubKey } from "@hotel-pms/types";
import {
  SPA_ASSETS,
  fmtNaira,
  getServiceFallbackImage,
  isBarberService,
  isBeautyMaintenanceService,
  isSalonBeautyService,
  isSpaTreatmentService,
  type ExploreFilter,
  type MembershipPlanItem,
  type PackageItem,
  type RetailProductItem,
  type ServiceItem,
  type StorefrontCartLine,
} from "./types";
import {
  IconBag,
  IconChat,
  IconClock,
  IconCrown,
  IconGem,
  IconGift,
  IconLeaf,
  IconPlus,
  IconScissors,
  IconSearch,
  IconSparkle,
  IconVideo,
  IconX,
} from "./Icons";

type ExploreViewProps = {
  initialFilter: ExploreFilter;
  onFilterChange: (next: ExploreFilter) => void;
  enabledHubCategories?: SpaServiceHubKey[];
  services: ServiceItem[];
  retailProducts: RetailProductItem[];
  packages: PackageItem[];
  membershipPlans: MembershipPlanItem[];
  cart: StorefrontCartLine[];
  onBookService: (service: ServiceItem) => void;
  onOpenServiceDetail: (service: ServiceItem) => void;
  onAddToCart: (line: Omit<StorefrontCartLine, "quantity">) => void;
  onOpenShop: () => void;
};

const FILTER_TABS: Array<{ key: ExploreFilter; label: string; hubKey?: SpaServiceHubKey }> = [
  { key: "ALL", label: "All" },
  { key: "SPA", label: "Spa Treatments", hubKey: "TREATMENTS" },
  { key: "SALON_BEAUTY", label: "Salon & Beauty", hubKey: "SALON" },
  { key: "BEAUTY_MAINTENANCE", label: "Beauty & Maintenance", hubKey: "BEAUTY_MAINTENANCE" },
  { key: "BARBER", label: "Barber", hubKey: "BARBER" },
  { key: "CONSULTATION", label: "Consultations", hubKey: "CONSULTATIONS" },
  { key: "PRODUCTS", label: "Products", hubKey: "PRODUCTS" },
  { key: "PACKAGES", label: "Packages & VIP", hubKey: "PACKAGES" },
];

export function ExploreView({
  initialFilter,
  onFilterChange,
  enabledHubCategories,
  services,
  retailProducts,
  packages,
  membershipPlans,
  cart,
  onBookService,
  onOpenServiceDetail,
  onAddToCart,
  onOpenShop,
}: ExploreViewProps) {
  const visibleFilterTabs = useMemo(
    () =>
      enabledHubCategories
        ? FILTER_TABS.filter((t) => !t.hubKey || enabledHubCategories.includes(t.hubKey))
        : FILTER_TABS,
    [enabledHubCategories],
  );
  const [query, setQuery] = useState("");
  const [subCategory, setSubCategory] = useState("ALL");

  const normalizedQuery = query.trim().toLowerCase();

  const filteredServices = useMemo(() => {
    let list = services;
    if (initialFilter === "SPA") list = list.filter(isSpaTreatmentService);
    else if (initialFilter === "SALON_BEAUTY") list = list.filter(isSalonBeautyService);
    else if (initialFilter === "BEAUTY_MAINTENANCE") list = list.filter((s) => !s.isConsultation && isBeautyMaintenanceService(s));
    else if (initialFilter === "BARBER") list = list.filter(isBarberService);
    else if (initialFilter === "CONSULTATION") list = list.filter((s) => Boolean(s.isConsultation));
    else if (initialFilter === "PRODUCTS" || initialFilter === "PACKAGES") list = [];

    if (normalizedQuery) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(normalizedQuery) ||
          (s.description || "").toLowerCase().includes(normalizedQuery) ||
          s.categoryName.toLowerCase().includes(normalizedQuery) ||
          (s.department || "").toLowerCase().includes(normalizedQuery),
      );
    }
    return list;
  }, [services, initialFilter, normalizedQuery]);

  const subCategories = useMemo(
    () => Array.from(new Set(filteredServices.map((s) => s.categoryName).filter(Boolean))),
    [filteredServices],
  );

  const visibleServices = useMemo(() => {
    if (subCategory === "ALL" || !subCategories.includes(subCategory)) return filteredServices;
    return filteredServices.filter((s) => s.categoryName === subCategory);
  }, [filteredServices, subCategory, subCategories]);

  const visibleProducts = useMemo(() => {
    if (initialFilter !== "ALL" && initialFilter !== "PRODUCTS") return [];
    if (!normalizedQuery) return retailProducts;
    return retailProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(normalizedQuery) ||
        (p.brand || "").toLowerCase().includes(normalizedQuery) ||
        (p.variantLabel || "").toLowerCase().includes(normalizedQuery),
    );
  }, [retailProducts, initialFilter, normalizedQuery]);

  const visiblePackages = useMemo(() => {
    if (initialFilter !== "ALL" && initialFilter !== "PACKAGES") return [];
    if (!normalizedQuery) return packages;
    return packages.filter(
      (p) =>
        p.name.toLowerCase().includes(normalizedQuery) ||
        (p.description || "").toLowerCase().includes(normalizedQuery),
    );
  }, [packages, initialFilter, normalizedQuery]);

  const visibleMemberships = useMemo(() => {
    if (initialFilter !== "ALL" && initialFilter !== "PACKAGES") return [];
    if (!normalizedQuery) return membershipPlans;
    return membershipPlans.filter(
      (m) =>
        m.name.toLowerCase().includes(normalizedQuery) ||
        (m.description || "").toLowerCase().includes(normalizedQuery),
    );
  }, [membershipPlans, initialFilter, normalizedQuery]);

  const hasNothing =
    visibleServices.length === 0 &&
    visibleProducts.length === 0 &&
    visiblePackages.length === 0 &&
    visibleMemberships.length === 0;

  return (
    <div className="space-y-5 pb-4">
      <section className="spa-rise">
        <span className="spa-eyebrow text-[color:var(--champagne)]">Catalogue &amp; Discovery</span>
        <h1 className="spa-display mt-1 text-3xl font-semibold leading-tight sm:text-4xl">
          Explore our sanctuary
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)] sm:text-sm">
          Browse treatments, salon, beauty &amp; maintenance, barbering, consultations, retail skincare and VIP packages.
        </p>

        {/* Search input */}
        <div className="relative mt-4">
          <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search massages, nails, lashes, brow tinting, hair, barber, skincare..."
            className="spa-field pl-10 pr-10"
            aria-label="Search spa services and products"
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

        {/* Filter pills */}
        <div className="no-scrollbar -mx-4 mt-3.5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {visibleFilterTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                onFilterChange(t.key);
                setSubCategory("ALL");
              }}
              className={`spa-pill ${initialFilter === t.key ? "spa-pill-active" : ""}`}
            >
              {t.key === "SPA" && <IconLeaf className="h-3.5 w-3.5" />}
              {t.key === "SALON_BEAUTY" && <IconSparkle className="h-3.5 w-3.5" />}
              {t.key === "BEAUTY_MAINTENANCE" && <IconGem className="h-3.5 w-3.5" />}
              {t.key === "BARBER" && <IconScissors className="h-3.5 w-3.5" />}
              {t.key === "CONSULTATION" && <IconChat className="h-3.5 w-3.5" />}
              {t.key === "PRODUCTS" && <IconBag className="h-3.5 w-3.5" />}
              {t.key === "PACKAGES" && <IconGift className="h-3.5 w-3.5" />}
              {t.label}
            </button>
          ))}
        </div>

        {/* Sub-category filter if multiple */}
        {subCategories.length > 1 && (
          <div className="no-scrollbar -mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            <button
              type="button"
              onClick={() => setSubCategory("ALL")}
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                subCategory === "ALL"
                  ? "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] ring-1 ring-[color:var(--brand-line)]"
                  : "bg-white/70 text-[color:var(--muted)] ring-1 ring-[color:var(--line)]"
              }`}
            >
              All categories
            </button>
            {subCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSubCategory(cat)}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                  subCategory === cat
                    ? "bg-[color:var(--brand-soft)] text-[color:var(--brand-text)] ring-1 ring-[color:var(--brand-line)]"
                    : "bg-white/70 text-[color:var(--muted)] ring-1 ring-[color:var(--line)]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Services list */}
      {visibleServices.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
              {initialFilter === "SPA"
                ? "Spa Treatments"
                : initialFilter === "SALON_BEAUTY"
                  ? "Salon & Beauty"
                  : initialFilter === "BEAUTY_MAINTENANCE"
                    ? "Beauty & Maintenance"
                    : initialFilter === "BARBER"
                      ? "Barber Services"
                      : initialFilter === "CONSULTATION"
                        ? "Specialist Consultations"
                        : "Treatments & Services"}
            </h2>
            <span className="text-xs font-medium text-[color:var(--muted)]">{visibleServices.length} available</span>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleServices.map((svc) => {
              const deptLabel =
                SPA_DEPARTMENT_LABELS[(svc.department?.toUpperCase() || "SPA") as SpaDepartment] || svc.categoryName;
              return (
                <article key={svc.id} className="spa-surface flex flex-col overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onOpenServiceDetail(svc)}
                    className="relative h-40 w-full overflow-hidden bg-[#efe8da]"
                  >
                    <img
                      src={svc.imageUrl || getServiceFallbackImage(svc)}
                      alt={svc.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                    <span className="absolute left-3 top-3 rounded-full bg-white/92 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--ink)]">
                      {svc.isConsultation ? "Consultation" : deptLabel}
                    </span>
                    {svc.isConsultation && (svc.consultationChannels?.includes("VIDEO") || svc.consultationChannels?.includes("VOICE")) && (
                      <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#16241e]/80 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">
                        <IconVideo className="h-3 w-3" /> Virtual
                      </span>
                    )}
                  </button>
                  <div className="flex flex-1 flex-col p-4">
                    <button type="button" onClick={() => onOpenServiceDetail(svc)} className="text-left">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                        {svc.categoryName}
                      </span>
                      <h3 className="mt-0.5 text-[15px] font-bold text-[color:var(--ink)]">{svc.name}</h3>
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
                          {svc.variants && svc.variants.length > 1 ? ` · ${svc.variants.length} options` : ""}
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

      {/* Packages & Memberships */}
      {(visiblePackages.length > 0 || visibleMemberships.length > 0) && (
        <section className="space-y-3">
          <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Packages &amp; Memberships</h2>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {visiblePackages.map((pkg) => {
              const qty = cart.find((c) => c.type === "PACKAGE" && c.id === pkg.id)?.quantity ?? 0;
              return (
                <div key={pkg.id} className="spa-surface flex flex-col justify-between overflow-hidden">
                  <div className="relative h-32 w-full overflow-hidden bg-[#efe8da]">
                    <img src={SPA_ASSETS.packages} alt={pkg.name} className="h-full w-full object-cover" loading="lazy" />
                    <span className="absolute left-3 top-3 spa-badge spa-badge-soft">
                      <IconGift className="h-3 w-3" /> Package
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <h3 className="spa-display text-xl font-semibold text-[color:var(--ink)]">{pkg.name}</h3>
                    <p className="mt-0.5 text-xs font-medium text-[color:var(--brand-text)]">
                      {pkg.totalCredits} credits · Valid {pkg.validityDays} days
                    </p>
                    {pkg.description && (
                      <p className="mt-1.5 line-clamp-2 text-xs text-[color:var(--muted)]">{pkg.description}</p>
                    )}
                    <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                      <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(pkg.price)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          onAddToCart({ type: "PACKAGE", id: pkg.id, name: pkg.name, unitPrice: pkg.price });
                          onOpenShop();
                        }}
                        className="spa-button spa-button-ink spa-button-sm"
                      >
                        <IconPlus className="h-3.5 w-3.5" /> {qty > 0 ? `In bag (${qty})` : "Add to bag"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {visibleMemberships.map((plan) => {
              const qty = cart.find((c) => c.type === "MEMBERSHIP" && c.id === plan.id)?.quantity ?? 0;
              return (
                <div
                  key={plan.id}
                  className="spa-surface flex flex-col justify-between bg-[linear-gradient(155deg,#ffffff_0%,#f6efe2_100%)] p-5"
                >
                  <div>
                    <span className="spa-badge spa-badge-gold">
                      <IconCrown className="h-3 w-3" /> Membership
                    </span>
                    <h3 className="spa-display mt-2.5 text-2xl font-semibold text-[color:var(--ink)]">{plan.name}</h3>
                    <p className="mt-1 text-xs font-medium text-[#7c5c22]">
                      {plan.includedCreditsPerCycle} credits / {plan.billingCycle.toLowerCase()}
                      {plan.discountPercent > 0 ? ` · ${plan.discountPercent}% off extras` : ""}
                    </p>
                    {plan.description && (
                      <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-[color:var(--muted)]">
                        {plan.description}
                      </p>
                    )}
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[color:var(--line)] pt-3.5">
                    <div>
                      <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(plan.price)}</span>
                      <span className="text-[11px] text-[color:var(--muted)]"> / {plan.billingCycle.toLowerCase()}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onAddToCart({ type: "MEMBERSHIP", id: plan.id, name: plan.name, unitPrice: plan.price });
                        onOpenShop();
                      }}
                      className="spa-button spa-button-ink spa-button-sm"
                    >
                      <IconPlus className="h-3.5 w-3.5" /> {qty > 0 ? `In bag (${qty})` : "Join"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Retail Products */}
      {visibleProducts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Skincare &amp; Products</h2>
            <button type="button" onClick={onOpenShop} className="text-xs font-semibold text-[color:var(--brand-text)] hover:underline">
              Open boutique
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visibleProducts.map((prod) => {
              const qty = cart.find((c) => c.type === "RETAIL" && c.id === prod.id)?.quantity ?? 0;
              return (
                <div key={prod.id} className="spa-surface flex flex-col overflow-hidden">
                  <div className="relative h-32 w-full overflow-hidden bg-[#f2ece1] sm:h-36">
                    <img
                      src={prod.imageUrl || SPA_ASSETS.products}
                      alt={prod.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    {prod.brand && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                        {prod.brand}
                      </span>
                    )}
                    <h3 className="line-clamp-2 text-[13px] font-bold text-[color:var(--ink)]">{prod.name}</h3>
                    {prod.variantLabel && (
                      <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">{prod.variantLabel}</p>
                    )}
                    <div className="mt-auto pt-3">
                      <div className="mb-2 text-sm font-bold tabular-nums text-[color:var(--ink)]">
                        {fmtNaira(prod.price)}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onAddToCart({
                            type: "RETAIL",
                            id: prod.id,
                            name: prod.name,
                            unitPrice: prod.price,
                            maxQty: prod.availableQty,
                          });
                        }}
                        className="spa-button spa-button-ink spa-button-sm w-full"
                      >
                        <IconPlus className="h-3.5 w-3.5" /> {qty > 0 ? `Add (${qty})` : "Add"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {hasNothing && (
        <section className="spa-surface flex flex-col items-center justify-center p-10 text-center">
          <IconSearch className="h-8 w-8 text-[color:var(--muted-light)]" />
          <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
            No items match your filter
          </h3>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-[color:var(--muted)]">
            Try clearing your search or switching to another category to view all available services at this branch.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              onFilterChange("ALL");
              setSubCategory("ALL");
            }}
            className="spa-button spa-button-outline spa-button-sm mt-4"
          >
            Reset filters
          </button>
        </section>
      )}
    </div>
  );
}
