'use client';

import React from 'react';
import {
  Building2,
  CreditCard,
  Gift,
  Minus,
  PauseCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect, type SpaSelectOption } from '@/components/spa/admin/SpaSelect';
import { formatNaira } from '@/lib/spa/phase2-types';
import { cn } from '@/lib/utils';
import type { CartItem, PosServiceRow } from './types';

type GuestOption = {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  isVip?: boolean;
  notes?: string | null;
  _count?: { spaAppointments?: number };
  spaLoyaltyAccounts?: Array<{ pointsBalance: number }>;
};

type InHouseGuestOption = {
  reservationId: string;
  guestId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  roomId?: string | null;
  folioId?: string | null;
  roomNumber: string;
};

type UpsellSuggestion = {
  posProductId: string;
  productName: string;
  price: number | string;
  retailRow?: any;
};

export function PosCartReviewModal({
  open,
  onOpenChange,
  cart,
  services,
  therapists,
  customerName,
  customerPhone,
  guestId,
  folioId,
  roomNumber,
  selectedGuestMeta,
  guestQuery,
  onGuestQueryChange,
  guestOptions,
  onSelectGuest,
  onResetCustomer,
  onOpenWalkIn,
  hotelQuery,
  onHotelQueryChange,
  inHouseGuests,
  onSelectInHouseGuest,
  operatingMode,
  isDesktopMode,
  customerPackagesCount,
  customerMembershipsCount,
  guestLoyalty,
  loyaltyProgram,
  useLoyaltyPoints,
  onUseLoyaltyPointsChange,
  loyaltyPreview,
  recommendedNotes,
  cartUpsellSuggestions,
  onAddUpsell,
  voucherInput,
  onVoucherInputChange,
  appliedVoucher,
  onApplyVoucher,
  onClearVoucher,
  discountMode,
  onDiscountModeChange,
  discountValue,
  onDiscountValueChange,
  tipAmount,
  onTipAmountChange,
  summary,
  onUpdateQty,
  onRemoveItem,
  onAssignSpecialist,
  onUpdateServiceLine,
  onHoldCart,
  onClearCart,
  onProceedToCheckout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cart: CartItem[];
  services: PosServiceRow[];
  therapists: Array<{ id: string; displayName: string }>;
  customerName: string;
  customerPhone?: string;
  guestId: string | null;
  folioId: string | null;
  roomNumber: string;
  selectedGuestMeta: { isVip?: boolean; notes?: string | null; visits?: number } | null;
  guestQuery: string;
  onGuestQueryChange: (v: string) => void;
  guestOptions: GuestOption[];
  onSelectGuest: (g: GuestOption) => void;
  onResetCustomer: () => void;
  onOpenWalkIn: () => void;
  hotelQuery: string;
  onHotelQueryChange: (v: string) => void;
  inHouseGuests: InHouseGuestOption[];
  onSelectInHouseGuest: (g: InHouseGuestOption) => void;
  operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
  isDesktopMode: boolean;
  customerPackagesCount: number;
  customerMembershipsCount: number;
  guestLoyalty: { tierName: string; pointsBalance: number } | null;
  loyaltyProgram: { isEnabled: boolean; nairaPerPoint?: number | string | null } | null;
  useLoyaltyPoints: boolean;
  onUseLoyaltyPointsChange: (checked: boolean) => void;
  loyaltyPreview: { pointsUsed: number; discountAmount: number } | null;
  recommendedNotes: string[];
  cartUpsellSuggestions: UpsellSuggestion[];
  onAddUpsell: (up: UpsellSuggestion) => void;
  voucherInput: string;
  onVoucherInputChange: (v: string) => void;
  appliedVoucher: { code: string } | null;
  onApplyVoucher: () => void;
  onClearVoucher: () => void;
  discountMode: 'FIXED' | 'PERCENTAGE';
  onDiscountModeChange: (m: 'FIXED' | 'PERCENTAGE') => void;
  discountValue: number;
  onDiscountValueChange: (n: number) => void;
  tipAmount: number;
  onTipAmountChange: (n: number) => void;
  summary: {
    serviceSubtotal: number;
    retailSubtotal: number;
    discount: number;
    taxAmount: number;
    tipAmount: number;
    netTotal: number;
  };
  onUpdateQty: (key: string, delta: number) => void;
  onRemoveItem: (key: string) => void;
  onAssignSpecialist: (key: string, specialistId: string) => void;
  onUpdateServiceLine: (key: string, svc: PosServiceRow, patch: { variantId?: string | null; addonIds?: string[] }) => void;
  onHoldCart: () => void;
  onClearCart: () => void;
  onProceedToCheckout: () => void;
}) {
  const totalCount = cart.reduce((s, c) => s + c.quantity, 0);
  const specialistOptions: SpaSelectOption[] = [
    { value: '', label: 'Unassigned — pick specialist' },
    ...therapists.map((th) => ({ value: th.id, label: th.displayName })),
  ];

  return (
    <SpaModal
      open={open}
      onOpenChange={onOpenChange}
      eyebrow="Transaction Review"
      title={`Cart Review${totalCount > 0 ? ` (${totalCount})` : ''}`}
      subtitle="Attach a customer, assign specialists, adjust variants or discounts, then proceed to payment."
      maxWidth="max-w-3xl"
      footer={
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-xl border border-white/[0.11] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              Keep Shopping
            </button>
            {cart.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onHoldCart();
                    onOpenChange(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  Hold Bill
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearCart();
                    onOpenChange(false);
                  }}
                  className="rounded-xl px-2.5 py-2 text-xs font-medium text-rose-400 hover:bg-rose-500/10"
                >
                  Clear
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={onProceedToCheckout}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-5 py-2.5 text-xs font-bold text-[#15080d] shadow-lg shadow-black/30 transition hover:brightness-105 disabled:opacity-45 sm:w-auto sm:text-sm"
          >
            <CreditCard className="h-4 w-4" />
            Proceed to Checkout ({formatNaira(summary.netTotal)})
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Items & Customer */}
        <div className="min-w-0 space-y-4 lg:col-span-7">
          {/* Customer / Folio Card */}
          <div className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-[#0c1624] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#d894a3]/15 text-[#f0c0ca]">
                  <User className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-semibold text-white">{customerName}</span>
                    {selectedGuestMeta?.isVip && (
                      <span className="rounded bg-[#d4a853]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#f0d290]">
                        VIP
                      </span>
                    )}
                    {folioId && roomNumber && (
                      <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-bold text-indigo-200">
                        Rm {roomNumber}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10px] text-slate-400">
                    {customerPhone || (guestId ? 'Registered Spa Client' : 'Walk-in transaction')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {!isDesktopMode && (
                  <button
                    type="button"
                    onClick={onOpenWalkIn}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-[10px] font-semibold text-teal-200 hover:bg-teal-500/20"
                  >
                    <UserPlus className="h-3 w-3" /> New Client
                  </button>
                )}
                {(guestId || folioId) && (
                  <button
                    type="button"
                    onClick={onResetCustomer}
                    className="rounded-lg px-2 py-1 text-[10px] font-medium text-slate-400 hover:bg-white/[0.06] hover:text-rose-300"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                value={guestQuery}
                onChange={(e) => onGuestQueryChange(e.target.value)}
                placeholder="Search customer by name, phone, or email…"
                className="h-9 w-full rounded-xl border border-white/[0.09] bg-[#08111e] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/50"
              />
              {guestOptions.length > 0 && (
                <div className="mt-1.5 max-h-32 space-y-1 overflow-y-auto rounded-xl border border-white/[0.09] bg-[#08111e] p-1">
                  {guestOptions.map((g) => {
                    const acc = g.spaLoyaltyAccounts?.[0];
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => onSelectGuest(g)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] hover:bg-white/[0.08]"
                      >
                        <span className="truncate font-medium text-white">
                          {g.firstName} {g.lastName}
                          {g.phone ? <span className="ml-1.5 text-slate-400">{g.phone}</span> : null}
                        </span>
                        <span className="shrink-0 font-semibold text-[#e5c176]">
                          {acc ? `${acc.pointsBalance} pts` : 'Client'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedGuestMeta?.notes && (
              <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
                Note: {selectedGuestMeta.notes}
              </div>
            )}

            {customerPackagesCount + customerMembershipsCount > 0 && (
              <div className="rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-2.5 py-1.5 text-[10px] text-indigo-200">
                Prepaid entitlement available:{' '}
                <strong>{customerPackagesCount + customerMembershipsCount} credit(s)</strong> — redeem from
                Packages/Memberships before charging!
              </div>
            )}

            {guestLoyalty && loyaltyProgram?.isEnabled && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#d4a853]/30 bg-[#d4a853]/10 px-2.5 py-1.5 text-[10px]">
                <span className="inline-flex items-center gap-1 text-[#f0d290]">
                  <Gift className="h-3 w-3" /> {guestLoyalty.tierName}
                </span>
                <span className="font-bold text-[#f0d290] tabular-nums">
                  {guestLoyalty.pointsBalance.toLocaleString()} pts (
                  {formatNaira(guestLoyalty.pointsBalance * Number(loyaltyProgram.nairaPerPoint || 0))})
                </span>
              </div>
            )}

            {operatingMode === 'HOTEL_INTEGRATED' && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                <div className="flex items-center justify-between text-[10px] text-indigo-300">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Building2 className="h-3 w-3" /> Link Hotel Room Folio
                  </span>
                  {folioId && <span className="font-bold text-emerald-300">Linked: Rm {roomNumber}</span>}
                </div>
                <input
                  value={hotelQuery}
                  onChange={(e) => onHotelQueryChange(e.target.value)}
                  placeholder="Lookup checked-in guest or room #…"
                  className="h-8 w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 text-[11px] text-white placeholder:text-slate-500 outline-none focus:border-indigo-400/50"
                />
                {hotelQuery.trim().length > 0 && inHouseGuests.length > 0 && (
                  <div className="max-h-24 space-y-1 overflow-y-auto">
                    {inHouseGuests.map((g) => (
                      <button
                        key={g.reservationId}
                        type="button"
                        onClick={() => onSelectInHouseGuest(g)}
                        className="flex w-full items-center justify-between rounded-lg bg-[#08111e] px-2.5 py-1.5 text-[11px] hover:bg-white/[0.08]"
                      >
                        <span className="truncate text-white">{g.customerName}</span>
                        <span className="shrink-0 font-semibold text-indigo-300">Rm {g.roomNumber}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                Order Items ({totalCount})
              </span>
            </div>

            {cart.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0c1624]/50 py-10 text-center text-xs text-slate-500">
                Your cart is empty. Close this popup to tap treatments, salon services, or retail products.
              </div>
            ) : (
              <div className="space-y-2">
                {cart.map((item) => {
                  const svc =
                    item.kind === 'SERVICE' && item.spaServiceId
                      ? services.find((s) => s.id === item.spaServiceId)
                      : undefined;
                  const variants = svc?.variants ?? [];
                  const addons = (svc?.addonLinks ?? [])
                    .map((l) => l.addon)
                    .filter((a): a is NonNullable<typeof a> => Boolean(a));
                  const variantOptions: SpaSelectOption[] = variants.map((v) => ({
                    value: v.id,
                    label: `${v.name} (${formatNaira(Number(v.price))})`,
                  }));

                  return (
                    <div
                      key={item.key}
                      className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider',
                                item.kind === 'RETAIL'
                                  ? 'bg-indigo-500/15 text-indigo-300'
                                  : 'bg-teal-500/15 text-teal-300',
                              )}
                            >
                              {item.kind}
                            </span>
                            <span className="break-words font-semibold text-white">{item.name}</span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                            <span>{formatNaira(item.unitPrice)} each</span>
                            <span className="text-slate-600">·</span>
                            <span className="font-semibold text-[#e5c176] tabular-nums">
                              {formatNaira(item.quantity * item.unitPrice)}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.key, -1)}
                            aria-label={`Decrease quantity for ${item.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#08111e] text-slate-300 hover:bg-white/[0.08]"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-6 text-center text-xs font-bold text-white tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.key, 1)}
                            aria-label={`Increase quantity for ${item.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#08111e] text-slate-300 hover:bg-white/[0.08]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.key)}
                            aria-label={`Remove ${item.name}`}
                            className="ml-1 flex h-7 w-7 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {item.kind === 'SERVICE' && therapists.length > 0 && (
                        <div className="flex items-center gap-2">
                          <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#d894a3]" />
                          <div className="min-w-0 flex-1">
                            <SpaSelect
                              size="sm"
                              value={item.specialistId || ''}
                              onValueChange={(val) => onAssignSpecialist(item.key, val)}
                              options={specialistOptions}
                              placeholder="Assign therapist / stylist / barber…"
                              aria-label={`Specialist for ${item.name}`}
                            />
                          </div>
                        </div>
                      )}

                      {svc && variants.length > 0 && (
                        <SpaSelect
                          size="sm"
                          value={item.variantId ?? ''}
                          onValueChange={(val) => onUpdateServiceLine(item.key, svc, { variantId: val || null })}
                          options={variantOptions}
                          searchable={false}
                          placeholder="Choose option…"
                          aria-label={`Variant for ${item.name}`}
                        />
                      )}

                      {svc && addons.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {addons.map((ad) => {
                            const checked = (item.addonIds ?? []).includes(ad.id);
                            return (
                              <label
                                key={ad.id}
                                className={cn(
                                  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-medium transition',
                                  checked
                                    ? 'border-[#d894a3]/50 bg-[#d894a3]/15 text-[#f0c0ca]'
                                    : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  className="h-3 w-3 accent-[#d894a3]"
                                  onChange={(e) => {
                                    const cur = item.addonIds ?? [];
                                    onUpdateServiceLine(item.key, svc, {
                                      addonIds: e.target.checked
                                        ? [...cur, ad.id]
                                        : cur.filter((id) => id !== ad.id),
                                    });
                                  }}
                                />
                                {ad.name} (+{formatNaira(Number(ad.price))})
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Upsells, Discounts & Totals */}
        <div className="min-w-0 space-y-3.5 lg:col-span-5">
          {(recommendedNotes.length > 0 || cartUpsellSuggestions.length > 0) && (
            <div className="space-y-2 rounded-2xl border border-teal-500/25 bg-teal-500/[0.07] p-3.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-semibold text-teal-200">
                <Sparkles className="h-3.5 w-3.5" /> Recommended Add-Ons
              </div>
              {recommendedNotes.map((n, i) => (
                <div key={i} className="text-teal-200/80">
                  • {n}
                </div>
              ))}
              {cartUpsellSuggestions.slice(0, 2).map((up) => (
                <div
                  key={up.posProductId}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#08111e] px-2.5 py-2"
                >
                  <span className="truncate text-white">{up.productName}</span>
                  <button
                    type="button"
                    onClick={() => onAddUpsell(up)}
                    className="shrink-0 rounded-lg bg-teal-500 px-2.5 py-1 text-[10px] font-bold text-slate-950 hover:bg-teal-400"
                  >
                    + {formatNaira(up.price)}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Adjustments */}
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0c1624] p-3.5 text-xs">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Promo, Discount &amp; Tip
            </span>

            <div className="flex items-center gap-1.5">
              <input
                value={voucherInput}
                onChange={(e) => onVoucherInputChange(e.target.value.toUpperCase())}
                placeholder="Promo code…"
                disabled={Boolean(appliedVoucher)}
                className="h-9 min-w-0 flex-1 rounded-xl border border-white/[0.09] bg-[#08111e] px-2.5 font-mono text-[11px] uppercase text-white placeholder:text-slate-500 outline-none focus:border-[#d4a853]/50 disabled:opacity-60"
              />
              {appliedVoucher ? (
                <button
                  type="button"
                  onClick={onClearVoucher}
                  className="h-9 shrink-0 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 text-[11px] font-semibold text-rose-300"
                >
                  Clear
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onApplyVoucher}
                  className="h-9 shrink-0 rounded-xl border border-[#d4a853]/40 bg-[#d4a853]/15 px-3 text-[11px] font-semibold text-[#f0d290] hover:bg-[#d4a853]/25"
                >
                  Apply
                </button>
              )}
            </div>

            <div className={cn('grid gap-2.5', isDesktopMode ? 'grid-cols-1' : 'grid-cols-2')}>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Discount</span>
                  <div className="flex overflow-hidden rounded-md border border-white/[0.1]">
                    <button
                      type="button"
                      disabled={Boolean(appliedVoucher)}
                      onClick={() => onDiscountModeChange('FIXED')}
                      className={cn(
                        'px-2 py-0.5 text-[10px] font-bold',
                        discountMode === 'FIXED' ? 'bg-[#d894a3] text-[#15080d]' : 'text-slate-400',
                      )}
                    >
                      ₦
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(appliedVoucher)}
                      onClick={() => onDiscountModeChange('PERCENTAGE')}
                      className={cn(
                        'px-2 py-0.5 text-[10px] font-bold',
                        discountMode === 'PERCENTAGE' ? 'bg-[#d894a3] text-[#15080d]' : 'text-slate-400',
                      )}
                    >
                      %
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={discountMode === 'PERCENTAGE' ? 100 : undefined}
                  value={discountValue}
                  disabled={Boolean(appliedVoucher)}
                  onChange={(e) => onDiscountValueChange(Math.max(0, Number(e.target.value)))}
                  className="h-9 w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-2.5 text-right text-white tabular-nums outline-none focus:border-[#d894a3]/50 disabled:opacity-60"
                />
              </div>

              {!isDesktopMode && (
                <div className="space-y-1.5">
                  <span className="block pt-0.5 text-[10px] text-slate-400">Specialist Tip (₦)</span>
                  <input
                    type="number"
                    min={0}
                    value={tipAmount}
                    onChange={(e) => onTipAmountChange(Math.max(0, Number(e.target.value)))}
                    className="h-9 w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-2.5 text-right text-emerald-300 tabular-nums outline-none focus:border-emerald-400/50"
                  />
                  <div className="flex flex-wrap gap-1">
                    {([0, 5, 10, 15] as const).map((pct) => {
                      const base = summary.serviceSubtotal + summary.retailSubtotal;
                      const val = pct === 0 ? 0 : Math.round((base * pct) / 100);
                      const active = Math.abs(tipAmount - val) < 1;
                      return (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => onTipAmountChange(val)}
                          className={cn(
                            'rounded-md border px-2 py-0.5 text-[10px] font-semibold transition',
                            active
                              ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                              : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white',
                          )}
                        >
                          {pct === 0 ? 'None' : `${pct}%`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {loyaltyProgram?.isEnabled && guestLoyalty && guestLoyalty.pointsBalance > 0 && cart.length > 0 && (
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#d4a853]/25 bg-[#d4a853]/[0.06] px-3 py-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-[#f0d290]">
                  <input
                    type="checkbox"
                    checked={useLoyaltyPoints}
                    onChange={(e) => onUseLoyaltyPointsChange(e.target.checked)}
                    className="accent-[#d4a853]"
                  />
                  Redeem Loyalty Points
                </span>
                {loyaltyPreview && loyaltyPreview.pointsUsed > 0 && (
                  <span className="font-bold text-emerald-300 tabular-nums">
                    -{formatNaira(loyaltyPreview.discountAmount)}
                  </span>
                )}
              </label>
            )}
          </div>

          {/* Bill Summary */}
          <div className="space-y-2 rounded-2xl border border-white/[0.08] bg-[#0c1624] p-4 text-xs">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Bill Summary
            </span>
            <div className="flex justify-between text-slate-400">
              <span>Services</span>
              <span className="tabular-nums">{formatNaira(summary.serviceSubtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Products</span>
              <span className="tabular-nums">{formatNaira(summary.retailSubtotal)}</span>
            </div>
            {summary.discount > 0 && (
              <div className="flex justify-between text-amber-300">
                <span>Discount</span>
                <span className="tabular-nums">-{formatNaira(summary.discount)}</span>
              </div>
            )}
            {summary.taxAmount > 0 && (
              <div className="flex justify-between text-slate-400">
                <span>Taxes</span>
                <span className="tabular-nums">{formatNaira(summary.taxAmount)}</span>
              </div>
            )}
            {summary.tipAmount > 0 && (
              <div className="flex justify-between text-emerald-300">
                <span>Tip</span>
                <span className="tabular-nums">+{formatNaira(summary.tipAmount)}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-white/[0.1] pt-2.5 text-base font-bold text-white">
              <span>Total Payable</span>
              <span className="text-[#e5c176] tabular-nums">{formatNaira(summary.netTotal)}</span>
            </div>
          </div>
        </div>
      </div>
    </SpaModal>
  );
}
