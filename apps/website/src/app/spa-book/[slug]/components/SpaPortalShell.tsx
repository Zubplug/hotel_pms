"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SPA_SERVICE_HUB_META, type SpaServiceHubKey } from "@hotel-pms/types";
import {
  fmtNaira,
  getDisplaySpaName,
  getFirstEnabledHubPath,
  isHubCategoryEnabled,
  spaPortalHref,
  type PortalData,
  type SpaInfo,
  type StorefrontCartLine,
} from "./types";
import {
  IconArrowLeft,
  IconBag,
  IconBell,
  IconCalendar,
  IconChat,
  IconCompass,
  IconHome,
  IconLeaf,
  IconLifeBuoy,
  IconMinus,
  IconPlus,
  IconShield,
  IconTrash,
  IconUser,
  IconX,
} from "./Icons";
import { NotificationsDrawer } from "./NotificationsDrawer";
import { InstallPrompt } from "./InstallPrompt";
import { CategoryUnavailable } from "./CategoryUnavailable";

export type SpaNavKey =
  | "HOME"
  | "TREATMENTS"
  | "PRODUCTS"
  | "CONSULTATIONS"
  | "SALON"
  | "BEAUTY_MAINTENANCE"
  | "BARBER"
  | "PACKAGES"
  | "BOOKINGS"
  | "SUPPORT"
  | "PROFILE"
  | "BOOK";

export type SpaPortalTheme = "default" | "barber" | "salon" | "beauty" | "vip" | "boutique" | "consult";

type SpaPortalShellProps = {
  slug: string;
  spa: SpaInfo;
  locationCode: string;
  locations?: Array<{ id: string; name: string; code: string }>;
  activeNav: SpaNavKey;
  theme?: SpaPortalTheme;
  pageTitle?: string;
  pageEyebrow?: string;
  backHref?: string;
  backLabel?: string;
  hideFab?: boolean;
  extraBottomPadding?: boolean;
  portalData: PortalData | null;
  cart: StorefrontCartLine[];
  onAddToCart?: (line: Omit<StorefrontCartLine, "quantity">, qty?: number) => void;
  onDecCartLine?: (type: StorefrontCartLine["type"], id: string) => void;
  onRemoveCartLine?: (type: StorefrontCartLine["type"], id: string) => void;
  cartOpenOverride?: boolean;
  onCartOpenChange?: (open: boolean) => void;
  onProceedToCheckout?: () => void;
  hideMiniCartBar?: boolean;
  children: React.ReactNode;
};

const THEME_CLASS: Record<SpaPortalTheme, string> = {
  default: "",
  barber: "spa-theme-barber",
  salon: "spa-theme-salon",
  beauty: "spa-theme-beauty",
  vip: "spa-theme-vip",
  boutique: "spa-theme-boutique",
  consult: "spa-theme-consult",
};

