"use client";

import React, { useState } from "react";
import {
  SPA_ASSETS,
  computeOnlinePointsPreview,
  fmtNaira,
  type LoyaltyProgramPublic,
  type MembershipPlanItem,
  type PackageItem,
  type PortalData,
  type RetailProductItem,
  type StorefrontCartLine,
} from "./types";
import {
  IconBag,
  IconCrown,
  IconGift,
  IconMinus,
  IconPlus,
  IconShield,
  IconTrash,
} from "./Icons";

type ShopViewProps = {
  packages: PackageItem[];
  membershipPlans: MembershipPlanItem[];
  retailProducts: RetailProductItem[];
  cart: StorefrontCartLine[];
  onlinePaymentAvailable: boolean;
  loyaltyProgram: LoyaltyProgramPublic | null;
  portalData: PortalData | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  onCustomerNameChange: (v: string) => void;
  onCustomerPhoneChange: (v: string) => void;
  onCustomerEmailChange: (v: string) => void;
  useShopPoints: boolean;
  requestedShopPoints: string;
  onUseShopPointsChange: (v: boolean) => void;
  onRequestedShopPointsChange: (v: string) => void;
  shopPaying: boolean;
  shopError: string | null;
  onAddToCart: (line: Omit<StorefrontCartLine, "quantity">) => void;
  onDecCartLine: (type: StorefrontCartLine["type"], id: string) => void;
  onRemoveCartLine: (type: StorefrontCartLine["type"], id: string) => void;
  onCheckout: (e: React.FormEvent) => void;
};

