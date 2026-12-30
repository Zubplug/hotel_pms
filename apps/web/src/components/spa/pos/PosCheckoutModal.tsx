'use client';

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  Gift,
  Landmark,
  Plus,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { formatNaira } from '@/lib/spa/phase2-types';
import type { CartItem, SplitPaymentLeg } from './types';

const METHOD_META: Array<{
  key: SplitPaymentLeg['method'];
  label: string;
  icon: React.FC<{ className?: string }>;
  hotelOnly?: boolean;
}> = [
  { key: 'CASH', label: 'Cash', icon: Banknote },
  { key: 'POS', label: 'POS / Card', icon: CreditCard },
  { key: 'BANK_TRANSFER', label: 'Bank Transfer', icon: Landmark },
  { key: 'MOBILE_PAYMENT', label: 'Online / Mobile', icon: Smartphone },
  { key: 'ROOM_CHARGE', label: 'Room Folio', icon: Building2, hotelOnly: true },
];

export function PosCheckoutModal({
  open,
  title = 'Complete Spa Checkout',
  customerName,
  customerPhone,
  roomNumber,
  folioId,
  operatingMode,
  cart,
  summary,
  loyaltyPointsUsed = 0,
  loyaltyDiscount = 0,
  voucherCode,
  appliedGiftCard = null,
  onApplyGiftCard,
  onRemoveGiftCard,
  payments,
  onPaymentsChange,
  allowPartial,
  onAllowPartialChange,
  orderNotes,
  onOrderNotesChange,
  submitting,
  onClose,
  onConfirm,
  isDesktopMode = false,
}: {
  open: boolean;
  title?: string;
  customerName: string;
  customerPhone?: string;
  roomNumber?: string;
  folioId?: string | null;
  operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
  cart: CartItem[];
  summary: {
    subtotal: number;
    serviceSubtotal: number;
    retailSubtotal: number;
    taxAmount: number;
    serviceCharge: number;
    discount: number;
    tipAmount: number;
    netTotal: number;
  };
  loyaltyPointsUsed?: number;
  loyaltyDiscount?: number;
  voucherCode?: string | null;
  appliedGiftCard?: { code: string; appliedAmount: number; remainingBalance: number; currency?: string } | null;
  onApplyGiftCard?: (code: string) => Promise<void> | void;
  onRemoveGiftCard?: () => void;
  payments: SplitPaymentLeg[];
  onPaymentsChange: (next: SplitPaymentLeg[]) => void;
  allowPartial: boolean;
  onAllowPartialChange: (v: boolean) => void;
  orderNotes: string;
  onOrderNotesChange: (v: string) => void;
  submitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
  isDesktopMode?: boolean;
}) {
  const [giftCardInput, setGiftCardInput] = React.useState('');
  const [checkingGiftCard, setCheckingGiftCard] = React.useState(false);

  const paidTotal = useMemo(
    () => Math.round(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0) * 100) / 100,
    [payments],
  );
  const giftCardDiscount = appliedGiftCard ? Number(appliedGiftCard.appliedAmount || 0) : 0;
  const effectiveDue = Math.round(Math.max(0, summary.netTotal - giftCardDiscount) * 100) / 100;
  const balanceDue = Math.round(Math.max(0, effectiveDue - paidTotal) * 100) / 100;
  const overpaid = Math.round(Math.max(0, paidTotal - effectiveDue) * 100) / 100;

  if (!open) return null;

  const isZeroDue = effectiveDue <= 0;
  const missingFolioForRoomCharge =
    payments.some((p) => p.method === 'ROOM_CHARGE') && (!folioId || operatingMode !== 'HOTEL_INTEGRATED');
  const canConfirm =
    !submitting &&
    !missingFolioForRoomCharge &&
    overpaid <= 0.5 &&
    (isZeroDue || allowPartial || Math.abs(balanceDue) <= 0.5);

  const availableMethods = METHOD_META.filter((m) => !m.hotelOnly || operatingMode === 'HOTEL_INTEGRATED');

  const applyQuickSingleTender = (method: SplitPaymentLeg['method']) => {
    onPaymentsChange([{ method, amount: effectiveDue, reference: null }]);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2.5 backdrop-blur-sm sm:p-5">
      <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b1523] shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#08101c] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#d4a853]">
              LodgeCore Spa · Settlement
            </p>
            <h2 className="mt-0.5 truncate text-base font-bold text-white sm:text-lg">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-xl border border-white/10 p-2 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto overflow-x-hidden lg:grid-cols-12">
          {/* Left: Order Review */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#08101c]/50 p-5 space-y-4">
            <div className="rounded-2xl border border-white/[0.07] bg-[#0c1726] p-3.5 text-xs">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Customer</div>
              <div className="mt-0.5 text-sm font-bold text-white">{customerName || 'Walk-In Guest'}</div>
              <div className="mt-0.5 flex flex-wrap gap-2 text-slate-400">
                {customerPhone && <span>{customerPhone}</span>}
                {roomNumber && folioId && (
                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                    Hotel Rm {roomNumber}
                  </span>
                )}
              </div>
            </div>

            {cart.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Items ({cart.reduce((s, c) => s + c.quantity, 0)})
                </div>
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {cart.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0c1726] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">
                          {item.quantity}× {item.name}
                        </div>
                        {item.specialistName && (
                          <div className="text-[10px] text-teal-300">Specialist: {item.specialistName}</div>
                        )}
                      </div>
                      <span className="shrink-0 font-semibold text-slate-200">
                        {formatNaira(item.quantity * item.unitPrice)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5 rounded-2xl border border-white/[0.07] bg-[#0c1726] p-4 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal</span>
                <span>{formatNaira(summary.subtotal)}</span>
              </div>
              {summary.serviceCharge > 0 && (
                <div className="flex justify-between text-slate-400">
                  <span>Service Charge</span>
                  <span>{formatNaira(summary.serviceCharge)}</span>
                </div>
              )}
              {summary.taxAmount > 0 && (
                <div className="flex justify-between text-slate-400">
                  <span>Taxes (incl./computed)</span>
                  <span>{formatNaira(summary.taxAmount)}</span>
                </div>
              )}
              {summary.discount > 0 && (
                <div className="flex justify-between text-amber-300">
                  <span>
                    Discount{voucherCode ? ` (${voucherCode})` : ''}
                    {loyaltyPointsUsed > 0 ? ` + ${loyaltyPointsUsed.toLocaleString()} pts` : ''}
                  </span>
                  <span>-{formatNaira(summary.discount)}</span>
                </div>
              )}
              {loyaltyDiscount > 0 && loyaltyPointsUsed > 0 && (
                <div className="flex justify-between text-[11px] text-amber-200/80">
                  <span>Loyalty share</span>
                  <span>-{formatNaira(loyaltyDiscount)}</span>
                </div>
              )}
              {summary.tipAmount > 0 && (
                <div className="flex justify-between text-emerald-300">
                  <span>Specialist Tip</span>
                  <span>+{formatNaira(summary.tipAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-white/10 pt-2.5 text-lg font-bold text-white">
                <span>Total Due</span>
                <span className="text-[#e5c176]">{formatNaira(summary.netTotal)}</span>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Transaction / Receipt Note</label>
              <input
                value={orderNotes}
                onChange={(e) => onOrderNotesChange(e.target.value)}
                placeholder="Optional note for receipt or audit trail…"
                className="w-full rounded-xl border border-white/10 bg-[#0c1726] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
              />
            </div>
          </div>

          {/* Right: Tender Builder */}
          <div className="lg:col-span-7 p-5 space-y-4">
            {onApplyGiftCard && (
              <div className="rounded-2xl border border-[#d4a853]/30 bg-[#d4a853]/[0.06] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#f0d290]">
                    <Gift className="h-3.5 w-3.5" />
                    Redeem E-Gift Card
                  </span>
                  {appliedGiftCard && onRemoveGiftCard && (
                    <button
                      type="button"
                      onClick={onRemoveGiftCard}
                      className="text-[11px] font-semibold text-rose-300 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>

                {appliedGiftCard ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-emerald-200">{appliedGiftCard.code}</span>
                      <span className="ml-2 text-emerald-100/80">
                        Remaining after sale: {formatNaira(Math.max(0, appliedGiftCard.remainingBalance - appliedGiftCard.appliedAmount))}
                      </span>
                    </div>
                    <strong className="shrink-0 font-bold text-emerald-300 tabular-nums">
                      -{formatNaira(appliedGiftCard.appliedAmount)}
                    </strong>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const clean = giftCardInput.trim().toUpperCase();
                      if (!clean) return;
                      setCheckingGiftCard(true);
                      try {
                        await onApplyGiftCard(clean);
                        setGiftCardInput('');
                      } finally {
                        setCheckingGiftCard(false);
                      }
                    }}
                    className="flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      value={giftCardInput}
                      onChange={(e) => setGiftCardInput(e.target.value.toUpperCase())}
                      placeholder="GIFT-XXXXXX-XXXX"
                      className="h-10 flex-1 rounded-xl border border-white/10 bg-[#07101c] px-3 font-mono text-xs uppercase text-white placeholder:text-slate-500 focus:border-[#d4a853]/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={checkingGiftCard || !giftCardInput.trim()}
                      className="h-10 shrink-0 rounded-xl bg-[#d4a853] px-4 text-xs font-bold text-slate-950 transition hover:bg-[#e5c176] disabled:opacity-45"
                    >
                      {checkingGiftCard ? 'Checking…' : 'Apply Card'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {isZeroDue ? (
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-5 text-center space-y-1">
                <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-300" />
                <div className="text-sm font-bold text-emerald-200">
                  {appliedGiftCard ? 'Fully Covered by E-Gift Card' : 'Fully Covered by Discounts / Loyalty Points'}
                </div>
                <p className="text-xs text-emerald-200/80">No additional cash or card tender required.</p>
              </div>
            ) : (
              <>
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Quick Full Payment
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {availableMethods.map((m) => {
                      const Icon = m.icon;
                      const isOnlySelected = payments.length === 1 && payments[0].method === m.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => applyQuickSingleTender(m.key)}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                            isOnlySelected
                              ? 'border-teal-400 bg-teal-500/20 text-teal-100'
                              : 'border-white/10 bg-[#0c1726] text-slate-300 hover:border-teal-400/40 hover:text-white'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Quick Split-Tender Presets */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="mr-1 font-semibold uppercase tracking-wider text-slate-500">Quick Split:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const half = Math.floor(summary.netTotal / 2);
                      onPaymentsChange([
                        { method: 'CASH', amount: half, reference: null },
                        { method: 'BANK_TRANSFER', amount: Math.round((summary.netTotal - half) * 100) / 100, reference: null },
                      ]);
                    }}
                    className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1 font-semibold text-slate-200 transition hover:border-teal-400/40 hover:text-teal-200"
                  >
                    50/50 Cash + Transfer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const half = Math.floor(summary.netTotal / 2);
                      onPaymentsChange([
                        { method: 'CASH', amount: half, reference: null },
                        { method: 'POS', amount: Math.round((summary.netTotal - half) * 100) / 100, reference: null },
                      ]);
                    }}
                    className="rounded-lg border border-white/10 bg-[#0c1726] px-2.5 py-1 font-semibold text-slate-200 transition hover:border-teal-400/40 hover:text-teal-200"
                  >
                    50/50 Cash + Card
                  </button>
                  {balanceDue > 0.5 && (
                    <button
                      type="button"
                      onClick={() =>
                        onPaymentsChange([
                          ...payments,
                          { method: 'CASH', amount: balanceDue, reference: null },
                        ])
                      }
                      className="rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
                    >
                      Exact Balance ({formatNaira(balanceDue)})
                    </button>
                  )}
                </div>

                {/* Split Payment Legs */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Split Payment Allocation
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onPaymentsChange([
                          ...payments,
                          { method: 'POS', amount: Math.max(0, balanceDue), reference: null },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
                    >
                      <Plus className="h-3 w-3" /> Add Tender Leg
                    </button>
                  </div>

                  {payments.map((leg, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded-xl border border-white/[0.08] bg-[#0c1726] p-2.5 sm:grid-cols-[165px_1fr_1fr_auto]"
                    >
                      <SpaSelect
                        size="sm"
                        value={leg.method}
                        onValueChange={(val) =>
                          onPaymentsChange(
                            payments.map((row, i) =>
                              i === idx ? { ...row, method: val as SplitPaymentLeg['method'] } : row,
                            ),
                          )
                        }
                        options={availableMethods.map((m) => ({
                          value: m.key,
                          label: m.label,
                          icon: m.icon,
                        }))}
                        searchable={false}
                        aria-label={`Payment method for leg ${idx + 1}`}
                      />

                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={leg.amount}
                        onChange={(e) =>
                          onPaymentsChange(
                            payments.map((row, i) =>
                              i === idx ? { ...row, amount: Number(e.target.value) } : row,
                            ),
                          )
                        }
                        placeholder="Amount"
                        className="rounded-lg border border-white/10 bg-[#060d17] px-3 py-2 text-right text-xs font-bold text-white"
                      />

                      <input
                        type="text"
                        value={leg.reference || ''}
                        onChange={(e) =>
                          onPaymentsChange(
                            payments.map((row, i) =>
                              i === idx ? { ...row, reference: e.target.value || null } : row,
                            ),
                          )
                        }
                        placeholder="Ref / Auth code (opt)"
                        className="rounded-lg border border-white/10 bg-[#060d17] px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500"
                      />

                      {payments.length > 0 && (allowPartial || payments.length > 1) && (
                        <button
                          type="button"
                          onClick={() => onPaymentsChange(payments.filter((_, i) => i !== idx))}
                          className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-rose-300 hover:bg-rose-500/20"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Partial / Unpaid Option (Online/server mode only to keep offline desktop strict) */}
                {!isDesktopMode && (
                  <label className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowPartial}
                      onChange={(e) => onAllowPartialChange(e.target.checked)}
                      className="mt-0.5 accent-amber-400"
                    />
                    <div>
                      <div className="font-semibold text-amber-200">Allow Partial Payment / Leave Balance Due</div>
                      <div className="text-[11px] text-amber-200/70">
                        Order stays <strong>UNPAID / PARTIALLY_PAID</strong> until the remaining balance is collected and verified. Retail stock is deducted upon full settlement.
                      </div>
                    </div>
                  </label>
                )}

                {/* Balance Summary Strip */}
                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/[0.08] bg-[#060d17] p-4">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Allocated Paid</div>
                    <div className="mt-0.5 text-lg font-bold text-emerald-300">{formatNaira(paidTotal)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">
                      {overpaid > 0.5 ? 'Overpayment' : 'Outstanding Balance'}
                    </div>
                    <div
                      className={`mt-0.5 text-lg font-bold ${
                        overpaid > 0.5
                          ? 'text-rose-400'
                          : balanceDue > 0.5
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {overpaid > 0.5 ? `+${formatNaira(overpaid)}` : formatNaira(balanceDue)}
                    </div>
                  </div>
                </div>

                {missingFolioForRoomCharge && (
                  <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Link a checked-in hotel guest with an open room folio before using Room Folio charge.
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#08101c] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 px-5 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5"
          >
            Back to Cart
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={onConfirm}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-500 px-6 py-2.5 text-sm font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-45 transition"
          >
            <Wallet className="h-4 w-4" />
            {submitting
              ? 'Recording Payment…'
              : allowPartial && balanceDue > 0.5
                ? `Save ${paidTotal > 0 ? 'Partial' : 'Unpaid'} Order (${formatNaira(balanceDue)} due)`
                : `Confirm & Issue Receipt (${formatNaira(summary.netTotal)})`}
          </button>
        </div>
      </div>
    </div>
  );
}