export function SpaPortalShell({
  slug,
  spa,
  locationCode,
  activeNav,
  theme = "default",
  pageTitle,
  pageEyebrow,
  backHref,
  backLabel = "Back to Service Hub",
  hideFab = false,
  extraBottomPadding = false,
  portalData,
  cart,
  onAddToCart,
  onDecCartLine,
  onRemoveCartLine,
  cartOpenOverride,
  onCartOpenChange,
  onProceedToCheckout,
  hideMiniCartBar = false,
  children,
}: SpaPortalShellProps) {
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const [internalCartOpen, setInternalCartOpen] = useState(false);
  const [checkoutNavigating, setCheckoutNavigating] = useState(false);
  const [justAdded, setJustAdded] = useState(false);

  const cartOpen = cartOpenOverride ?? internalCartOpen;
  const setCartOpen = (next: boolean) => {
    setInternalCartOpen(next);
    onCartOpenChange?.(next);
  };

  const displaySpaName = getDisplaySpaName(spa.name);
  const locParam = locationCode && locationCode !== spa.code ? locationCode : locationCode;

  const brandColor = useMemo(() => {
    const raw = (spa.primaryColor || "").trim();
    return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(raw) ? raw : "#1E6B5C";
  }, [spa.primaryColor]);

  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const cartSubtotal = cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);

  const prevCartCountRef = useRef<number>(cartCount);
  useEffect(() => {
    if (cartCount > prevCartCountRef.current) {
      setJustAdded(true);
      const timer = window.setTimeout(() => setJustAdded(false), 2600);
      prevCartCountRef.current = cartCount;
      return () => window.clearTimeout(timer);
    }
    prevCartCountRef.current = cartCount;
  }, [cartCount]);

  function goToCheckout() {
    setCartOpen(false);
    if (onProceedToCheckout) {
      onProceedToCheckout();
      return;
    }
    setCheckoutNavigating(true);
    router.push(spaPortalHref(slug, "/products", { location: locParam, view: "checkout" }));
    window.setTimeout(() => setCheckoutNavigating(false), 1800);
  }

  const notifCount = portalData?.authenticated
    ? (portalData.notifications?.length ?? 0) +
      (portalData.appointments?.filter(
        (a) =>
          ["BOOKED", "CONFIRMED"].includes(a.status.toUpperCase()) &&
          new Date(a.scheduledStart).getTime() > Date.now(),
      ).length ?? 0)
    : 0;

  const userInitials = portalData?.guest
    ? `${portalData.guest.firstName?.[0] || ""}${portalData.guest.lastName?.[0] || ""}`.toUpperCase() || "ME"
    : null;

  const consultationEnabled = isHubCategoryEnabled(spa, "CONSULTATIONS");
  const firstServicePath = getFirstEnabledHubPath(spa);

  const hubKeyForNav = (nav: SpaNavKey): SpaServiceHubKey | null => {
    if (
      nav === "TREATMENTS" ||
      nav === "PRODUCTS" ||
      nav === "CONSULTATIONS" ||
      nav === "SALON" ||
      nav === "BEAUTY_MAINTENANCE" ||
      nav === "BARBER" ||
      nav === "PACKAGES"
    ) {
      return nav;
    }
    return null;
  };

  const activeHubKey = hubKeyForNav(activeNav);
  const isRouteDisabled =
    activeHubKey !== null && !isHubCategoryEnabled(spa, activeHubKey);

  const allDesktopNav: Array<{ key: SpaNavKey; label: string; href: string; hubKey?: SpaServiceHubKey }> = [
    { key: "HOME", label: "Home", href: spaPortalHref(slug, "", { location: locParam }) },
    { key: "TREATMENTS", label: "Treatments", href: spaPortalHref(slug, "/treatments", { location: locParam }), hubKey: "TREATMENTS" },
    { key: "SALON", label: "Salon", href: spaPortalHref(slug, "/salon", { location: locParam }), hubKey: "SALON" },
    { key: "BEAUTY_MAINTENANCE", label: "Beauty", href: spaPortalHref(slug, "/beauty-maintenance", { location: locParam }), hubKey: "BEAUTY_MAINTENANCE" },
    { key: "BARBER", label: "Barber", href: spaPortalHref(slug, "/barber", { location: locParam }), hubKey: "BARBER" },
    { key: "PRODUCTS", label: "Products", href: spaPortalHref(slug, "/products", { location: locParam }), hubKey: "PRODUCTS" },
    { key: "CONSULTATIONS", label: "Consult", href: spaPortalHref(slug, "/consultations", { location: locParam }), hubKey: "CONSULTATIONS" },
    { key: "PACKAGES", label: "VIP", href: spaPortalHref(slug, "/packages", { location: locParam }), hubKey: "PACKAGES" },
    { key: "BOOKINGS", label: "Bookings", href: spaPortalHref(slug, "/my-bookings", { location: locParam }) },
    { key: "SUPPORT", label: "Support", href: spaPortalHref(slug, "/support", { location: locParam }) },
  ];
  const desktopNav = allDesktopNav.filter(
    (item) => !item.hubKey || isHubCategoryEnabled(spa, item.hubKey),
  );

  const resolvedBackHref = backHref ?? spaPortalHref(slug, "", { location: locParam });
  const effectiveHideFab =
    hideFab ||
    !consultationEnabled ||
    isRouteDisabled ||
    activeNav === "CONSULTATIONS" ||
    activeNav === "BOOK" ||
    notifOpen ||
    cartOpen;

  return (
    <div
      className={`spa-portal ${THEME_CLASS[theme]}`}
      style={{ "--brand": brandColor } as React.CSSProperties}
    >
      {/* ── Sticky Dedicated Category Header ─────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-[color:var(--line)] bg-[var(--surface-glass)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            {activeNav !== "HOME" && (
              <Link
                href={resolvedBackHref}
                aria-label={backLabel}
                className="spa-icon-button h-9 w-9 shrink-0"
              >
                <IconArrowLeft className="h-4 w-4" />
              </Link>
            )}
            <Link
              href={activeNav === "HOME" ? spaPortalHref(slug, "", { location: locParam }) : resolvedBackHref}
              className="spa-focus flex min-w-0 items-center gap-2 rounded-2xl text-left"
            >
              {activeNav === "HOME" && (
                spa.logoUrl ? (
                  <img
                    src={spa.logoUrl}
                    alt={displaySpaName}
                    className="h-9 w-9 shrink-0 rounded-2xl object-cover ring-1 ring-[color:var(--line)] sm:h-10 sm:w-10"
                  />
                ) : (
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm sm:h-10 sm:w-10"
                    style={{ background: "linear-gradient(135deg, #14261f 0%, var(--brand-deep) 100%)" }}
                  >
                    <IconLeaf className="h-4.5 w-4.5 text-[#ead8b5] sm:h-5 sm:w-5" />
                  </span>
                )
              )}
              <span className="min-w-0">
                <span className="block truncate text-[10px] font-semibold uppercase leading-tight tracking-[0.14em] text-[color:var(--muted)]">
                  {pageEyebrow || displaySpaName}
                </span>
                <span className="spa-display block truncate text-[16px] font-semibold leading-[1.15] text-[color:var(--ink)] sm:text-[19px]">
                  {pageTitle || displaySpaName}
                </span>
              </span>
            </Link>
          </div>

          {/* Desktop Navigation */}
          <nav
            aria-label="Spa portal sections"
            className="hidden shrink-0 items-center gap-0.5 rounded-full border border-[color:var(--line)] bg-[color:var(--surface)]/80 p-1 shadow-sm xl:inline-flex"
          >
            {desktopNav.map((item) => {
              const isActive = activeNav === item.key;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[11px] font-semibold transition ${
                    isActive
                      ? "bg-[color:var(--ink)] text-[color:var(--canvas)] shadow-sm"
                      : "text-[color:var(--ink-2)] hover:bg-[color:var(--canvas-warm)]"
                  }`}
                >
                  {item.label}
                  {item.key === "PRODUCTS" && cartCount > 0 && (
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--champagne)] px-1 text-[9px] font-bold text-white">
                      {cartCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Right Action Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label="Open shopping bag"
              className="spa-icon-button relative"
            >
              <IconBag className="h-4.5 w-4.5" />
              {cartCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[color:var(--champagne)] px-1 text-[9px] font-bold text-white ring-2 ring-[color:var(--surface)]">
                  {cartCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Notifications"
              className="spa-icon-button relative"
            >
              <IconBell className="h-4.5 w-4.5" />
              {notifCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[color:var(--champagne)] ring-2 ring-[color:var(--surface)]" />
              )}
            </button>

            <Link
              href={spaPortalHref(slug, "", { location: locParam, tab: "PROFILE" })}
              aria-label={portalData?.authenticated ? "My profile" : "Sign in"}
              className="spa-icon-button overflow-hidden border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] text-xs font-bold text-[color:var(--champagne)]"
            >
              {userInitials ? userInitials : <IconUser className="h-4.5 w-4.5" />}
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 overflow-x-clip px-4 pb-2 pt-4 sm:px-6 sm:pt-6 lg:pb-8">
        {isRouteDisabled && activeHubKey ? (
          <CategoryUnavailable
            slug={slug}
            locationCode={locParam}
            categoryLabel={SPA_SERVICE_HUB_META[activeHubKey].label}
            spaName={displaySpaName}
          />
        ) : (
          children
        )}
      </main>

      {/* Footer */}
      <footer
        className={`mx-auto w-full max-w-6xl px-4 sm:px-6 ${
          extraBottomPadding
            ? "pb-[calc(10rem+env(safe-area-inset-bottom))] lg:pb-10"
            : effectiveHideFab
              ? "spa-footer-no-fab"
              : "spa-footer"
        }`}
      >
        <div className="spa-divider mb-5" />
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
          <div className="min-w-0">
            <p className="spa-display text-base font-semibold leading-snug text-[color:var(--ink)]">
              {displaySpaName}
            </p>
            {(spa.city || spa.state) && (
              <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                {[spa.city, spa.state].filter(Boolean).join(", ")}
              </p>
            )}
          </div>
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-[color:var(--ink-2)] sm:justify-end"
          >
            {isHubCategoryEnabled(spa, "TREATMENTS") && (
              <Link href={spaPortalHref(slug, "/treatments", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
                Treatments
              </Link>
            )}
            {isHubCategoryEnabled(spa, "PRODUCTS") && (
              <Link href={spaPortalHref(slug, "/products", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
                Products
              </Link>
            )}
            {isHubCategoryEnabled(spa, "SALON") && (
              <Link href={spaPortalHref(slug, "/salon", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
                Salon
              </Link>
            )}
            {isHubCategoryEnabled(spa, "BEAUTY_MAINTENANCE") && (
              <Link href={spaPortalHref(slug, "/beauty-maintenance", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
                Beauty &amp; Maintenance
              </Link>
            )}
            {isHubCategoryEnabled(spa, "BARBER") && (
              <Link href={spaPortalHref(slug, "/barber", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
                Barber
              </Link>
            )}
            {isHubCategoryEnabled(spa, "PACKAGES") && (
              <Link href={spaPortalHref(slug, "/packages", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
                Packages
              </Link>
            )}
            <Link href={spaPortalHref(slug, "/my-bookings", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
              My Bookings
            </Link>
            <Link href={spaPortalHref(slug, "/support", { location: locParam })} className="transition hover:text-[color:var(--brand-text)]">
              Support
            </Link>
          </nav>
        </div>

        <div className="mt-5 flex justify-center border-t border-[color:var(--line)] pt-4">
          <a
            href="https://lodgecore.zubplug.com.ng"
            target="_blank"
            rel="noopener noreferrer"
            className="spa-focus group inline-flex items-center gap-2 rounded-full border border-[color:var(--line-strong)] bg-[color:var(--surface)]/85 px-3.5 py-1.5 text-[11px] text-[color:var(--muted)] transition hover:border-[color:var(--brand-line)] hover:text-[color:var(--ink)]"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--champagne)]" aria-hidden="true" />
            <span>
              Powered by{" "}
              <span className="font-semibold tracking-[0.02em] text-[color:var(--ink)]">LodgeCore</span>
            </span>
          </a>
        </div>
      </footer>

      {/* Floating Consultation Shortcut */}
      {!effectiveHideFab && (
        <Link
          href={spaPortalHref(slug, "/consultations", { location: locParam })}
          id="floating-consultation-btn"
          aria-label="Open Consultation"
          className="spa-fab"
        >
          <IconChat className="h-4.5 w-4.5 text-[#ead8b5]" />
          <span>Consult</span>
        </Link>
      )}

      {/* Mobile Bottom Navigation */}
      <nav aria-label="Spa portal mobile navigation" className="spa-bottom-nav lg:hidden">
        {(
          [
            {
              key: "HOME",
              label: "Home",
              href: spaPortalHref(slug, "", { location: locParam }),
              active: activeNav === "HOME",
              Icon: IconHome,
            },
            ...(firstServicePath
              ? [
                  {
                    key: "SERVICES" as const,
                    label: "Services",
                    href: spaPortalHref(slug, firstServicePath, { location: locParam }),
                    active:
                      activeNav === "TREATMENTS" ||
                      activeNav === "SALON" ||
                      activeNav === "BEAUTY_MAINTENANCE" ||
                      activeNav === "BARBER" ||
                      activeNav === "PACKAGES" ||
                      activeNav === "PRODUCTS" ||
                      activeNav === "BOOK",
                    Icon: IconCompass,
                  },
                ]
              : []),
            {
              key: "BOOKINGS",
              label: "Bookings",
              href: spaPortalHref(slug, "/my-bookings", { location: locParam }),
              active: activeNav === "BOOKINGS",
              Icon: IconCalendar,
            },
            consultationEnabled
              ? {
                  key: "CONSULTATIONS" as const,
                  label: "Consult",
                  href: spaPortalHref(slug, "/consultations", { location: locParam }),
                  active: activeNav === "CONSULTATIONS",
                  Icon: IconChat,
                }
              : {
                  key: "SUPPORT" as const,
                  label: "Support",
                  href: spaPortalHref(slug, "/support", { location: locParam }),
                  active: activeNav === "SUPPORT",
                  Icon: IconLifeBuoy,
                },
            {
              key: "PROFILE",
              label: "Profile",
              href: spaPortalHref(slug, "", { location: locParam, tab: "PROFILE" }),
              active: activeNav === "PROFILE",
              Icon: IconUser,
            },
          ] as const
        ).map(({ key, label, href, active, Icon }) => (
          <Link
            key={key}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`spa-bottom-tab ${active ? "spa-bottom-tab-active" : ""}`}
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      {/* Global Slide-over Shopping Bag Drawer */}
      {cartOpen && (
        <div
          className="spa-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping bag"
          onClick={() => setCartOpen(false)}
        >
          <div className="spa-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[color:var(--line)] px-5 py-4">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Boutique &amp; Passes</span>
                <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                  Your bag ({cartCount})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Close bag"
                className="spa-icon-button"
              >
                <IconX className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {cart.length === 0 ? (
                <div className="spa-surface-soft flex flex-col items-center gap-3 p-8 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                    <IconBag className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-semibold text-[color:var(--ink)]">Your bag is empty</p>
                  <p className="text-xs leading-relaxed text-[color:var(--muted)]">
                    Add retail skincare, beauty essentials, prepaid packages, or a VIP membership to get started.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <Link
                      href={spaPortalHref(slug, "/products", { location: locParam })}
                      onClick={() => setCartOpen(false)}
                      className="spa-button spa-button-ink spa-button-sm"
                    >
                      Browse products
                    </Link>
                    <Link
                      href={spaPortalHref(slug, "/packages", { location: locParam })}
                      onClick={() => setCartOpen(false)}
                      className="spa-button spa-button-outline spa-button-sm"
                    >
                      View packages
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {cart.map((line) => (
                    <div
                      key={`${line.type}-${line.id}`}
                      className="spa-surface flex items-center gap-3 p-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                          {line.type}
                        </span>
                        <div className="truncate text-xs font-bold text-[color:var(--ink)]">{line.name}</div>
                        <div className="mt-0.5 text-[11px] tabular-nums text-[color:var(--muted)]">
                          {fmtNaira(line.unitPrice)} × {line.quantity} ={" "}
                          <strong className="text-[color:var(--ink)]">
                            {fmtNaira(line.unitPrice * line.quantity)}
                          </strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {onDecCartLine && (
                          <button
                            type="button"
                            onClick={() => onDecCartLine(line.type, line.id)}
                            aria-label={`Remove one ${line.name}`}
                            className="spa-icon-button h-7 w-7"
                          >
                            <IconMinus className="h-3 w-3" />
                          </button>
                        )}
                        {onAddToCart && (
                          <button
                            type="button"
                            onClick={() =>
                              onAddToCart({
                                type: line.type,
                                id: line.id,
                                name: line.name,
                                unitPrice: line.unitPrice,
                                maxQty: line.maxQty,
                                imageUrl: line.imageUrl,
                              })
                            }
                            disabled={Boolean(line.maxQty && line.quantity >= line.maxQty)}
                            aria-label={`Add one ${line.name}`}
                            className="spa-icon-button h-7 w-7 disabled:opacity-40"
                          >
                            <IconPlus className="h-3 w-3" />
                          </button>
                        )}
                        {onRemoveCartLine && (
                          <button
                            type="button"
                            onClick={() => onRemoveCartLine(line.type, line.id)}
                            aria-label={`Delete ${line.name}`}
                            className="spa-icon-button h-7 w-7 text-[#9e352e]"
                          >
                            <IconTrash className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {cart.length > 0 && (
              <div className="space-y-3 border-t border-[color:var(--line)] bg-[color:var(--surface)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-[color:var(--muted)]">Subtotal</span>
                  <span className="text-lg font-bold tabular-nums text-[color:var(--ink)]">
                    {fmtNaira(cartSubtotal)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={checkoutNavigating}
                  onClick={goToCheckout}
                  className="spa-button spa-button-ink w-full disabled:opacity-75"
                >
                  {checkoutNavigating && (
                    <span className="spa-spin h-4 w-4 rounded-full border-2 border-white/30 border-t-white" />
                  )}
                  {checkoutNavigating ? "Opening checkout…" : "Proceed to checkout"}
                </button>
                <p className="flex items-center justify-center gap-1.5 text-[11px] text-[color:var(--muted)]">
                  <IconShield className="h-3.5 w-3.5" /> Secure online checkout &amp; instant digital passes
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Mobile Mini-Cart Popup Bar */}
      {cartCount > 0 && !cartOpen && !hideMiniCartBar && activeNav !== "BOOK" && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.6rem+env(safe-area-inset-bottom))] z-40 px-3 sm:px-6 lg:bottom-5 lg:left-auto lg:right-6 lg:w-full lg:max-w-sm lg:px-0">
          <div
            className={`pointer-events-auto flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 shadow-[0_18px_40px_-14px_rgba(16,32,26,0.55)] backdrop-blur-md transition-all duration-300 ${
              justAdded
                ? "scale-[1.02] border-[color:var(--champagne)] bg-[#14221c] text-white"
                : "border-white/15 bg-[#14221c]/95 text-white"
            }`}
          >
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            >
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/12 text-[#e5cfa4]">
                <IconBag className="h-4.5 w-4.5" />
                <span className="absolute -right-1 -top-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-[color:var(--champagne)] px-1 text-[10px] font-bold text-[#14221c]">
                  {cartCount}
                </span>
              </span>
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-[#e5cfa4]">
                  {justAdded ? "Added to bag" : `${cartCount} item${cartCount === 1 ? "" : "s"} in bag`}
                </p>
                <p className="truncate text-sm font-bold tabular-nums text-white">
                  {fmtNaira(cartSubtotal)}
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="rounded-xl border border-white/20 bg-white/10 px-2.5 py-2 text-[11px] font-semibold text-white transition hover:bg-white/20"
              >
                Bag
              </button>
              <button
                type="button"
                disabled={checkoutNavigating}
                onClick={goToCheckout}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#e5cfa4] px-3 py-2 text-[11px] font-bold text-[#14221c] transition hover:brightness-105 disabled:opacity-75"
              >
                {checkoutNavigating ? (
                  <>
                    <span className="spa-spin h-3 w-3 rounded-full border-2 border-[#14221c]/30 border-t-[#14221c]" />
                    Opening…
                  </>
                ) : (
                  "Checkout"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notifications Drawer */}
      <NotificationsDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        portalData={portalData}
        onNavigate={(tab) => {
          setNotifOpen(false);
          if (tab === "BOOKINGS") router.push(spaPortalHref(slug, "/my-bookings", { location: locParam }));
          else if (tab === "PROFILE") router.push(spaPortalHref(slug, "", { location: locParam, tab: "PROFILE" }));
          else if (tab === "CONSULTATION") router.push(spaPortalHref(slug, "/consultations", { location: locParam }));
          else if (tab === "SHOP") router.push(spaPortalHref(slug, "/products", { location: locParam }));
          else if (tab === "SUPPORT") router.push(spaPortalHref(slug, "/support", { location: locParam }));
          else router.push(spaPortalHref(slug, "", { location: locParam }));
        }}
      />
      <InstallPrompt slug={slug} displaySpaName={displaySpaName} logoUrl={spa.logoUrl} />
    </div>
  );
}
