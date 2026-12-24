"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  SPA_ASSETS,
  fmtNaira,
  spaPortalHref,
  type RetailProductItem,
  type SpaInfo,
} from "./types";
import { SpaPortalShell } from "./SpaPortalShell";
import { useSpaCart } from "./useSpaCart";
import { useSpaPortalSession } from "./useSpaPortalSession";
import { IconBag, IconCheck, IconMinus, IconPlus, IconShield } from "./Icons";

type ProductDetailPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  product: RetailProductItem;
  relatedProducts: RetailProductItem[];
};

export function ProductDetailPageClient({
  slug,
  locationCode,
  spa,
  locations,
  product,
  relatedProducts,
}: ProductDetailPageClientProps) {
  const { cart, addToCart, decCartLine, removeCartLine } = useSpaCart(slug, locationCode);
  const { portalData } = useSpaPortalSession(slug, locationCode);

  const isAvailable = product.inStock !== false && product.availableQty > 0;
  const [qty, setQty] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);

  const handleAdd = () => {
    if (!isAvailable) return;
    addToCart(
      {
        type: "RETAIL",
        id: product.id,
        name: product.name,
        unitPrice: product.price,
        maxQty: product.availableQty,
        imageUrl: product.imageUrl,
      },
      qty,
    );
    setAddedFeedback(true);
    window.setTimeout(() => setAddedFeedback(false), 1800);
  };

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="PRODUCTS"
      theme="boutique"
      pageEyebrow="The Boutique"
      pageTitle={product.name}
      backHref={spaPortalHref(slug, "/products", { location: locationCode })}
      backLabel="Back to Products"
      hideFab
      extraBottomPadding
      portalData={portalData}
      cart={cart}
      onAddToCart={addToCart}
      onDecCartLine={decCartLine}
      onRemoveCartLine={removeCartLine}
    >
      <div className="space-y-8 pb-8">
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start lg:gap-10">
          {/* Product Gallery Image */}
          <div className="spa-surface overflow-hidden bg-[#f4efe7]">
            <img
              src={product.imageUrl || SPA_ASSETS.products}
              alt={product.name}
              className={`h-80 w-full object-cover sm:h-[420px] ${
                isAvailable ? "" : "opacity-65 grayscale"
              }`}
              loading="eager"
            />
          </div>

          {/* Product Details */}
          <div className="space-y-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {product.brand && (
                  <span className="spa-eyebrow text-[color:var(--champagne)]">{product.brand}</span>
                )}
                {product.categoryName && (
                  <span className="spa-badge spa-badge-ink">{product.categoryName}</span>
                )}
                {isAvailable ? (
                  <span className="spa-badge spa-badge-success">
                    {product.availableQty <= 5
                      ? `Only ${product.availableQty} left`
                      : "In stock"}
                  </span>
                ) : (
                  <span className="spa-badge spa-badge-danger">Out of stock</span>
                )}
              </div>
              <h1 className="spa-display mt-2 text-3xl font-semibold leading-tight text-[color:var(--ink)] sm:text-5xl">
                {product.name}
              </h1>
              {product.variantLabel && (
                <p className="mt-1 text-sm text-[color:var(--muted)]">{product.variantLabel}</p>
              )}
              <div className="mt-3 text-2xl font-bold tabular-nums text-[color:var(--ink)] sm:text-3xl">
                {fmtNaira(product.price)}
              </div>
            </div>

            {product.description ? (
              <p className="text-sm leading-relaxed text-[color:var(--ink-2)]">
                {product.description}
              </p>
            ) : (
              <p className="text-sm leading-relaxed text-[color:var(--muted)]">
                Available exclusively through {spa.name}. Pickup at spa reception or ask our specialists how to incorporate this item into your home ritual.
              </p>
            )}

            {/* Quantity & Add to Bag */}
            {isAvailable ? (
              <div className="space-y-3 pt-2">
                <div className="flex items-center gap-3">
                  <div className="inline-flex items-center gap-3 rounded-full border border-[color:var(--line-strong)] bg-white p-1.5">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      className="spa-icon-button h-8 w-8"
                      aria-label="Decrease quantity"
                    >
                      <IconMinus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-6 text-center text-sm font-bold tabular-nums">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(product.availableQty, q + 1))}
                      disabled={qty >= product.availableQty}
                      className="spa-icon-button h-8 w-8 disabled:opacity-40"
                      aria-label="Increase quantity"
                    >
                      <IconPlus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleAdd}
                    className="spa-button spa-button-ink flex-1"
                  >
                    {addedFeedback ? (
                      <>
                        <IconCheck className="h-4 w-4" /> Added to bag
                      </>
                    ) : (
                      <>
                        <IconBag className="h-4 w-4" /> Add to bag · {fmtNaira(product.price * qty)}
                      </>
                    )}
                  </button>
                </div>

                <Link
                  href={spaPortalHref(slug, "/products", { location: locationCode, view: "checkout" })}
                  className="spa-button spa-button-outline w-full"
                >
                  Go to checkout
                </Link>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#f5cbc7] bg-[#fdecea] p-4 text-xs text-[#9e352e]">
                <strong>Currently out of stock.</strong> This product cannot be purchased right now. Please contact reception for restock dates.
              </div>
            )}

            <div className="spa-surface-soft space-y-2 p-4 text-xs text-[color:var(--ink-2)]">
              {product.sku && (
                <div className="flex justify-between">
                  <span className="text-[color:var(--muted)]">Product code</span>
                  <span className="font-mono font-semibold">{product.sku}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[color:var(--muted)]">Availability</span>
                <span className="font-semibold">
                  {isAvailable
                    ? product.availableQty >= 99
                      ? "Available"
                      : `${product.availableQty} in stock`
                    : "Out of stock"}
                </span>
              </div>
              <p className="flex items-center gap-1.5 border-t border-[color:var(--line)] pt-2 text-[11px] text-[color:var(--muted)]">
                <IconShield className="h-3.5 w-3.5 shrink-0" /> Authentic retail stock verified by {spa.name}.
              </p>
            </div>
          </div>
        </div>

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="space-y-3.5">
            <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
              Pair it with
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {relatedProducts.slice(0, 4).map((rel) => (
                <Link
                  key={rel.id}
                  href={spaPortalHref(slug, `/products/${rel.id}`, { location: locationCode })}
                  className="spa-surface group overflow-hidden"
                >
                  <div className="h-32 w-full overflow-hidden bg-[#f2ece1]">
                    <img
                      src={rel.imageUrl || SPA_ASSETS.products}
                      alt={rel.name}
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      loading="lazy"
                    />
                  </div>
                  <div className="p-3">
                    <div className="truncate text-xs font-bold text-[color:var(--ink)]">{rel.name}</div>
                    <div className="mt-1 text-xs font-semibold tabular-nums text-[color:var(--muted)]">
                      {fmtNaira(rel.price)}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Sticky Mobile Add-to-Bag Bar */}
      <div className="spa-sticky-cta">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">
              {isAvailable ? "In stock" : "Out of stock"}
            </span>
            <span className="text-lg font-bold tabular-nums text-[color:var(--ink)]">
              {fmtNaira(product.price * qty)}
            </span>
          </div>
          <button
            type="button"
            disabled={!isAvailable}
            onClick={handleAdd}
            className="spa-button spa-button-ink shrink-0 px-6"
          >
            {isAvailable ? (addedFeedback ? "Added!" : "Add to bag") : "Unavailable"}
          </button>
        </div>
      </div>
    </SpaPortalShell>
  );
}
