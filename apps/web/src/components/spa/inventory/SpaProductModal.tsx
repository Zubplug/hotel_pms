'use client';

import React, { useMemo } from 'react';
import {
  Barcode,
  Boxes,
  Droplets,
  Globe,
  RefreshCw,
  Shirt,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { SpaImageInput } from '@/components/spa/SpaImageInput';
import { generateEan13Barcode, generateSpaSku } from '@/lib/spa/code-gen';
import { formatNaira } from '@/lib/spa/phase2-types';

export interface SpaProductFormState {
  name: string;
  brand: string;
  variantLabel: string;
  sku: string;
  barcode: string;
  baseUnit: string;
  stockType: 'SELLABLE' | 'CONSUMABLE' | 'HOUSEKEEPING';
  costPrice: string;
  reorderLevel: string;
  sellInPos: boolean;
  isSellableOnline: boolean;
  retailPrice: string;
  imageUrl: string;
  initialQuantity: string;
  initialBatchNumber: string;
  initialManufacturedDate?: string;
  initialExpiryDate: string;
}

const CLASSIFICATION_OPTIONS = [
  {
    value: 'SELLABLE' as const,
    title: 'Retail Product',
    subtitle: 'Sold to guests on POS / online',
    icon: ShoppingBag,
    defaultUnit: 'BOTTLE',
    defaultPos: true,
  },
  {
    value: 'CONSUMABLE' as const,
    title: 'Treatment Supply',
    subtitle: 'Oils, serums & disposables',
    icon: Droplets,
    defaultUnit: 'LITRE',
    defaultPos: false,
  },
  {
    value: 'HOUSEKEEPING' as const,
    title: 'Towels & Linen',
    subtitle: 'Robes, sheets & laundry',
    icon: Shirt,
    defaultUnit: 'PIECE',
    defaultPos: false,
  },
] as const;

const UNIT_OPTIONS = ['BOTTLE', 'LITRE', 'ML', 'UNIT', 'JAR', 'PACK', 'PIECE', 'KG', 'GRAM', 'SET'] as const;

export function SpaProductModal({
  open,
  editing,
  saving,
  form,
  existingSkus,
  existingBarcodes,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing: boolean;
  saving: boolean;
  form: SpaProductFormState;
  existingSkus: string[];
  existingBarcodes: string[];
  onChange: (updater: (prev: SpaProductFormState) => SpaProductFormState) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const costNum = Number(form.costPrice || 0);
  const retailNum = Number(form.retailPrice || 0);

  const marginInfo = useMemo(() => {
    if (!form.sellInPos || !Number.isFinite(retailNum) || retailNum <= 0) return null;
    const profit = retailNum - (Number.isFinite(costNum) ? costNum : 0);
    const pct = retailNum > 0 ? Math.round((profit / retailNum) * 100) : 0;
    return { profit, pct, negative: profit < 0 };
  }, [form.sellInPos, costNum, retailNum]);

  if (!open) return null;

  const handleAutoSku = () => {
    const generated = generateSpaSku(
      form.name || 'Spa Item',
      form.stockType,
      existingSkus,
      form.variantLabel,
    );
    onChange((prev) => ({ ...prev, sku: generated }));
  };

  const handleAutoBarcode = () => {
    const generated = generateEan13Barcode(existingBarcodes);
    onChange((prev) => ({ ...prev, barcode: generated }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editing ? 'Edit product or supply' : 'Add product or supply'}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#08111e] text-slate-100 shadow-2xl"
      >
        {/* Pinned Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0a1526] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
              Spa Inventory Catalog
            </p>
            <h2 className="mt-0.5 truncate text-base font-bold text-white">
              {editing ? 'Edit Product / Supply' : 'Add Product or Supply'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form id="spa-product-form" onSubmit={onSubmit} className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-xs">
          {/* Classification Cards */}
          <div>
            <label className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Item Type
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {CLASSIFICATION_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = form.stockType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      onChange((prev) => ({
                        ...prev,
                        stockType: opt.value,
                        baseUnit: editing ? prev.baseUnit : opt.defaultUnit,
                        sellInPos: editing ? prev.sellInPos : opt.defaultPos,
                        isSellableOnline: editing ? prev.isSellableOnline : opt.defaultPos,
                      }))
                    }
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-teal-400/50 bg-teal-500/12 text-white'
                        : 'border-white/[0.08] bg-[#0c1624] text-slate-300 hover:border-white/[0.18]'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                        active
                          ? 'border-teal-400/40 bg-teal-500/20 text-teal-200'
                          : 'border-white/[0.08] bg-white/[0.04] text-slate-400'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold leading-tight">{opt.title}</p>
                      <p className="mt-0.5 text-[10px] leading-snug text-slate-400">{opt.subtitle}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core Identity */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-300">Product / Supply Name *</label>
              <input
                type="text"
                required
                minLength={2}
                value={form.name}
                onChange={(e) => onChange((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="e.g. Aromatherapy Lavender Oil 500ml"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-400">Brand (optional)</label>
              <input
                type="text"
                value={form.brand}
                onChange={(e) => onChange((prev) => ({ ...prev, brand: e.target.value }))}
                placeholder="e.g. Elemis, CeraVe, In-house"
                className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-400">Size / Variant (optional)</label>
              <input
                type="text"
                value={form.variantLabel}
                onChange={(e) => onChange((prev) => ({ ...prev, variantLabel: e.target.value }))}
                placeholder="e.g. 500ml, Unscented, XL"
                className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
              />
            </div>
          </div>

          {/* Smart Auto-Generated SKU & Barcode */}
          <div className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-[#0c1624]/80 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                <Barcode className="h-3.5 w-3.5 text-teal-300" />
                <span>Identifiers (Auto-Generated)</span>
              </div>
              <span className="text-[10px] text-slate-400">
                Leave blank to auto-generate unique codes on save
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">SKU</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => onChange((prev) => ({ ...prev, sku: e.target.value.toUpperCase() }))}
                    placeholder="Auto: RET-LAVEN-OIL"
                    className="h-9 min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#08111e] px-3 font-mono text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
                  />
                  <button
                    type="button"
                    onClick={handleAutoSku}
                    title="Auto-generate unique SKU"
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-teal-400/30 bg-teal-500/10 px-2.5 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
                  >
                    <Sparkles className="h-3 w-3" />
                    Auto
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Barcode (EAN-13)</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => onChange((prev) => ({ ...prev, barcode: e.target.value.trim() }))}
                    placeholder="Auto: 20XXXXXXXXXXX"
                    className="h-9 min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-[#08111e] px-3 font-mono text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
                  />
                  <button
                    type="button"
                    onClick={handleAutoBarcode}
                    title="Generate valid GS1 EAN-13 barcode"
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-teal-400/30 bg-teal-500/10 px-2.5 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Auto
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Stock & Cost Controls */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-300">Base Unit</label>
              <select
                value={form.baseUnit}
                onChange={(e) => onChange((prev) => ({ ...prev, baseUnit: e.target.value }))}
                className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 text-xs text-white outline-none focus:border-teal-400/60"
              >
                {UNIT_OPTIONS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-300">Unit Cost (₦) *</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={form.costPrice}
                onChange={(e) => onChange((prev) => ({ ...prev, costPrice: e.target.value }))}
                placeholder="0.00"
                className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 text-xs tabular-nums text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-300">Low-Stock Alert At</label>
              <input
                type="number"
                min="0"
                step="1"
                value={form.reorderLevel}
                onChange={(e) => onChange((prev) => ({ ...prev, reorderLevel: e.target.value }))}
                placeholder="5"
                className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 text-xs tabular-nums text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
              />
            </div>
          </div>

          {/* Opening Stock (Create Only) */}
          {!editing ? (
            <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0c1624]/60 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                <Boxes className="h-3.5 w-3.5 text-emerald-300" />
                <span>Opening Stock (optional)</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Opening Qty</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.initialQuantity}
                    onChange={(e) => onChange((prev) => ({ ...prev, initialQuantity: e.target.value }))}
                    placeholder="0"
                    className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-xs tabular-nums text-white outline-none focus:border-teal-400/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Batch / Lot #</label>
                  <input
                    type="text"
                    value={form.initialBatchNumber}
                    onChange={(e) => onChange((prev) => ({ ...prev, initialBatchNumber: e.target.value }))}
                    placeholder="Auto: OPEN-..."
                    className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 font-mono text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Manufacturing Date (MFD)</label>
                  <input
                    type="date"
                    value={form.initialManufacturedDate || ''}
                    onChange={(e) => onChange((prev) => ({ ...prev, initialManufacturedDate: e.target.value }))}
                    className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-xs text-white outline-none focus:border-teal-400/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Expiry Date (EXP)</label>
                  <input
                    type="date"
                    value={form.initialExpiryDate}
                    onChange={(e) => onChange((prev) => ({ ...prev, initialExpiryDate: e.target.value }))}
                    className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-xs text-white outline-none focus:border-teal-400/60"
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-[11px] text-slate-400">
              To change stock quantities, use <strong className="text-slate-200">+ Receive</strong> for new deliveries or{' '}
              <strong className="text-slate-200">Adjust / Waste</strong> for counts and shrinkage so the ledger stays auditable.
            </p>
          )}

          {/* Sales Channels (POS + Online) */}
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0c1624] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex cursor-pointer items-center gap-2.5 font-semibold text-slate-100">
                <input
                  type="checkbox"
                  checked={form.sellInPos}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      sellInPos: e.target.checked,
                      isSellableOnline: e.target.checked ? prev.isSellableOnline : false,
                    }))
                  }
                  className="h-4 w-4 rounded accent-teal-500"
                />
                <span>Sell on Spa POS (Retail)</span>
              </label>

              {form.sellInPos && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">Retail Price (₦) *</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required={form.sellInPos}
                    value={form.retailPrice}
                    onChange={(e) => onChange((prev) => ({ ...prev, retailPrice: e.target.value }))}
                    placeholder="0.00"
                    className="h-9 w-32 rounded-xl border border-white/[0.12] bg-[#08111e] px-3 text-right font-semibold tabular-nums text-white outline-none focus:border-teal-400/60"
                  />
                </div>
              )}
            </div>

            {marginInfo && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                  marginInfo.negative
                    ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                    : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                <span>
                  {marginInfo.negative
                    ? 'Warning: Retail price is below unit cost'
                    : 'Unit profit margin'}
                </span>
                <span className="font-bold tabular-nums">
                  {marginInfo.profit >= 0 ? '+' : ''}
                  {formatNaira(marginInfo.profit)} ({marginInfo.pct}%)
                </span>
              </div>
            )}

            {form.sellInPos && (
              <div className="space-y-3 border-t border-white/[0.06] pt-3">
                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-teal-200">
                  <input
                    type="checkbox"
                    checked={form.isSellableOnline}
                    onChange={(e) => onChange((prev) => ({ ...prev, isSellableOnline: e.target.checked }))}
                    className="h-4 w-4 rounded accent-teal-500"
                  />
                  <Globe className="h-3.5 w-3.5 shrink-0" />
                  <span>Publish to Online Spa Storefront</span>
                </label>

                <SpaImageInput
                  label="Product Photo (POS & Online Store)"
                  value={form.imageUrl}
                  onChange={(url) => onChange((prev) => ({ ...prev, imageUrl: url }))}
                />
              </div>
            )}
          </div>
        </form>

        {/* Pinned Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.08] bg-[#0a1526] px-5 py-3.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-10 rounded-xl border border-white/[0.11] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.06] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="spa-product-form"
            disabled={saving}
            className="h-10 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-400 px-5 text-xs font-bold text-slate-950 transition hover:brightness-105 disabled:opacity-50"
          >
            {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Item'}
          </button>
        </div>
      </div>
    </div>
  );
}
