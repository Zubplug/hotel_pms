'use client';

import React from 'react';
import { Clock, Package, Plus, Scissors, Sparkles, UserCheck } from 'lucide-react';
import { formatNaira } from '@/lib/spa/phase2-types';
import type { PosRetailRow, PosServiceRow } from './types';

function DepartmentIcon({ department }: { department?: string | null }) {
  const d = (department || 'SPA').toUpperCase();
  if (d === 'BARBER' || d === 'SALON' || d === 'NAILS') return <Scissors className="h-6 w-6 text-amber-300/70" />;
  return <Sparkles className="h-6 w-6 text-teal-300/70" />;
}

export function ServiceCatalogCard({
  service,
  onAdd,
  inCartQty = 0,
}: {
  service: PosServiceRow;
  onAdd: (service: PosServiceRow) => void;
  inCartQty?: number;
}) {
  const dept = (service.department || 'SPA').toUpperCase();
  const accent =
    dept === 'BARBER'
      ? 'text-amber-300 bg-amber-500/15 border-amber-400/25'
      : dept === 'SALON' || dept === 'NAILS' || dept === 'BEAUTY' || dept === 'MAKEUP'
        ? 'text-rose-300 bg-rose-500/15 border-rose-400/25'
        : 'text-teal-300 bg-teal-500/15 border-teal-400/25';

  return (
    <button
      type="button"
      onClick={() => onAdd(service)}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0c1726] text-left transition duration-200 hover:-translate-y-0.5 hover:border-teal-400/50 hover:bg-[#101f33] hover:shadow-xl hover:shadow-black/30 focus:outline-none focus:ring-2 focus:ring-teal-400/50"
    >
      {inCartQty > 0 && (
        <span className="absolute left-2.5 top-2.5 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-teal-400 px-1.5 text-[11px] font-bold text-slate-950 shadow-md">
          {inCartQty}
        </span>
      )}

      <div className="relative h-28 w-full overflow-hidden border-b border-white/[0.06] bg-gradient-to-br from-[#0e1f33] via-[#0b1626] to-[#08101c]">
        {service.imageUrl ? (
          <img
            src={service.imageUrl}
            alt={service.name}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <DepartmentIcon department={service.department} />
          </div>
        )}
        <div className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-medium text-slate-100 backdrop-blur-sm">
          <Clock className="h-2.5 w-2.5 text-teal-300" />
          {service.durationMinutes || 60}m
        </div>
        {(service.requiredTherapists ?? 1) > 1 && (
          <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-indigo-950/90 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 ring-1 ring-indigo-400/40">
            <UserCheck className="h-2.5 w-2.5" /> {service.requiredTherapists} staff
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between p-3.5 w-full">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${accent}`}>
              {service.category?.name || dept}
            </span>
            {service.variants && service.variants.length > 1 && (
              <span className="text-[10px] text-slate-400">{service.variants.length} options</span>
            )}
          </div>
          <h3 className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-white group-hover:text-teal-100">
            {service.name}
          </h3>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <span className="text-sm font-bold text-[#e5c176]">{formatNaira(service.price)}</span>
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-teal-500/15 text-teal-300 transition group-hover:bg-teal-400 group-hover:text-slate-950">
            <Plus className="h-4 w-4" />
          </span>
        </div>
      </div>
    </button>
  );
}

export function ProductCatalogCard({
  product,
  onAdd,
  inCartQty = 0,
}: {
  product: PosRetailRow;
  onAdd: (product: PosRetailRow) => void;
  inCartQty?: number;
}) {
  const hasStockTracking = Boolean(product.stockItem);
  const qty = Number(product.stockItem?.quantityOnHand ?? 0);
  const reorder = product.stockItem?.reorderLevel != null ? Number(product.stockItem.reorderLevel) : 5;
  const outOfStock = hasStockTracking && qty <= 0;
  const lowStock = hasStockTracking && qty > 0 && qty <= reorder;
  const imgSrc = product.imageUrl || product.posProduct?.imageUrl || product.posProduct?.image || null;
  const title = product.posProduct?.name || product.stockItem?.name || 'Retail Product';

  return (
    <button
      type="button"
      disabled={outOfStock}
      onClick={() => onAdd(product)}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border text-left transition duration-200 focus:outline-none ${
        outOfStock
          ? 'cursor-not-allowed border-rose-500/20 bg-[#0a121d] opacity-60'
          : 'border-white/[0.07] bg-[#0c1726] hover:-translate-y-0.5 hover:border-indigo-400/50 hover:bg-[#101f33] hover:shadow-xl hover:shadow-black/30 focus:ring-2 focus:ring-indigo-400/50'
      }`}
    >
      {inCartQty > 0 && (
        <span className="absolute left-2.5 top-2.5 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-indigo-400 px-1.5 text-[11px] font-bold text-slate-950 shadow-md">
          {inCartQty}
        </span>
      )}

      <div className="relative h-28 w-full overflow-hidden border-b border-white/[0.06] bg-gradient-to-br from-[#131d36] to-[#08101c]">
        {imgSrc ? (
          <img
            src={imgSrc}
            alt={title}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Package className="h-6 w-6 text-indigo-300/60" />
          </div>
        )}
        <span
          className={`absolute right-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
            outOfStock
              ? 'bg-rose-950/90 text-rose-300 border border-rose-500/40'
              : lowStock
                ? 'bg-amber-950/90 text-amber-300 border border-amber-500/40'
                : 'bg-black/65 text-slate-200'
          }`}
        >
          {outOfStock ? 'Out of stock' : lowStock ? `Low: ${qty}` : hasStockTracking ? `${qty} left` : 'In stock'}
        </span>
      </div>

      <div className="flex flex-1 flex-col justify-between p-3.5 w-full">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex rounded-md border border-indigo-400/25 bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-indigo-300">
              {product.brand || 'Retail'}
            </span>
            {product.variantLabel && <span className="truncate text-[10px] text-slate-400">{product.variantLabel}</span>}
          </div>
          <h3 className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-white">{title}</h3>
          {product.barcode && (
            <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{product.barcode}</div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <span className="text-sm font-bold text-[#e5c176]">{formatNaira(product.retailPrice)}</span>
          <span
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${
              outOfStock
                ? 'bg-slate-800 text-slate-600'
                : 'bg-indigo-500/15 text-indigo-300 group-hover:bg-indigo-400 group-hover:text-slate-950'
            }`}
          >
            <Plus className="h-4 w-4" />
          </span>
        </div>
      </div>
    </button>
  );
}
