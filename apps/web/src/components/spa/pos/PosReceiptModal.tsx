'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, Check, Copy, Download, Printer, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import { HardwareBridge, toReceiptPrintData } from '@/lib/desktop/HardwareBridge';
import { loadTerminalHardwareConfig } from '@/lib/spa/terminal-hardware';
import { formatNaira } from '@/lib/spa/phase2-types';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { resolveSpaWorkspaceAccess } from '@/lib/spa/workspace-access';
import type { PosPropertyInfo, ReceiptLoyaltyInfo, RecentOrderRow } from './types';

function computeRebookSuggestion(order: RecentOrderRow): { label: string; targetDate: string } | null {
  if (String(order.status || '').toUpperCase() === 'VOIDED') return null;
  const text = (order.items ?? []).map((i) => i.productName || '').join(' ').toLowerCase();
  if (!text) return null;
  let weeks = 0;
  let reason = '';
  if (/lash|brow|nail|manicure|pedicure|gel|acrylic/.test(text)) {
    weeks = 2;
    reason = 'Maintenance refill recommended';
  } else if (/barber|haircut|beard|fade|trim|groom/.test(text)) {
    weeks = 2;
    reason = 'Fresh cut upkeep';
  } else if (/facial|peel|glow|skin|hydra|micro/.test(text)) {
    weeks = 4;
    reason = 'Ideal skin renewal cycle';
  } else if (/hair|braid|color|tint|style|keratin/.test(text)) {
    weeks = 4;
    reason = 'Recommended hair treatment cycle';
  } else if (/massage|stone|scrub|wrap|aroma|therapy|spa/.test(text)) {
    weeks = 3;
    reason = 'Best wellness rhythm';
  }
  if (!weeks) return null;
  const target = new Date(Date.now() + weeks * 7 * 24 * 60 * 60 * 1000);
  return {
    label: `${reason} (+${weeks} weeks)`,
    targetDate: target.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
  };
}

