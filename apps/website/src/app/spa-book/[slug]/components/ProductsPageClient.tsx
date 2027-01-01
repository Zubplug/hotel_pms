"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { SpaPortalSelect } from "./SpaPortalSelect";
import { filterZonesByVisitorCountry, type SpaDeliveryZone } from "@hotel-pms/types";
import {
  SPA_ASSETS,
  computeOnlinePointsPreview,
  fmtNaira,
  spaPortalHref,
  statusBadgeClass,
  type LoyaltyProgramPublic,
  type RetailProductItem,
  type SpaInfo,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { CurrencyEstimateNote } from "./CurrencyEstimateNote";
import { GiftCardBanner } from "./GiftCardBanner";
import { GiftCardSuccessModal, type VerifiedGiftCardData } from "./GiftCardSuccessModal";
import { useSpaLocale } from "./SpaLocaleProvider";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import {
  IconBag,
  IconCheck,
  IconMinus,
  IconPlus,
  IconSearch,
  IconShield,
  IconTrash,
  IconX,
} from "./Icons";

type ProductsPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  retailProducts: RetailProductItem[];
  onlinePaymentAvailable: boolean;
  loyaltyProgram: LoyaltyProgramPublic | null;
  initialView?: string | null;
};

function formatCategoryLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Other";
  if (trimmed === trimmed.toUpperCase()) {
    return trimmed
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return trimmed;
}

function getProductCategoryKey(prod: RetailProductItem): string {
  return (prod.categoryName || "").trim().toUpperCase() || "OTHER";
}