export function ShopView({
  packages,
  membershipPlans,
  retailProducts,
  cart,
  onlinePaymentAvailable,
  loyaltyProgram,
  portalData,
  customerName,
  customerPhone,
  customerEmail,
  onCustomerNameChange,
  onCustomerPhoneChange,
  onCustomerEmailChange,
  useShopPoints,
  requestedShopPoints,
  onUseShopPointsChange,
  onRequestedShopPointsChange,
  shopPaying,
  shopError,
  onAddToCart,
  onDecCartLine,
  onRemoveCartLine,
  onCheckout,
}: ShopViewProps) {
  const [section, setSection] = useState<"ALL" | "PRODUCTS" | "PACKAGES" | "MEMBERSHIPS">("ALL");

  const activeProgram = portalData?.loyalty?.program ?? loyaltyProgram;
  const walletBalance = portalData?.authenticated ? Number(portalData.loyalty?.account?.pointsBalance ?? 0) : 0;
  const subtotal = cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
  const pointsPreview =
    useShopPoints && activeProgram?.isEnabled && subtotal > 0 && walletBalance > 0
      ? computeOnlinePointsPreview({
          billTotal: subtotal,
          pointsBalance: walletBalance,
          requestedPoints: requestedShopPoints.trim() ? Number(requestedShopPoints) : null,
          program: activeProgram,
        })
      : null;
  const netPayable = pointsPreview ? pointsPreview.remainingPayable : subtotal;

  const qtyOf = (type: StorefrontCartLine["type"], id: string) =>
    cart.find((c) => c.type === type && c.id === id)?.quantity ?? 0;

  function renderControl(type: StorefrontCartLine["type"], id: string, name: string, unitPrice: number, maxQty?: number, label = "Add to bag") {
    const qty = qtyOf(type, id);
    if (qty === 0) {
      return (
        <button
          type="button"
          onClick={() => onAddToCart({ type, id, name, unitPrice, maxQty })}
          className="spa-button spa-button-ink spa-button-sm w-full"
        >
          <IconPlus className="h-3.5 w-3.5" /> {label}
        </button>
      );
    }
    return (
      <div className="flex items-center justify-between gap-2 rounded-full border border-[color:var(--line-strong)] bg-white p-1">
        <button
          type="button"
          onClick={() => onDecCartLine(type, id)}
          aria-label={`Remove one ${name}`}
          className="spa-icon-button h-8 w-8"
        >
          <IconMinus className="h-3.5 w-3.5" />
        </button>
        <span className="text-xs font-bold tabular-nums text-[color:var(--ink)]">{qty} in bag</span>
        <button
          type="button"
          onClick={() => onAddToCart({ type, id, name, unitPrice, maxQty })}
          disabled={Boolean(maxQty && qty >= maxQty)}
          aria-label={`Add one ${name}`}
          className="spa-icon-button h-8 w-8 disabled:opacity-40"
        >
          <IconPlus className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-4">
      <section className="spa-rise relative overflow-hidden rounded-[26px] shadow-[0_22px_48px_-28px_rgba(16,32,26,0.45)]">
        <img src={SPA_ASSETS.products} alt="Spa Boutique" className="h-44 w-full object-cover sm:h-52" />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#102019]/88 via-[#102019]/42 to-[#102019]/10"
        />
        <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-7">
          <span className="spa-eyebrow text-[#e5cfa4]">The Boutique</span>
          <h1 className="spa-display mt-1 text-3xl font-semibold text-white sm:text-4xl">
            Take the ritual home
          </h1>
          <p className="mt-1 max-w-md text-xs text-white/80 sm:text-sm">
            Shop curated skincare, beauty essentials, prepaid packages and VIP memberships.
          </p>
        </div>
      </section>

      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {[
          { k: "ALL", l: "All items" },
          { k: "PRODUCTS", l: `Products (${retailProducts.length})` },
          { k: "PACKAGES", l: `Packages (${packages.length})` },
          { k: "MEMBERSHIPS", l: `Memberships (${membershipPlans.length})` },
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setSection(t.k as typeof section)}
            className={`spa-pill ${section === t.k ? "spa-pill-active" : ""}`}
          >
            {t.l}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_0.9fr] lg:items-start">
        <div className="space-y-6">
          {(section === "ALL" || section === "PRODUCTS") && retailProducts.length > 0 && (
            <section className="space-y-3">
              <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Skincare &amp; retail</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
                {retailProducts.map((r) => (
                  <div key={r.id} className="spa-surface flex flex-col overflow-hidden">
                    <div className="h-36 w-full overflow-hidden bg-[#f2ece1]">
                      <img
                        src={r.imageUrl || SPA_ASSETS.products}
                        alt={r.name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    </div>
                    <div className="flex flex-1 flex-col p-3.5">
                      {r.brand && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--champagne)]">
                          {r.brand}
                        </span>
                      )}
                      <h3 className="line-clamp-2 text-[13px] font-bold text-[color:var(--ink)]">{r.name}</h3>
                      {r.variantLabel && <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">{r.variantLabel}</p>}
                      <div className="mt-auto pt-3">
                        <div className="mb-2 text-sm font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(r.price)}</div>
                        {renderControl("RETAIL", r.id, r.name, r.price, r.availableQty, "Add")}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(section === "ALL" || section === "PACKAGES") && packages.length > 0 && (
            <section className="space-y-3">
              <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Treatment packages</h2>
              <div className="grid gap-3.5 sm:grid-cols-2">
                {packages.map((p) => (
                  <div key={p.id} className="spa-surface flex flex-col justify-between gap-3 p-5">
                    <div>
                      <span className="spa-badge spa-badge-soft">
                        <IconGift className="h-3 w-3" /> {p.totalCredits} sessions · {p.validityDays} days
                      </span>
                      <h3 className="spa-display mt-2 text-2xl font-semibold text-[color:var(--ink)]">{p.name}</h3>
                      {p.description && <p className="mt-1 text-xs leading-relaxed text-[color:var(--muted)]">{p.description}</p>}
                    </div>
                    <div className="space-y-2.5 border-t border-[color:var(--line)] pt-3">
                      <div className="text-base font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(p.price)}</div>
                      {renderControl("PACKAGE", p.id, p.name, p.price, undefined, "Add package")}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(section === "ALL" || section === "MEMBERSHIPS") && membershipPlans.length > 0 && (
            <section className="space-y-3">
              <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">VIP Memberships</h2>
              <div className="grid gap-3.5 sm:grid-cols-2">
                {membershipPlans.map((m) => (
                  <div
                    key={m.id}
                    className="spa-surface flex flex-col justify-between gap-3 bg-[linear-gradient(155deg,#ffffff_0%,#f6efe2_100%)] p-5"
                  >
                    <div>
                      <span className="spa-badge spa-badge-gold">
                        <IconCrown className="h-3 w-3" /> {m.billingCycle}
                        {m.discountPercent > 0 ? ` · ${m.discountPercent}% off` : ""}
                      </span>
                      <h3 className="spa-display mt-2 text-2xl font-semibold text-[color:var(--ink)]">{m.name}</h3>
                      <p className="mt-0.5 text-xs font-medium text-[#7c5c22]">
                        {m.includedCreditsPerCycle} included credits every cycle
                      </p>
                      {m.description && <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)]">{m.description}</p>}
                    </div>
                    <div className="space-y-2.5 border-t border-[color:var(--line)] pt-3">
                      <div className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                        {fmtNaira(m.price)}{" "}
                        <span className="text-xs font-normal text-[color:var(--muted)]">/ {m.billingCycle.toLowerCase()}</span>
                      </div>
                      {renderControl("MEMBERSHIP", m.id, m.name, m.price, undefined, "Join plan")}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Shopping Bag & Checkout */}
        <form onSubmit={onCheckout} className="spa-surface sticky top-20 space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <IconBag className="h-4.5 w-4.5 text-[color:var(--brand-text)]" />
              <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Your bag</h2>
            </div>
            <span className="spa-badge spa-badge-ink">{cart.reduce((s, c) => s + c.quantity, 0)} items</span>
          </div>

          {cart.length === 0 ? (
            <div className="spa-surface-soft p-6 text-center text-xs text-[color:var(--muted)]">
              Add products, packages, or a membership to start your order.
            </div>
          ) : (
            <div className="space-y-2.5">
              {cart.map((line) => (
                <div key={`${line.type}-${line.id}`} className="spa-surface-soft flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-[color:var(--ink)]">{line.name}</div>
                    <div className="text-[11px] text-[color:var(--muted)]">
                      {fmtNaira(line.unitPrice)} × {line.quantity}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => onDecCartLine(line.type, line.id)} className="spa-icon-button h-7 w-7">
                      <IconMinus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToCart({ type: line.type, id: line.id, name: line.name, unitPrice: line.unitPrice, maxQty: line.maxQty })}
                      className="spa-icon-button h-7 w-7"
                    >
                      <IconPlus className="h-3 w-3" />
                    </button>
                    <button type="button" onClick={() => onRemoveCartLine(line.type, line.id)} className="spa-icon-button h-7 w-7 text-[#9e352e]">
                      <IconTrash className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {cart.length > 0 && (
            <>
              {activeProgram?.isEnabled && portalData?.authenticated && walletBalance > 0 && (
                <div className="space-y-2 rounded-2xl border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] p-3.5 text-xs">
                  <label className="flex cursor-pointer items-center justify-between gap-2 font-semibold text-[#6e5220]">
                    <span>Redeem {activeProgram.programName} ({walletBalance.toLocaleString()} pts)</span>
                    <input
                      type="checkbox"
                      checked={useShopPoints}
                      onChange={(e) => onUseShopPointsChange(e.target.checked)}
                      className="h-4 w-4 accent-[color:var(--brand-deep)]"
                    />
                  </label>
                  {useShopPoints && activeProgram.allowPartialRedemption && (
                    <input
                      type="number"
                      min={0}
                      max={walletBalance}
                      value={requestedShopPoints}
                      onChange={(e) => onRequestedShopPointsChange(e.target.value)}
                      placeholder="Points to apply (blank = max)"
                      className="spa-field min-h-[38px] py-1.5 text-xs"
                    />
                  )}
                </div>
              )}

              <div className="space-y-1.5 border-t border-[color:var(--line)] pt-3 text-xs">
                <div className="flex justify-between text-[color:var(--muted)]">
                  <span>Subtotal</span>
                  <span className="font-semibold tabular-nums text-[color:var(--ink)]">{fmtNaira(subtotal)}</span>
                </div>
                {pointsPreview && pointsPreview.discountAmount > 0 && (
                  <div className="flex justify-between text-[#1a6847]">
                    <span>Loyalty discount ({pointsPreview.pointsUsed.toLocaleString()} pts)</span>
                    <span className="font-semibold tabular-nums">-{fmtNaira(pointsPreview.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 text-sm font-bold text-[color:var(--ink)]">
                  <span>Total</span>
                  <span className="tabular-nums">{fmtNaira(netPayable)}</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <input
                  required
                  value={customerName}
                  onChange={(e) => onCustomerNameChange(e.target.value)}
                  placeholder="Full name"
                  className="spa-field"
                />
                <input
                  required
                  value={customerPhone}
                  onChange={(e) => onCustomerPhoneChange(e.target.value)}
                  placeholder="Phone number"
                  className="spa-field"
                />
                <input
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => onCustomerEmailChange(e.target.value)}
                  placeholder="Email for receipt & codes"
                  className="spa-field"
                />
              </div>

              {shopError && <p className="text-xs font-medium text-[#9e352e]">{shopError}</p>}

              <button
                type="submit"
                disabled={shopPaying || (!onlinePaymentAvailable && netPayable > 0)}
                className="spa-button spa-button-ink w-full"
              >
                {shopPaying
                  ? "Processing..."
                  : netPayable === 0 && pointsPreview && pointsPreview.pointsUsed > 0
                    ? "Complete order with points"
                    : onlinePaymentAvailable
                      ? `Pay ${fmtNaira(netPayable)} online`
                      : "Online payments unavailable"}
              </button>

              <p className="flex items-start gap-1.5 text-[11px] text-[color:var(--muted)]">
                <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Secure payment powered by our verified spa gateway. Digital passes issue instantly.
              </p>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