export function PosReceiptModal({
  order,
  property,
  locationName,
  loyalty,
  isDesktopMode = false,
  onClose,
}: {
  order: RecentOrderRow | null;
  property: PosPropertyInfo | null;
  locationName?: string | null;
  loyalty?: ReceiptLoyaltyInfo;
  isDesktopMode?: boolean;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const { data: session } = useLodgeCoreSession();
  const access = resolveSpaWorkspaceAccess(session?.user as any);

  if (!order) return null;

  const effectivePropertyName = property?.name || locationName || 'LodgeCore Spa & Wellness';
  const effectiveOutletName = locationName || effectivePropertyName;
  const brandName = property?.name ? `${property.name}` : effectivePropertyName;
  const streetLine = [property?.address, property?.city].filter(Boolean).join(', ');
  const contactDetails = [
    property?.phone ? `Tel: ${property.phone}` : null,
    property?.email || null,
  ]
    .filter(Boolean)
    .join(' | ');
  const contactLine = [streetLine, contactDetails].filter(Boolean).join('\n');
  const cashierName =
    (order.serverStaff
      ? `${order.serverStaff.firstName} ${order.serverStaff.lastName}`.trim()
      : '') ||
    (session?.user?.name ? String(session.user.name).trim() : '') ||
    'Spa Cashier';
  const total = Number(order.total || 0);
  const subtotal = Number(order.subtotal ?? total);
  const discount = Number(order.discount ?? 0);
  const taxAmount = Number(order.taxAmount ?? 0);
  const serviceCharge = Number(order.serviceCharge ?? 0);
  const orderPaid = String(order.paymentStatus || '').toUpperCase() === 'PAID';
  const confirmedPayments = (order.payments ?? []).filter((p) => {
    const st = String(p.status || '').toUpperCase();
    return st === 'CONFIRMED' || st === 'PAID' || (!st && orderPaid);
  });
  const paidAmount =
    confirmedPayments.length > 0
      ? confirmedPayments.reduce((s, p) => s + Number(p.amount || 0), 0)
      : orderPaid
        ? total
        : 0;
  const balanceDue = Math.max(0, total - paidAmount);
  const tipMatch = order.notes?.match(/Tip:\s*₦?([0-9,.]+)/i);
  const tipAmount = tipMatch ? Number(tipMatch[1].replace(/,/g, '')) : 0;

  const buildTextReceipt = () => {
    const lines = [
      brandName,
      locationName ? `Branch: ${locationName}` : '',
      `Receipt #: ${order.orderNumber}`,
      `Date: ${new Date(order.createdAt).toLocaleString()}`,
      `Cashier: ${cashierName}`,
      `Customer: ${order.displayName || 'Walk-In Guest'}`,
      '--------------------------------',
      ...(order.items ?? []).map(
        (it) =>
          `${Number(it.quantity)}x ${it.productName} - ${formatNaira(it.total)}${
            it.notes ? ` (${it.notes})` : ''
          }`,
      ),
      '--------------------------------',
      `Subtotal: ${formatNaira(subtotal)}`,
      discount > 0 ? `Discount: -${formatNaira(discount)}` : '',
      serviceCharge > 0 ? `Service Charge: ${formatNaira(serviceCharge)}` : '',
      taxAmount > 0 ? `Tax: ${formatNaira(taxAmount)}` : '',
      tipAmount > 0 ? `Tip: ${formatNaira(tipAmount)}` : '',
      `TOTAL: ${formatNaira(total)}`,
      `Paid: ${formatNaira(paidAmount)}`,
      balanceDue > 0.5 ? `Balance Due: ${formatNaira(balanceDue)}` : '',
      `Status: ${order.paymentStatus || order.status}`,
      'Thank you for visiting us!',
    ];
    return lines.filter(Boolean).join('\n');
  };

  const handlePrint = async () => {
    const hw = loadTerminalHardwareConfig().printer;
    if (isDesktopMode) {
      if (!HardwareBridge.isAvailable()) {
        toast.error('Terminal thermal printer bridge is unavailable. Check Hardware Settings.');
        return;
      }
      try {
        const payload = toReceiptPrintData({
          ...order,
          outletName: effectiveOutletName,
          propertyName: effectivePropertyName,
          propertyAddress: contactLine || undefined,
          serverName: cashierName,
          tipAmount,
        });
        for (let i = 0; i < hw.copies; i += 1) {
          await HardwareBridge.printReceipt({
            ...payload,
            isStaffCopy: i > 0 ? true : payload.isStaffCopy,
          });
        }
        if (hw.autoOpenDrawer && (order.payments ?? []).some((p) => p.method === 'CASH')) {
          await HardwareBridge.openCashDrawer().catch(() => {});
        }
        toast.success(
          hw.copies > 1
            ? `Sent ${hw.copies} copies to thermal printer (${hw.paperWidth})`
            : `Sent receipt to thermal printer (${hw.paperWidth})`,
        );
      } catch (err: any) {
        toast.error(err?.message || 'Failed to print receipt on terminal thermal printer');
      }
      return;
    }
    window.print();
  };

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(buildTextReceipt());
      setCopied(true);
      toast.success('Digital receipt copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy receipt');
    }
  };

  const handleWhatsApp = () => {
    const encoded = encodeURIComponent(buildTextReceipt());
    window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer');
  };

  const paperWidthMm = loadTerminalHardwareConfig().printer.paperWidth;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #spa-pos-printable-receipt, #spa-pos-printable-receipt * { visibility: visible !important; }
          #spa-pos-printable-receipt {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: ${paperWidthMm} !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
            border: none !important;
            padding: 4mm !important;
          }
        }
      `}</style>

      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-white/10 bg-[#0b1523] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 print:hidden">
          <span className="text-sm font-bold text-white">Spa Receipt Preview</span>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Printable Thermal Receipt Card */}
        <div className="max-h-[65vh] overflow-y-auto p-5 bg-[#060d17]">
          <div
            id="spa-pos-printable-receipt"
            className="mx-auto w-full max-w-[340px] rounded-2xl bg-[#fffdf8] p-5 text-[#141414] shadow-xl font-sans"
          >
            <div className="text-center border-b border-dashed border-stone-300 pb-3">
              <div className="text-[10px] uppercase tracking-[0.22em] text-amber-700 font-semibold">
                Official Receipt
              </div>
              <h2 className="mt-0.5 text-lg font-bold tracking-tight">{brandName}</h2>
              {locationName && <div className="text-[11px] text-stone-600">{locationName}</div>}
              {contactLine && <div className="mt-0.5 whitespace-pre-line text-[10px] text-stone-500">{contactLine}</div>}
              {property?.email && <div className="text-[10px] text-stone-500">{property.email}</div>}
            </div>

            <div className="mt-3 space-y-1 text-[11px] border-b border-dashed border-stone-300 pb-3">
              <div className="flex justify-between">
                <span className="text-stone-500">Receipt / Ref #</span>
                <span className="font-mono font-semibold">{order.orderNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Date &amp; Time</span>
                <span>{new Date(order.createdAt).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Cashier</span>
                <span>{cashierName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Customer</span>
                <span className="font-semibold">{order.displayName || 'Walk-In Guest'}</span>
              </div>
              {order.tableNumber && (
                <div className="flex justify-between">
                  <span className="text-stone-500">Room / Ref</span>
                  <span>{order.tableNumber}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-stone-500">Status</span>
                <span className="font-bold uppercase">
                  {order.status === 'VOIDED' ? 'VOIDED / REFUNDED' : order.paymentStatus || order.status}
                </span>
              </div>
            </div>

            <div className="mt-3 space-y-2 border-b border-dashed border-stone-300 pb-3 text-[11px]">
              {(order.items ?? []).map((it, idx) => (
                <div key={it.id || idx} className="space-y-0.5">
                  <div className="flex justify-between gap-2 font-medium">
                    <span>
                      {Number(it.quantity)}× {it.productName}
                    </span>
                    <span className="shrink-0">{formatNaira(it.total)}</span>
                  </div>
                  {it.notes && <div className="text-[10px] text-stone-500 pl-3">{it.notes}</div>}
                </div>
              ))}
            </div>

            <div className="mt-3 space-y-1 text-[11px] border-b border-dashed border-stone-300 pb-3">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span>{formatNaira(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-stone-600">
                  <span>Discount</span>
                  <span>-{formatNaira(discount)}</span>
                </div>
              )}
              {serviceCharge > 0 && (
                <div className="flex justify-between text-stone-600">
                  <span>Service Charge</span>
                  <span>{formatNaira(serviceCharge)}</span>
                </div>
              )}
              {taxAmount > 0 && (
                <div className="flex justify-between text-stone-600">
                  <span>Taxes</span>
                  <span>{formatNaira(taxAmount)}</span>
                </div>
              )}
              {tipAmount > 0 && (
                <div className="flex justify-between text-stone-600">
                  <span>Tip</span>
                  <span>{formatNaira(tipAmount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-sm font-bold border-t border-stone-300">
                <span>TOTAL</span>
                <span>{formatNaira(total)}</span>
              </div>
            </div>

            <div className="mt-3 space-y-1 text-[11px]">
              {(order.payments ?? []).map((p, idx) => (
                <div key={p.id || idx} className="flex justify-between text-stone-600">
                  <span>
                    {p.method}
                    {p.status === 'REFUNDED' ? ' (REFUNDED)' : ''}
                  </span>
                  <span>{formatNaira(p.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between font-semibold pt-1">
                <span>Amount Paid</span>
                <span>{formatNaira(paidAmount)}</span>
              </div>
              {balanceDue > 0.5 && order.status !== 'VOIDED' && (
                <div className="flex justify-between font-bold text-amber-700">
                  <span>Balance Due</span>
                  <span>{formatNaira(balanceDue)}</span>
                </div>
              )}
            </div>

            {loyalty && (loyalty.redeemedPoints > 0 || loyalty.pointsEarned > 0) && (
              <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 p-2 text-[10px] space-y-0.5 text-amber-900">
                {loyalty.redeemedPoints > 0 && (
                  <div className="flex justify-between">
                    <span>Points Redeemed</span>
                    <span>-{loyalty.redeemedPoints.toLocaleString()} pts</span>
                  </div>
                )}
                {loyalty.pointsEarned > 0 && (
                  <div className="flex justify-between">
                    <span>Points Earned ({loyalty.tierName || 'BRONZE'})</span>
                    <span>+{loyalty.pointsEarned.toLocaleString()} pts</span>
                  </div>
                )}
                {loyalty.pointsBalance != null && (
                  <div className="flex justify-between font-bold">
                    <span>Wallet Balance</span>
                    <span>{Number(loyalty.pointsBalance).toLocaleString()} pts</span>
                  </div>
                )}
              </div>
            )}

            <div className="mt-4 text-center text-[10px] text-stone-500">
              Thank you for choosing {brandName}.
              <br />
              Powered by LodgeCore Spa
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2 border-t border-white/[0.08] p-4 print:hidden">
          {(() => {
            const rebook = computeRebookSuggestion(order);
            if (!rebook) return null;
            return (
              <div className="mb-1 flex items-center justify-between gap-2 rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/[0.09] px-3 py-2 text-[11px]">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[#f1c7d0]">
                    Suggest rebook: {rebook.targetDate}
                  </p>
                  <p className="truncate text-[10px] text-slate-300">{rebook.label}</p>
                </div>
                {access.canAccessDesk ? (
                  <Link
                    href={access.isCombinedDeskAndPos ? '/spa-pos/appointments' : '/spa-desk/calendar'}
                    onClick={onClose}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#d894a3] px-2.5 py-1.5 text-[10px] font-bold text-[#15080d] hover:brightness-105"
                  >
                    <CalendarPlus className="h-3 w-3" />
                    Book
                  </Link>
                ) : (
                  <span className="shrink-0 rounded-lg border border-[#d894a3]/30 bg-[#d894a3]/10 px-2 py-1 text-[10px] font-semibold text-[#f1c7d0]">
                    Ask Desk
                  </span>
                )}
              </div>
            );
          })()}
          <div className={isDesktopMode ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-2 gap-2'}>
            <button
              type="button"
              onClick={() => void handlePrint()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-teal-400"
            >
              <Printer className="h-3.5 w-3.5" /> {isDesktopMode ? 'Print Receipt' : 'Print / Thermal'}
            </button>
            {!isDesktopMode && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
              >
                <Download className="h-3.5 w-3.5" /> Save PDF
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void handleCopyShare()}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/10 py-2 text-[11px] text-slate-300 hover:bg-white/5"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={handleWhatsApp}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
            >
              <Share2 className="h-3.5 w-3.5" /> Share
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 py-2 text-[11px] font-semibold text-slate-200 hover:bg-white/5"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