export function ProductsPageClient({
  slug,
  locationCode,
  spa,
  locations,
  retailProducts,
  onlinePaymentAvailable,
  loyaltyProgram,
  initialView,
}: ProductsPageClientProps) {
  const { t } = useSpaLocale();
  const { cart, cartCount, cartSubtotal, addToCart, decCartLine, removeCartLine, clearCart } =
    useSpaCart(slug, locationCode);
  const { portalData, refreshPortal } = useSpaPortalSession(slug, locationCode);

  const [view, setView] = useState<"SHOP" | "CHECKOUT" | "ORDERS">(
    initialView === "checkout" ? "CHECKOUT" : initialView === "orders" ? "ORDERS" : "SHOP",
  );
  useEffect(() => {
    if (initialView === "checkout") setView("CHECKOUT");
    else if (initialView === "orders") setView("ORDERS");
    else if (initialView === "shop") setView("SHOP");
  }, [initialView]);
  const [cat, setCat] = useState<string>("ALL");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [query, setQuery] = useState("");

  // Checkout state
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const paymentPolicy = spa.onlinePaymentMode || "PAY_ONLINE";
  const allowOnlinePay = onlinePaymentAvailable && paymentPolicy !== "PAY_AT_SPA";
  const allowSpaPay = paymentPolicy !== "PAY_ONLINE" || !onlinePaymentAvailable;
  const [paymentMode, setPaymentMode] = useState<"PAY_ONLINE" | "PAY_AT_SPA">(
    allowOnlinePay ? "PAY_ONLINE" : "PAY_AT_SPA",
  );
  const [fulfillmentMode, setFulfillmentMode] = useState<"PICKUP" | "DELIVERY">("PICKUP");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [selectedDeliveryZoneId, setSelectedDeliveryZoneId] = useState<string>("");
  const [usePoints, setUsePoints] = useState(false);
  const [requestedPoints, setRequestedPoints] = useState("");
  const [paying, setPaying] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [instantSuccess, setInstantSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!portalData?.guest) return;
    setCustomerName((prev) => prev || `${portalData.guest?.firstName || ""} ${portalData.guest?.lastName || ""}`.trim());
    setCustomerPhone((prev) => prev || portalData.guest?.phone || "");
    setCustomerEmail((prev) => prev || portalData.guest?.email || portalData.email || "");
  }, [portalData]);

  const { categoryOptions, catCounts } = useMemo(() => {
    const counts: Record<string, number> = { ALL: retailProducts.length };
    const labels: Record<string, string> = {};
    for (const p of retailProducts) {
      const k = getProductCategoryKey(p);
      counts[k] = (counts[k] ?? 0) + 1;
      if (!labels[k]) {
        labels[k] = formatCategoryLabel(p.categoryName || "Other");
      }
    }
    const keys = Object.keys(labels).sort((a, b) =>
      counts[b] - counts[a] || labels[a].localeCompare(labels[b]),
    );
    const opts = [
      { key: "ALL", label: "All Products" },
      ...keys.map((key) => ({ key, label: labels[key] })),
    ];
    return { categoryOptions: opts, catCounts: counts };
  }, [retailProducts]);

  const featuredProducts = useMemo(() => {
    const available = retailProducts.filter((p) => p.inStock !== false && p.availableQty > 0);
    return (available.length > 0 ? available : retailProducts).slice(0, 4);
  }, [retailProducts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return retailProducts.filter((p) => {
      const isAvailable = p.inStock !== false && p.availableQty > 0;
      if (inStockOnly && !isAvailable) return false;
      if (cat !== "ALL" && getProductCategoryKey(p) !== cat) return false;
      if (q) {
        const hit =
          p.name.toLowerCase().includes(q) ||
          (p.brand || "").toLowerCase().includes(q) ||
          (p.description || "").toLowerCase().includes(q) ||
          (p.categoryName || "").toLowerCase().includes(q) ||
          (p.variantLabel || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [retailProducts, cat, inStockOnly, query]);

  const [visitorCountry, setVisitorCountry] = useState<string | null>(
    spa.visitorCountry ?? null,
  );

  useEffect(() => {
    if (spa.visitorCountry) {
      setVisitorCountry(spa.visitorCountry);
      return;
    }
    let cancelled = false;
    fetch(`/api/public/spa/${encodeURIComponent(slug)}/currency`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.detectedCountry) {
          setVisitorCountry(String(data.detectedCountry));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [slug, spa.visitorCountry]);

  const [selectedCountry, setSelectedCountry] = useState<string>("");
  const userPickedCountryRef = React.useRef(false);

  const deliveryZones = useMemo(
    () => (spa.deliveryZones ?? []).filter((z) => z.isActive !== false && z.scope !== "THERAPIST_DISPATCH"),
    [spa.deliveryZones],
  );
  const normalizedDeliveryZones = useMemo(
    () =>
      deliveryZones.map((z) => ({
        id: z.id,
        name: z.name,
        deliveryFee: Number(z.deliveryFee || 0),
        estimatedMinutes: z.estimatedMinutes ?? null,
        travelBufferMinutes: null,
        matchKeywords: z.matchKeywords ?? [],
        postalCodes: z.postalCodes ?? [],
        isActive: z.isActive !== false,
        scope: z.scope ?? "BOTH",
        country: z.country ?? null,
        city: z.city ?? null,
      })) as SpaDeliveryZone[],
    [deliveryZones],
  );
  const availableCountries = useMemo(() => {
    const map = new Map<string, string>();
    for (const z of normalizedDeliveryZones) {
      const c = (z.country ?? "").trim();
      if (c && !map.has(c.toLowerCase())) map.set(c.toLowerCase(), c);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [normalizedDeliveryZones]);

  useEffect(() => {
    if (userPickedCountryRef.current || availableCountries.length === 0) return;
    const match = filterZonesByVisitorCountry(normalizedDeliveryZones, visitorCountry);
    if (match.isFiltered && match.matchedCountry) {
      setSelectedCountry(match.matchedCountry);
    } else if (!selectedCountry) {
      setSelectedCountry(availableCountries[0]);
    }
  }, [visitorCountry, availableCountries, normalizedDeliveryZones, selectedCountry]);

  const countryScopedZones = useMemo(
    () =>
      filterZonesByVisitorCountry(
        normalizedDeliveryZones,
        selectedCountry || visitorCountry,
      ),
    [normalizedDeliveryZones, selectedCountry, visitorCountry],
  );
  const dropdownDeliveryZones = countryScopedZones.isFiltered
    ? countryScopedZones.zones
    : deliveryZones;
  const hasDeliveryZones = deliveryZones.length > 0;

  const zoneMatch = useMemo(() => {
    if (!hasDeliveryZones) return { zone: null, matches: [], autoMatched: false };
    const normalizedAddress = deliveryAddress.trim().toLowerCase();
    const rawMatches = normalizedAddress
      ? deliveryZones.filter((candidate) => {
          const hit = (token: string) => {
            const clean = token.trim().toLowerCase();
            if (!clean) return false;
            const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(normalizedAddress);
          };
          return (candidate.matchKeywords ?? []).some(hit) || (candidate.postalCodes ?? []).some(hit);
        })
      : [];
    const specificMatches = rawMatches.filter((z) => z.scope !== "PRODUCT_SHIPPING");
    const matches = specificMatches.length > 0 ? specificMatches : rawMatches;
    if (selectedDeliveryZoneId) {
      const picked = deliveryZones.find((z) => z.id === selectedDeliveryZoneId) ?? null;
      if (picked) return { zone: picked, matches, autoMatched: false };
    }
    if (matches.length === 1) {
      return { zone: matches[0], matches, autoMatched: true };
    }
    return { zone: null, matches, autoMatched: false };
  }, [deliveryZones, hasDeliveryZones, deliveryAddress, selectedDeliveryZoneId]);

  const hasRetailInCart = cart.some((c) => c.type === "RETAIL");
  const isMobileOnlySpa = spa?.operatingMode === "MOBILE_ONLY";
  const effectiveFulfillment: "PICKUP" | "DELIVERY" =
    hasRetailInCart && (isMobileOnlySpa || fulfillmentMode === "DELIVERY")
      ? "DELIVERY"
      : "PICKUP";
  const resolvedDeliveryFee = zoneMatch.zone
    ? Math.max(0, Number(zoneMatch.zone.deliveryFee) || 0)
    : null;
  const appliedDeliveryFee = effectiveFulfillment === "DELIVERY" ? (resolvedDeliveryFee ?? 0) : 0;
  const orderGrossTotal = cartSubtotal + appliedDeliveryFee;

  const activeLoyalty = portalData?.loyalty?.program ?? loyaltyProgram;
  const walletBalance = portalData?.authenticated
    ? Number(portalData.loyalty?.account?.pointsBalance ?? 0)
    : 0;
  const pointsPreview =
    paymentMode === "PAY_ONLINE" &&
    usePoints &&
    activeLoyalty?.isEnabled &&
    orderGrossTotal > 0 &&
    walletBalance > 0
      ? computeOnlinePointsPreview({
          billTotal: orderGrossTotal,
          pointsBalance: walletBalance,
          requestedPoints: requestedPoints.trim() ? Number(requestedPoints) : null,
          program: activeLoyalty,
        })
      : null;
  const [giftCardInput, setGiftCardInput] = useState("");
  const [appliedGiftCard, setAppliedGiftCard] = useState<{ code: string; remainingBalance: number } | null>(null);
  const [giftCardError, setGiftCardError] = useState<string | null>(null);
  const [checkingGiftCard, setCheckingGiftCard] = useState(false);
  const [verifiedGiftCard, setVerifiedGiftCard] = useState<VerifiedGiftCardData | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("giftCardRef");
    if (!ref) return;
    let active = true;
    fetch(`/api/public/spa/${encodeURIComponent(slug)}/gift-cards/verify?reference=${encodeURIComponent(ref)}`)
      .then(async (r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.ok && json.code) {
          setVerifiedGiftCard({
            code: String(json.code),
            amount: Number(json.amount || 0),
            currency: json.currency ? String(json.currency) : "NGN",
            spaName: json.spaName ? String(json.spaName) : spa.name,
            recipientName: json.recipientName ? String(json.recipientName) : undefined,
            recipientEmail: json.recipientEmail ? String(json.recipientEmail) : undefined,
            senderName: json.senderName ? String(json.senderName) : undefined,
            senderEmail: json.senderEmail ? String(json.senderEmail) : undefined,
            message: json.message ? String(json.message) : null,
            reference: json.reference ? String(json.reference) : ref,
            redeemUrl: json.redeemUrl ? String(json.redeemUrl) : undefined,
            cardDownloadUrl: json.cardDownloadUrl ? String(json.cardDownloadUrl) : undefined,
            emailsSent: Boolean(json.emailsSent),
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [slug]);

  const payableBeforeGiftCard = pointsPreview ? pointsPreview.remainingPayable : orderGrossTotal;
  const giftCardDiscount =
    paymentMode === "PAY_ONLINE" && appliedGiftCard
      ? Math.min(appliedGiftCard.remainingBalance, payableBeforeGiftCard)
      : 0;
  const netPayable = Math.max(0, Math.round((payableBeforeGiftCard - giftCardDiscount) * 100) / 100);

  async function applyGiftCard() {
    const code = giftCardInput.trim();
    if (!code) return;
    setCheckingGiftCard(true);
    setGiftCardError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/gift-cards/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, locationCode }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Invalid gift card code");
      setAppliedGiftCard({ code: String(json.code), remainingBalance: Number(json.remainingBalance || 0) });
    } catch (err) {
      setAppliedGiftCard(null);
      setGiftCardError(err instanceof Error ? err.message : "Invalid gift card code");
    } finally {
      setCheckingGiftCard(false);
    }
  }

  const qtyOf = (id: string) =>
    cart.find((c) => c.type === "RETAIL" && c.id === id)?.quantity ?? 0;

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) {
      setCheckoutError("Your bag is empty. Add products or packages first.");
      return;
    }
    if (!customerEmail.trim()) {
      setCheckoutError("Email address is required for your receipt.");
      return;
    }
    if (effectiveFulfillment === "DELIVERY" && deliveryAddress.trim().length < 5) {
      setCheckoutError("Please enter a delivery address for product delivery.");
      return;
    }
    if (effectiveFulfillment === "DELIVERY" && !hasDeliveryZones) {
      setCheckoutError(
        "Delivery zones are not configured for this Spa yet. Please contact the Spa to complete your order.",
      );
      return;
    }
    if (effectiveFulfillment === "DELIVERY" && !zoneMatch.zone) {
      setCheckoutError(
        zoneMatch.matches.length > 1
          ? "More than one delivery area matches this address. Please select your area."
          : "Please select your delivery area so we can calculate the exact delivery fee.",
      );
      return;
    }
    setPaying(true);
    setCheckoutError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationCode,
          kind: "STOREFRONT_CART",
          paymentMode,
          fulfillmentMode: effectiveFulfillment,
          deliveryAddress: effectiveFulfillment === "DELIVERY" ? deliveryAddress.trim() : null,
          deliveryZoneId:
            effectiveFulfillment === "DELIVERY" && zoneMatch.zone ? zoneMatch.zone.id : null,
          country: selectedCountry || visitorCountry || undefined,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          redeemPoints:
            paymentMode === "PAY_ONLINE" && pointsPreview && pointsPreview.pointsUsed > 0
              ? pointsPreview.pointsUsed
              : undefined,
          giftCardCode:
            paymentMode === "PAY_ONLINE" && appliedGiftCard
              ? appliedGiftCard.code
              : undefined,
          items: cart.map((c) => ({ type: c.type, id: c.id, quantity: c.quantity })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to initialize checkout");
      if (json.instantPayAtSpa || (json.instantPaidByPoints && json.receipt)) {
        clearCart();
        setInstantSuccess(
          json.orderNumber || json.receipt?.orderNumber || "Confirmed",
        );
        void refreshPortal();
        return;
      }
      if (!json.authorizationUrl) {
        throw new Error(
          "Online payment link could not be created. Please try again or choose Pay at spa.",
        );
      }
      window.location.href = json.authorizationUrl;
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "Checkout failed");
    } finally {
      setPaying(false);
    }
  }

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="PRODUCTS"
      theme="boutique"
      pageEyebrow="The Boutique"
      pageTitle="Products"
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
      hideMiniCartBar={view === "CHECKOUT"}
      onProceedToCheckout={() => {
        setView("CHECKOUT");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      <div className="space-y-6 pb-4 sm:space-y-8">
        {/* ── Storefront Hero ──────────────────────────────────────── */}
        <section className="spa-rise relative overflow-hidden rounded-[28px] shadow-[0_24px_52px_-28px_rgba(16,32,26,0.45)]">
          <img
            src={SPA_ASSETS.products}
            alt={`${spa.name} Beauty & Wellness Boutique`}
            className="h-48 w-full object-cover sm:h-60"
            loading="eager"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#14221c]/88 via-[#14221c]/52 to-transparent"
          />
          <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-8">
            <span className="spa-eyebrow text-[#e5cfa4]">Apothecary &amp; Skincare</span>
            <h1 className="spa-display mt-1 max-w-lg text-3xl font-semibold leading-tight text-white sm:text-5xl">
              Take the ritual home.
            </h1>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-white/85 sm:text-sm">
              Botanical skincare, nourishing haircare, body rituals, and curated beauty essentials available from our spa boutique.
            </p>
          </div>
        </section>

        {/* ── Storefront Sub-Navigation Tabs ───────────────────────── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-full border border-[color:var(--line)] bg-white p-1 shadow-sm">
            {[
              { k: "SHOP" as const, l: `Shop (${retailProducts.length})` },
              { k: "CHECKOUT" as const, l: `Bag & Checkout (${cartCount})` },
              { k: "ORDERS" as const, l: "Order History" },
            ].map((t) => (
              <button
                key={t.k}
                type="button"
                onClick={() => setView(t.k)}
                className={`rounded-full px-3.5 py-2 text-xs font-semibold transition sm:px-4 ${
                  view === t.k ? "bg-[color:var(--ink)] text-white" : "text-[color:var(--muted)]"
                }`}
              >
                {t.l}
              </button>
            ))}
          </div>
          {view === "SHOP" && (
            <button
              type="button"
              onClick={() => setInStockOnly((v) => !v)}
              className={`spa-pill min-h-[36px] text-xs ${inStockOnly ? "spa-pill-active" : ""}`}
            >
              In stock only
            </button>
          )}
        </div>

        {/* ── SHOP VIEW ────────────────────────────────────────────── */}
        {view === "SHOP" && (
          <div className="space-y-6">
            <GiftCardSuccessModal
              card={verifiedGiftCard}
              fallbackSpaName={spa.name}
              onClose={() => setVerifiedGiftCard(null)}
            />
            <GiftCardBanner slug={slug} spaName={spa.name} />
            {/* Search */}
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("searchProductsPlaceholder")}
                className="spa-field pl-10 pr-10"
                aria-label={t("searchProductsAria")}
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

            {/* Category Rail */}
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
              {categoryOptions.map((c) => {
                const count = catCounts[c.key] ?? 0;
                if (c.key !== "ALL" && count === 0) return null;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setCat(c.key)}
                    className={`spa-pill ${cat === c.key ? "spa-pill-active" : ""}`}
                  >
                    {c.label}
                    {count > 0 && <span className="text-[10px] opacity-70">({count})</span>}
                  </button>
                );
              })}
            </div>

            {/* Featured Products Shelf */}
            {!query && cat === "ALL" && featuredProducts.length > 0 && (
              <section className="space-y-3">
                <div>
                  <span className="spa-eyebrow text-[color:var(--champagne)]">Editor&apos;s Pick</span>
                  <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                    Featured essentials
                  </h2>
                </div>
                <div className="spa-scroll-snap no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
                  {featuredProducts.map((prod) => {
                    const isAvailable = prod.inStock !== false && prod.availableQty > 0;
                    const qty = qtyOf(prod.id);
                    return (
                      <article
                        key={prod.id}
                        className="spa-surface group flex w-[68vw] max-w-[260px] shrink-0 flex-col overflow-hidden bg-[linear-gradient(160deg,#ffffff_0%,#f9f4eb_100%)] sm:w-auto sm:max-w-none"
                      >
                        <Link
                          href={spaPortalHref(slug, `/products/${prod.id}`, { location: locationCode })}
                          className="relative h-40 w-full overflow-hidden bg-[#f2ece1]"
                        >
                          <img
                            src={prod.imageUrl || SPA_ASSETS.products}
                            alt={prod.name}
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                            loading="lazy"
                          />
                          <span className="absolute left-2.5 top-2.5 spa-badge spa-badge-gold">
                            Featured
                          </span>
                        </Link>
                        <div className="flex flex-1 flex-col p-3.5">
                          {prod.brand && (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                              {prod.brand}
                            </span>
                          )}
                          <Link href={spaPortalHref(slug, `/products/${prod.id}`, { location: locationCode })}>
                            <h3 className="line-clamp-1 text-sm font-bold text-[color:var(--ink)]">
                              {prod.name}
                            </h3>
                          </Link>
                          <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                            <span className="text-sm font-bold tabular-nums text-[color:var(--ink)]">
                              {fmtNaira(prod.price)}
                            </span>
                            {isAvailable ? (
                              <button
                                type="button"
                                onClick={() =>
                                  addToCart({
                                    type: "RETAIL",
                                    id: prod.id,
                                    name: prod.name,
                                    unitPrice: prod.price,
                                    maxQty: prod.availableQty,
                                    imageUrl: prod.imageUrl,
                                  })
                                }
                                className="spa-button spa-button-ink spa-button-sm min-h-[34px] px-3 text-[11px]"
                              >
                                <IconPlus className="h-3 w-3" /> {qty > 0 ? `(${qty})` : "Add"}
                              </button>
                            ) : (
                              <span className="spa-badge spa-badge-danger">Sold out</span>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Full Catalog Grid */}
            <section className="space-y-3">
              <div className="flex items-end justify-between gap-2">
                <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                  {categoryOptions.find((c) => c.key === cat)?.label || "All Products"}
                </h2>
                <span className="text-xs font-medium text-[color:var(--muted)]">
                  {filtered.length} product{filtered.length === 1 ? "" : "s"}
                </span>
              </div>

              {filtered.length === 0 ? (
                <div className="spa-surface flex flex-col items-center p-10 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                    <IconBag className="h-6 w-6" />
                  </span>
                  <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                    {retailProducts.length === 0
                      ? "Boutique shelves are being curated"
                      : "No products match your search"}
                  </h3>
                  <p className="mt-1 max-w-sm text-xs leading-relaxed text-[color:var(--muted)]">
                    {retailProducts.length === 0
                      ? "Retail skincare and wellness products will appear here as soon as they are published online."
                      : "Try clearing your search or switching product categories."}
                  </p>
                  {retailProducts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCat("ALL");
                        setQuery("");
                        setInStockOnly(false);
                      }}
                      className="spa-button spa-button-outline spa-button-sm mt-4"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                  {filtered.map((prod) => {
                    const isAvailable = prod.inStock !== false && prod.availableQty > 0;
                    const qty = qtyOf(prod.id);
                    const detailHref = spaPortalHref(slug, `/products/${prod.id}`, {
                      location: locationCode,
                    });
                    return (
                      <article
                        key={prod.id}
                        className="spa-surface group flex flex-col overflow-hidden"
                      >
                        <Link
                          href={detailHref}
                          className="relative h-36 w-full overflow-hidden bg-[#f2ece1] sm:h-44"
                        >
                          <img
                            src={prod.imageUrl || SPA_ASSETS.products}
                            alt={prod.name}
                            className={`h-full w-full object-cover transition duration-500 ${
                              isAvailable ? "group-hover:scale-105" : "opacity-60 grayscale"
                            }`}
                            loading="lazy"
                          />
                          {!isAvailable ? (
                            <span className="absolute left-2.5 top-2.5 spa-badge spa-badge-danger">
                              Out of stock
                            </span>
                          ) : prod.availableQty <= 5 ? (
                            <span className="absolute left-2.5 top-2.5 spa-badge spa-badge-gold">
                              Only {prod.availableQty} left
                            </span>
                          ) : null}
                        </Link>
                        <div className="flex flex-1 flex-col p-3.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                            {prod.brand || prod.categoryName || "Boutique"}
                          </span>
                          <Link href={detailHref}>
                            <h3 className="mt-0.5 line-clamp-2 text-[13px] font-bold leading-snug text-[color:var(--ink)] sm:text-sm">
                              {prod.name}
                            </h3>
                          </Link>
                          {prod.variantLabel && (
                            <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                              {prod.variantLabel}
                            </p>
                          )}
                          <div className="mt-auto pt-3">
                            <div className="mb-2 flex items-baseline justify-between gap-2">
                              <span className="text-sm font-bold tabular-nums text-[color:var(--ink)] sm:text-base">
                                {fmtNaira(prod.price)}
                              </span>
                            </div>
                            {!isAvailable ? (
                              <button
                                type="button"
                                disabled
                                className="spa-button spa-button-outline spa-button-sm w-full"
                              >
                                Unavailable
                              </button>
                            ) : qty === 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  addToCart({
                                    type: "RETAIL",
                                    id: prod.id,
                                    name: prod.name,
                                    unitPrice: prod.price,
                                    maxQty: prod.availableQty,
                                    imageUrl: prod.imageUrl,
                                  })
                                }
                                className="spa-button spa-button-ink spa-button-sm w-full"
                              >
                                <IconPlus className="h-3.5 w-3.5" /> Add to bag
                              </button>
                            ) : (
                              <div className="flex items-center justify-between gap-1 rounded-full border border-[color:var(--line-strong)] bg-white p-1">
                                <button
                                  type="button"
                                  onClick={() => decCartLine("RETAIL", prod.id)}
                                  className="spa-icon-button h-7 w-7"
                                  aria-label={`Remove one ${prod.name}`}
                                >
                                  <IconMinus className="h-3 w-3" />
                                </button>
                                <span className="text-xs font-bold tabular-nums text-[color:var(--ink)]">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    addToCart({
                                      type: "RETAIL",
                                      id: prod.id,
                                      name: prod.name,
                                      unitPrice: prod.price,
                                      maxQty: prod.availableQty,
                                      imageUrl: prod.imageUrl,
                                    })
                                  }
                                  disabled={qty >= prod.availableQty}
                                  className="spa-icon-button h-7 w-7 disabled:opacity-40"
                                  aria-label={`Add one ${prod.name}`}
                                >
                                  <IconPlus className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ── CHECKOUT VIEW ────────────────────────────────────────── */}
        {view === "CHECKOUT" && (
          instantSuccess ? (
            <section className="spa-surface mx-auto max-w-lg space-y-4 p-8 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#e7f4ed] text-[#1a6847]">
                <IconCheck className="h-6 w-6" />
              </span>
              <h2 className="spa-display text-3xl font-semibold text-[color:var(--ink)]">
                Order confirmed
              </h2>
              <p className="text-xs text-[color:var(--muted)]">
                Order <strong className="font-mono text-[color:var(--ink)]">{instantSuccess}</strong> has been placed with your loyalty points.
              </p>
              <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setInstantSuccess(null);
                    setView("ORDERS");
                  }}
                  className="spa-button spa-button-ink spa-button-sm"
                >
                  View order history
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInstantSuccess(null);
                    setView("SHOP");
                  }}
                  className="spa-button spa-button-outline spa-button-sm"
                >
                  Continue shopping
                </button>
              </div>
            </section>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[1.25fr_0.95fr] lg:items-start">
              <section className="spa-surface min-w-0 space-y-4 overflow-hidden p-4 sm:p-6">
                <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                  Shopping bag ({cartCount})
                </h2>
                {cart.length === 0 ? (
                  <div className="spa-surface-soft space-y-3 p-8 text-center">
                    <p className="text-xs text-[color:var(--muted)]">
                      Your bag is currently empty. Browse our products or VIP packages to add items.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setView("SHOP")}
                        className="spa-button spa-button-ink spa-button-sm"
                      >
                        Browse products
                      </button>
                      <Link
                        href={spaPortalHref(slug, "/packages", { location: locationCode })}
                        className="spa-button spa-button-outline spa-button-sm"
                      >
                        Explore packages
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-[color:var(--line)]">
                    {cart.map((line) => (
                      <div
                        key={`${line.type}-${line.id}`}
                        className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-3.5"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <img
                            src={line.imageUrl || (line.type === "RETAIL" ? SPA_ASSETS.products : SPA_ASSETS.packages)}
                            alt={line.name}
                            className="h-14 w-14 shrink-0 rounded-2xl bg-[#f2ece1] object-cover sm:h-16 sm:w-16"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                              {line.type}
                            </span>
                            <div className="truncate text-sm font-bold text-[color:var(--ink)]">
                              {line.name}
                            </div>
                            <div className="text-xs tabular-nums text-[color:var(--muted)]">
                              {fmtNaira(line.unitPrice)} each
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center justify-between gap-2 pl-[68px] sm:justify-end sm:pl-0">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => decCartLine(line.type, line.id)}
                              className="spa-icon-button h-8 w-8"
                              aria-label={`Decrease ${line.name}`}
                            >
                              <IconMinus className="h-3 w-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-bold tabular-nums">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => addToCart(line)}
                              disabled={Boolean(line.maxQty && line.quantity >= line.maxQty)}
                              className="spa-icon-button h-8 w-8 disabled:opacity-40"
                              aria-label={`Increase ${line.name}`}
                            >
                              <IconPlus className="h-3 w-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeCartLine(line.type, line.id)}
                            className="spa-icon-button h-8 w-8 text-[#9e352e]"
                            aria-label={`Remove ${line.name}`}
                          >
                            <IconTrash className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <form onSubmit={handleCheckout} className="spa-surface min-w-0 space-y-4 overflow-hidden p-4 sm:p-6">
                <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
                  Checkout details
                </h2>

                {activeLoyalty?.isEnabled && portalData?.authenticated && walletBalance > 0 && cartSubtotal > 0 && (
                  <div className="space-y-2 rounded-2xl border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] p-3.5 text-xs">
                    <label className="flex cursor-pointer items-center justify-between gap-2 font-semibold text-[#6e5220]">
                      <span>
                        Redeem {activeLoyalty.programName} ({walletBalance.toLocaleString()} pts)
                      </span>
                      <input
                        type="checkbox"
                        checked={usePoints}
                        onChange={(e) => setUsePoints(e.target.checked)}
                        className="h-4 w-4 accent-[color:var(--brand-deep)]"
                      />
                    </label>
                    {usePoints && activeLoyalty.allowPartialRedemption && (
                      <input
                        type="number"
                        min={0}
                        max={walletBalance}
                        value={requestedPoints}
                        onChange={(e) => setRequestedPoints(e.target.value)}
                        placeholder="Points to apply (blank = max)"
                        className="spa-field min-h-[38px] py-1.5 text-xs"
                      />
                    )}
                  </div>
                )}

                <div className="space-y-2.5">
                  <div>
                    <label className="spa-label" htmlFor="shop-name">Full name</label>
                    <input
                      id="shop-name"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Your full name"
                      className="spa-field"
                    />
                  </div>
                  <div>
                    <label className="spa-label" htmlFor="shop-phone">Phone number</label>
                    <input
                      id="shop-phone"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+234 ..."
                      className="spa-field"
                    />
                  </div>
                  <div>
                    <label className="spa-label" htmlFor="shop-email">Email for receipt</label>
                    <input
                      id="shop-email"
                      type="email"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="spa-field"
                    />
                  </div>
                </div>

                {hasRetailInCart && (
                  <div className="space-y-2 border-t border-[color:var(--line)] pt-3">
                    <div className="spa-label">
                      {isMobileOnlySpa ? "Delivery (mobile spa)" : "Fulfillment option"}
                    </div>
                    {isMobileOnlySpa ? (
                      <div className="flex items-center justify-between rounded-xl border border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] px-3 py-2.5 text-[color:var(--brand-text)]">
                        <span className="text-xs font-semibold">Delivery only</span>
                        <span className="text-[10px] font-medium opacity-85">
                          {!hasDeliveryZones
                            ? "Zones not set"
                            : !zoneMatch.zone
                              ? "By location"
                              : resolvedDeliveryFee && resolvedDeliveryFee > 0
                                ? `+${fmtNaira(resolvedDeliveryFee)}`
                                : "Free"}
                        </span>
                      </div>
                    ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={effectiveFulfillment === "PICKUP"}
                        onClick={() => setFulfillmentMode("PICKUP")}
                        className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition ${
                          effectiveFulfillment === "PICKUP"
                            ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                            : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)]"
                        }`}
                      >
                        <span className="text-xs font-semibold">Pickup at spa</span>
                        <span className="text-[10px] font-normal opacity-80">Free</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={effectiveFulfillment === "DELIVERY"}
                        onClick={() => setFulfillmentMode("DELIVERY")}
                        className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition ${
                          effectiveFulfillment === "DELIVERY"
                            ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                            : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)]"
                        }`}
                      >
                        <span className="text-xs font-semibold">Delivery</span>
                        <span className="text-[10px] font-normal opacity-80">
                          {!hasDeliveryZones
                            ? "Zones not set"
                            : !zoneMatch.zone
                              ? "By location"
                              : resolvedDeliveryFee && resolvedDeliveryFee > 0
                                ? `+${fmtNaira(resolvedDeliveryFee)}`
                                : "Free"}
                        </span>
                      </button>
                    </div>
                    )}
                    {effectiveFulfillment === "DELIVERY" && (
                      <div className="space-y-2">
                        <div>
                          <label className="spa-label" htmlFor="shop-delivery-address">
                            Delivery address
                          </label>
                          <textarea
                            id="shop-delivery-address"
                            rows={2}
                            required
                            value={deliveryAddress}
                            onChange={(e) => {
                              setDeliveryAddress(e.target.value);
                              if (selectedDeliveryZoneId) setSelectedDeliveryZoneId("");
                            }}
                            placeholder="Street, area, landmark (e.g. Kubwa, Wuse 2, Gwarinpa)"
                            className="spa-field min-h-[60px] py-2 text-xs"
                          />
                        </div>
                        {hasDeliveryZones ? (
                          <div className="space-y-1.5">
                            {zoneMatch.zone && zoneMatch.autoMatched ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#b9dec9] bg-[#eef7f1] px-3 py-2 text-[11px] text-[#1a6847]">
                                <span className="font-semibold">
                                  Auto-matched: {zoneMatch.zone.name}
                                  {zoneMatch.zone.estimatedMinutes ? ` · ~${zoneMatch.zone.estimatedMinutes} min` : ""}
                                </span>
                                <span className="font-bold tabular-nums">
                                  {Number(zoneMatch.zone.deliveryFee) > 0
                                    ? fmtNaira(Number(zoneMatch.zone.deliveryFee))
                                    : "Free"}
                                </span>
                              </div>
                            ) : null}
                            {(!zoneMatch.zone || !zoneMatch.autoMatched) && (
                              <div className="space-y-2.5">
                                {availableCountries.length > 1 && (
                                  <div>
                                    <label className="spa-label" htmlFor="shop-delivery-country">
                                      Country
                                    </label>
                                    <SpaPortalSelect
                                      size="sm"
                                      value={selectedCountry || countryScopedZones.matchedCountry || availableCountries[0]}
                                      searchable={availableCountries.length >= 7}
                                      onValueChange={(v) => {
                                        userPickedCountryRef.current = true;
                                        setSelectedCountry(v);
                                        setSelectedDeliveryZoneId("");
                                      }}
                                      aria-label="Country"
                                      options={availableCountries.map((countryName) => ({
                                        value: countryName,
                                        label: countryName,
                                      }))}
                                    />
                                  </div>
                                )}
                                <div>
                                  <label className="spa-label" htmlFor="shop-delivery-zone">
                                    Delivery area
                                    {countryScopedZones.matchedCountry
                                      ? ` (${countryScopedZones.matchedCountry})`
                                      : ""}
                                  </label>
                                  <SpaPortalSelect
                                    size="sm"
                                    value={zoneMatch.zone?.id ?? selectedDeliveryZoneId}
                                    onValueChange={(v) => setSelectedDeliveryZoneId(v)}
                                    placeholder={
                                      zoneMatch.matches.length > 1
                                        ? "Multiple areas match — select your area"
                                        : "Select your delivery area"
                                    }
                                    searchPlaceholder="Search delivery areas…"
                                    aria-label="Delivery area"
                                    options={[
                                      {
                                        value: "",
                                        label:
                                          zoneMatch.matches.length > 1
                                            ? "Multiple areas match — select your area"
                                            : "Select your delivery area",
                                      },
                                      ...dropdownDeliveryZones.map((z) => ({
                                        value: z.id,
                                        label: z.name,
                                        description: `${Number(z.deliveryFee) > 0 ? fmtNaira(Number(z.deliveryFee)) : "Free"}${
                                          z.estimatedMinutes ? ` · ~${z.estimatedMinutes} min` : ""
                                        }`,
                                      })),
                                    ]}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                            Delivery zones are not configured for this Spa yet. Please contact the Spa to complete a delivery order.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5 border-t border-[color:var(--line)] pt-3">
                  <div className="spa-label">Payment method</div>
                  {allowOnlinePay && allowSpaPay ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={paymentMode === "PAY_ONLINE"}
                        onClick={() => setPaymentMode("PAY_ONLINE")}
                        className={`rounded-xl border px-3 py-2.5 text-left transition ${
                          paymentMode === "PAY_ONLINE"
                            ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                            : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)]"
                        }`}
                      >
                        <p className="text-xs font-semibold">Pay online now</p>
                        <p className="text-[10px] opacity-80">Instant confirmation</p>
                      </button>
                      <button
                        type="button"
                        aria-pressed={paymentMode === "PAY_AT_SPA"}
                        onClick={() => setPaymentMode("PAY_AT_SPA")}
                        className={`rounded-xl border px-3 py-2.5 text-left transition ${
                          paymentMode === "PAY_AT_SPA"
                            ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                            : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)]"
                        }`}
                      >
                        <p className="text-xs font-semibold">Pay at spa</p>
                        <p className="text-[10px] opacity-80">Pay on arrival</p>
                      </button>
                    </div>
                  ) : allowOnlinePay ? (
                    <div className="flex items-center justify-between rounded-xl border border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] px-3.5 py-2.5 text-[color:var(--brand-text)]">
                      <div>
                        <p className="text-xs font-semibold">Pay online now</p>
                        <p className="text-[10px] opacity-80">Secure payment · Instant confirmation</p>
                      </div>
                      <IconShield className="h-4 w-4 shrink-0" />
                    </div>
                  ) : (
                    <div className="flex items-center justify-between rounded-xl border border-[color:var(--line-strong)] bg-white px-3.5 py-2.5 text-[color:var(--ink)]">
                      <div>
                        <p className="text-xs font-semibold">Pay at spa</p>
                        <p className="text-[10px] text-[color:var(--muted)]">Complete payment upon arrival</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-[color:var(--line)] pt-3 text-xs">
                  <div className="flex justify-between text-[color:var(--muted)]">
                    <span>Subtotal</span>
                    <span className="font-semibold tabular-nums text-[color:var(--ink)]">
                      {fmtNaira(cartSubtotal)}
                    </span>
                  </div>
                  {appliedDeliveryFee > 0 && (
                    <div className="flex justify-between gap-2 text-[color:var(--muted)]">
                      <span className="truncate">
                        Delivery fee{zoneMatch.zone ? ` (${zoneMatch.zone.name})` : ""}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-[color:var(--ink)]">
                        {fmtNaira(appliedDeliveryFee)}
                      </span>
                    </div>
                  )}
                  {pointsPreview && pointsPreview.discountAmount > 0 && (
                    <div className="flex justify-between text-[#1a6847]">
                      <span>Loyalty discount ({pointsPreview.pointsUsed.toLocaleString()} pts)</span>
                      <span className="font-semibold tabular-nums">
                        -{fmtNaira(pointsPreview.discountAmount)}
                      </span>
                    </div>
                  )}
                  {paymentMode === "PAY_ONLINE" && (
                    <div className="space-y-1.5 border-t border-[color:var(--line)] pt-2">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={giftCardInput}
                          onChange={(e) => setGiftCardInput(e.target.value.toUpperCase())}
                          placeholder="E-Gift Card code (e.g. GIFT-...)"
                          className="spa-field flex-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={checkingGiftCard || !giftCardInput.trim()}
                          onClick={() => void applyGiftCard()}
                          className="spa-button spa-button-outline shrink-0 px-3 text-xs"
                        >
                          {checkingGiftCard ? "…" : appliedGiftCard ? "Applied" : "Apply"}
                        </button>
                      </div>
                      {giftCardError && (
                        <p className="text-[11px] font-medium text-rose-500">{giftCardError}</p>
                      )}
                      {appliedGiftCard && (
                        <div className="flex items-center justify-between text-[11px] text-[#1a6847]">
                          <span>
                            Gift card <code>{appliedGiftCard.code}</code> (bal {fmtNaira(appliedGiftCard.remainingBalance)})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedGiftCard(null);
                              setGiftCardInput("");
                            }}
                            className="underline"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {giftCardDiscount > 0 && (
                    <div className="flex justify-between text-[#1a6847]">
                      <span>Gift card applied</span>
                      <span className="font-semibold tabular-nums">
                        -{fmtNaira(giftCardDiscount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1.5 text-base font-bold text-[color:var(--ink)]">
                    <span>Total payable</span>
                    <span className="tabular-nums">{fmtNaira(netPayable)}</span>
                  </div>
                  {paymentMode !== "PAY_AT_SPA" && (
                    <CurrencyEstimateNote slug={slug} baseAmount={netPayable} country={selectedCountry || visitorCountry} />
                  )}
                </div>

                {checkoutError && (
                  <p className="rounded-xl border border-[#f5cbc7] bg-[#fdecea] p-3 text-xs font-medium text-[#9e352e]">
                    {checkoutError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={paying || cart.length === 0}
                  className="spa-button spa-button-ink w-full"
                >
                  {paying
                    ? paymentMode === "PAY_AT_SPA"
                      ? "Placing order..."
                      : "Preparing secure payment..."
                    : paymentMode === "PAY_AT_SPA"
                      ? `Place order · Pay at spa (${fmtNaira(netPayable)})`
                      : netPayable === 0 && pointsPreview && pointsPreview.pointsUsed > 0
                        ? "Complete order with points"
                        : `Pay ${fmtNaira(netPayable)} online`}
                </button>

                <p className="flex items-start gap-1.5 text-[11px] text-[color:var(--muted)]">
                  <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {paymentMode === "PAY_AT_SPA"
                    ? "Your order will be sent to reception for confirmation and payment collection."
                    : "Protected checkout powered by our verified spa payment gateway."}
                </p>
              </form>
            </div>
          )
        )}

        {/* ── ORDER HISTORY VIEW ───────────────────────────────────── */}
        {view === "ORDERS" && (
          <section className="space-y-4">
            <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
              Order history
            </h2>
            {!portalData?.authenticated ? (
              <div className="spa-ink-panel flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative z-10 max-w-md">
                  <span className="spa-eyebrow text-[#e5cfa4]">Order Tracking</span>
                  <h3 className="spa-display mt-1 text-2xl font-semibold text-white">
                    Sign in to view your orders
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-white/75">
                    Access past product purchases, package codes, memberships, and payment receipts using passwordless email verification.
                  </p>
                </div>
                <Link
                  href={spaPortalHref(slug, "", { location: locationCode, tab: "PROFILE" })}
                  className="spa-button spa-button-light spa-button-sm relative z-10 shrink-0 self-start sm:self-center"
                >
                  Sign in with email
                </Link>
              </div>
            ) : portalData.orders.length === 0 ? (
              <div className="spa-surface flex flex-col items-center p-10 text-center">
                <IconBag className="h-7 w-7 text-[color:var(--muted-light)]" />
                <h3 className="spa-display mt-3 text-2xl font-semibold text-[color:var(--ink)]">
                  No orders yet
                </h3>
                <p className="mt-1 text-xs text-[color:var(--muted)]">
                  Completed product, package, and membership purchases will appear here.
                </p>
                <button
                  type="button"
                  onClick={() => setView("SHOP")}
                  className="spa-button spa-button-ink spa-button-sm mt-4"
                >
                  Start shopping
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {portalData.orders.map((order) => (
                  <article key={order.id} className="spa-surface space-y-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[color:var(--ink)]">
                            #{order.orderNumber}
                          </span>
                          <span className={statusBadgeClass(order.paymentStatus)}>
                            {order.paymentStatus}
                          </span>
                          <span className="spa-badge spa-badge-ink">{order.status}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-[color:var(--muted)]">
                          {new Date(order.createdAt).toLocaleString([], {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </p>
                      </div>
                      <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                        {fmtNaira(order.total)}
                      </span>
                    </div>
                    <div className="divide-y divide-[color:var(--line)] border-t border-[color:var(--line)] pt-2 text-xs">
                      {order.items.map((it) => (
                        <div key={it.id} className="flex justify-between gap-2 py-1.5">
                          <span className="text-[color:var(--ink-2)]">
                            {it.quantity}× {it.name}
                          </span>
                          <span className="font-semibold tabular-nums text-[color:var(--ink)]">
                            {fmtNaira(it.total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </SpaPortalShell>
  );
}
