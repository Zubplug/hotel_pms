'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  Check,
  Info,
  Loader2,
  Package,
  Plus,
  ScanBarcode,
  Search,
  X,
} from 'lucide-react';
import { formatNaira } from '@/lib/spa/phase2-types';
import type { PosRetailRow } from './types';

export interface QuickAddProductInput {
  barcode: string;
  name: string;
  retailPrice: number;
  initialQuantity: number;
  brand?: string;
  variantLabel?: string;
}

type ModalMode = 'ASSIGN' | 'CREATE';

export function PosBarcodeAssignModal({
  open,
  scannedBarcode,
  retailProducts,
  saving = false,
  onCancel,
  onAssign,
  onQuickCreate,
}: {
  open: boolean;
  scannedBarcode: string;
  retailProducts: PosRetailRow[];
  saving?: boolean;
  onCancel: () => void;
  onAssign: (product: PosRetailRow, addToCart: boolean) => Promise<void> | void;
  onQuickCreate?: (input: QuickAddProductInput, addToCart: boolean) => Promise<void> | void;
}) {
  const [mode, setMode] = useState<ModalMode>('ASSIGN');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Quick-add form state
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [newBrand, setNewBrand] = useState('');
  const [newVariant, setNewVariant] = useState('');
  const [formError, setFormError] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setMode('ASSIGN');
      setQuery('');
      setSelectedId(null);
      setNewName('');
      setNewPrice('');
      setNewQty('1');
      setNewBrand('');
      setNewVariant('');
      setFormError('');
      return;
    }
    const timer = window.setTimeout(() => {
      if (mode === 'CREATE') nameInputRef.current?.focus();
      else searchInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, scannedBarcode, mode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onCancel]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = retailProducts.filter((r) => {
      if (!q) return true;
      const hay = `${r.posProduct?.name || ''} ${r.stockItem?.name || ''} ${r.brand || ''} ${r.variantLabel || ''} ${r.barcode || ''} ${r.posProduct?.itemCode || ''}`.toLowerCase();
      return hay.includes(q);
    });
    return list.slice(0, 60);
  }, [retailProducts, query]);

  const selectedProduct = useMemo(
    () => retailProducts.find((r) => r.id === selectedId) ?? null,
    [retailProducts, selectedId],
  );

  if (!open) return null;

  const existingCode = selectedProduct
    ? (selectedProduct.barcode || selectedProduct.posProduct?.itemCode || '').trim()
    : '';
  const isReplacing = Boolean(existingCode && existingCode.toLowerCase() !== scannedBarcode.trim().toLowerCase());

  const handleQuickCreateSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!onQuickCreate) return;
    const trimmedName = newName.trim();
    const parsedPrice = Number(newPrice);
    const parsedQty = newQty.trim() === '' ? 1 : Number(newQty);

    if (trimmedName.length < 2) {
      setFormError('Enter the product name printed on the label.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError('Enter a valid selling price greater than ₦0.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty < 0) {
      setFormError('Initial quantity cannot be negative.');
      return;
    }

    setFormError('');
    await onQuickCreate(
      {
        barcode: scannedBarcode.trim(),
        name: trimmedName,
        retailPrice: Math.round(parsedPrice * 100) / 100,
        initialQuantity: Math.floor(parsedQty),
        brand: newBrand.trim() || undefined,
        variantLabel: newVariant.trim() || undefined,
      },
      true,
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-assign-title"
      onClick={() => {
        if (!saving) onCancel();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0b1524] shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] bg-[#08101c] px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/15 text-amber-300">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div>
              <h2 id="barcode-assign-title" className="text-sm font-bold text-white sm:text-base">
                Unknown Barcode Scanned
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Link this barcode to an existing item or quick-add a draft product offline. Syncs to Cloud automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            aria-label="Close"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scanned Barcode Pill + Mode Tabs */}
        <div className="space-y-3 border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-400/25 bg-teal-500/[0.07] px-3.5 py-2">
            <div className="flex items-center gap-2 text-xs text-teal-200/90">
              <Barcode className="h-4 w-4 text-teal-300" />
              <span className="font-medium">Scanned Barcode</span>
            </div>
            <span className="rounded-lg border border-teal-400/35 bg-[#060d17] px-2.5 py-1 font-mono text-xs font-bold tracking-wider text-teal-200">
              {scannedBarcode}
            </span>
          </div>

          {onQuickCreate && (
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-[#060d17] p-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => setMode('ASSIGN')}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                  mode === 'ASSIGN'
                    ? 'bg-teal-500/20 text-teal-100 ring-1 ring-teal-400/45'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                <span>Assign to Existing</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setMode('CREATE')}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                  mode === 'CREATE'
                    ? 'bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/45'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Quick-Add New</span>
              </button>
            </div>
          )}

          {mode === 'ASSIGN' && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search product by name, brand, or current barcode…"
                className="h-10 w-full rounded-xl border border-white/12 bg-[#060d17] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/60 focus:outline-none sm:text-[13px]"
              />
            </div>
          )}
        </div>

        {/* Body */}
        {mode === 'ASSIGN' ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
              {filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#08111e]/60 py-10 text-center">
                  <Package className="mb-2 h-6 w-6 text-slate-500" />
                  <p className="text-xs font-medium text-slate-300">No matching retail products</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Try another search term{onQuickCreate ? ', or switch to Quick-Add New to create it.' : '.'}
                  </p>
                  {onQuickCreate && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewName(query.trim());
                        setMode('CREATE');
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Quick-Add &ldquo;{query.trim() || 'New Product'}&rdquo;</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filtered.map((rp) => {
                    const name = rp.posProduct?.name || rp.stockItem?.name || 'Retail Product';
                    const currentCode = (rp.barcode || rp.posProduct?.itemCode || '').trim();
                    const price = Number(rp.retailPrice ?? rp.posProduct?.price ?? 0);
                    const qty = rp.stockItem?.quantityOnHand;
                    const selected = selectedId === rp.id;

                    return (
                      <button
                        key={rp.id}
                        type="button"
                        onClick={() => setSelectedId(rp.id)}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                          selected
                            ? 'border-teal-400/70 bg-teal-500/15 shadow-[0_0_0_1px_rgba(45,212,191,0.2)]'
                            : 'border-white/[0.07] bg-[#08111e] hover:border-white/20 hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-semibold text-white sm:text-[13px]">{name}</span>
                            {rp.variantLabel && (
                              <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-300">
                                {rp.variantLabel}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            {rp.brand && <span>{rp.brand}</span>}
                            <span className="font-mono text-[10px] text-slate-400">
                              {currentCode ? `Current: ${currentCode}` : 'No barcode set'}
                            </span>
                            {typeof qty === 'number' && (
                              <span className={qty <= 0 ? 'text-rose-300' : 'text-slate-400'}>
                                · Stock: {qty}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="text-xs font-bold tabular-nums text-[#e5c176]">
                            {formatNaira(price)}
                          </span>
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                              selected
                                ? 'border-teal-300 bg-teal-400 text-[#041410]'
                                : 'border-white/20 bg-transparent text-transparent'
                            }`}
                          >
                            <Check className="h-3 w-3 stroke-[3]" />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedProduct && (
              <div className="border-t border-white/[0.07] bg-[#08101c] px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">
                      {selectedProduct.posProduct?.name || selectedProduct.stockItem?.name}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-400">
                        {existingCode || 'No barcode'}
                      </span>
                      <ArrowRight className="h-3 w-3 text-teal-400" />
                      <span className="rounded bg-teal-500/20 px-1.5 py-0.5 font-semibold text-teal-200">
                        {scannedBarcode}
                      </span>
                    </div>
                  </div>
                  {isReplacing && (
                    <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
                      Replaces existing barcode
                    </span>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <form
            id="quick-add-product-form"
            onSubmit={handleQuickCreateSubmit}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4"
          >
            <div className="flex items-start gap-2.5 rounded-xl border border-sky-400/25 bg-sky-500/[0.07] px-3.5 py-2.5 text-[11px] leading-relaxed text-sky-100/90">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
              <span>
                Enter only the shelf details to complete the sale now. This item is saved offline as a{' '}
                <strong className="text-white">draft (hidden from online store)</strong> so an Admin can add cost price, supplier, batch/expiry, and photo later on Cloud.
              </span>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2 text-xs font-medium text-rose-200">
                {formError}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">
                Product Name <span className="text-rose-400">*</span>
              </label>
              <input
                ref={nameInputRef}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. CeraVe Moisturizing Lotion"
                className="h-10 w-full rounded-xl border border-white/12 bg-[#060d17] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none sm:text-[13px]"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">
                  Selling Price (₦) <span className="text-rose-400">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  placeholder="e.g. 15000"
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#060d17] px-3 text-xs font-semibold tabular-nums text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none sm:text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">
                  Initial Stock Qty
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={newQty}
                  onChange={(e) => setNewQty(e.target.value)}
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#060d17] px-3 text-xs font-semibold tabular-nums text-white focus:border-emerald-400/60 focus:outline-none sm:text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">
                  Brand <span className="font-normal text-slate-500">(optional)</span>
                </label>
                <input
                  value={newBrand}
                  onChange={(e) => setNewBrand(e.target.value)}
                  placeholder="e.g. CeraVe"
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#060d17] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none sm:text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">
                  Size / Variant <span className="font-normal text-slate-500">(optional)</span>
                </label>
                <input
                  value={newVariant}
                  onChange={(e) => setNewVariant(e.target.value)}
                  placeholder="e.g. 250ml"
                  className="h-10 w-full rounded-xl border border-white/12 bg-[#060d17] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none sm:text-[13px]"
                />
              </div>
            </div>
          </form>
        )}

        {/* Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-white/[0.08] bg-[#070f1b] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-40"
          >
            Cancel
          </button>

          {mode === 'ASSIGN' ? (
            <button
              type="button"
              disabled={!selectedProduct || saving}
              onClick={() => {
                if (selectedProduct) void onAssign(selectedProduct, true);
              }}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-5 text-xs font-bold text-[#041410] shadow-lg shadow-emerald-500/20 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Updating Barcode…</span>
                </>
              ) : (
                <>
                  <ScanBarcode className="h-3.5 w-3.5" />
                  <span>Assign Barcode &amp; Add to Cart</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="submit"
              form="quick-add-product-form"
              disabled={saving}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-5 text-xs font-bold text-[#041410] shadow-lg shadow-emerald-500/20 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Creating Product…</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Draft &amp; Add to Cart</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
