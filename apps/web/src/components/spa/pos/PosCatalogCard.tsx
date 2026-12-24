'use client';

import React from 'react';
import { Clock, Package, Plus, Scissors, Sparkles, UserCheck } from 'lucide-react';
import { formatNaira } from '@/lib/spa/phase2-types';
import { cn } from '@/lib/utils';
import type { PosRetailRow, PosServiceRow } from './types';

function DepartmentIcon({ department }: { department?: string | null }) {
  const d = (department || 'SPA').toUpperCase();
  if (d === 'BARBER' || d === 'SALON' || d === 'NAILS') return <Scissors className="h-5 w-5 text-[#e5c177]/70" />;
  return <Sparkles className="h-5 w-5 text-[#d894a3]/75" />;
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
      ? 'text-[#f0d290] bg-[#d4a853]/12 border-[#d4a853]/25'
      : dept === 'SALON' || dept === 'NAILS' || dept === 'BEAUTY' || dept === 'MAKEUP'
        ? 'text-[#f0c0ca] bg-[#d894a3]/12 border-[#d894a3]/25'
        : 'text-teal-200 bg-teal-500/12 border-teal-400/25';

  return (
    <button
      type="button"
      onClick={() => onAdd(service)}
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-[#0c1624] text-left transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d894a3]/50',
        inCartQty > 0
          ? 'border-[#d894a3]/50 bg-[#101d30] shadow-lg shadow-black/30'
          : 'border-white/[0.07] hover:-translate-y-0.5 hover:border-[#d894a3]/40 hover:bg-[#101d30] hover:shadow-xl hover:shadow-black/35',
      )}
    >
      {inCartQty > 0 && (
        <span className="absolute left-2 top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-1.5 text-[11px] font-bold text-[#15080d] shadow-md">
          {inCartQty}
        </span>
      )}

      <div className="relative h-24 w-full overflow-hidden border-b border-white/[0.06] bg-gradient-to-br from-[#122035] via-[#0c1624] to-[#08111e] sm:h-28">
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
          <Clock className="h-2.5 w-2.5 text-[#d894a3]" />
          {service.durationMinutes || 60}m
        </div>
        {(service.requiredTherapists ?? 1) > 1 && (
          <div className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-indigo-950/90 px-2 py-0.5 text-[9px] font-semibold text-indigo-200 ring-1 ring-indigo-400/35">
            <UserCheck className="h-2.5 w-2.5" /> {service.requiredTherapists} staff
          </div>
        )}
        {service.isConsultation && (
          <div className="absolute bottom-2 right-2 inline-flex items-center rounded-full bg-sky-950/90 px-2 py-0.5 text-[9px] font-semibold text-sky-200 ring-1 ring-sky-400/35">
            Consult
          </div>
        )}
      </div>

      <div className="flex w-full min-w-0 flex-1 flex-col justify-between p-2.5 sm:p-3.5">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className={cn('inline-flex max-w-full truncate rounded-md border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider', accent)}>
              {service.category?.name || dept}
            </span>
            {service.variants && service.variants.length > 1 && (
              <span className="shrink-0 text-[9px] text-slate-400">{service.variants.length} opts</span>
            )}
          </div>
          <h3 className="mt-1.5 line-clamp-2 text-xs font-semibold leading-snug text-white sm:mt-2 sm:text-sm">
            {service.name}
          </h3>
          {service.description && (
            <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">
              {service.description}
            </p>
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2 sm:mt-3">
          <span className="truncate text-xs font-bold text-[#e5c176] tabular-nums sm:text-sm">
            {formatNaira(service.price)}
          </span>
          <span
            className={cn(
              'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition sm:h-7 sm:w-7',
              inCartQty > 0
                ? 'bg-[#d894a3] text-[#15080d]'
                : 'bg-white/[0.06] text-slate-200 group-hover:bg-[#d894a3] group-hover:text-[#15080d]',
            )}
          >
            <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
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
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border text-left transition-all duration-200 focus:outline-none',
        outOfStock
          ? 'cursor-not-allowed border-rose-500/20 bg-[#0a121d] opacity-60'
          : inCartQty > 0
            ? 'border-indigo-400/55 bg-[#101d30] shadow-lg shadow-black/30'
            : 'border-white/[0.07] bg-[#0c1624] hover:-translate-y-0.5 hover:border-indigo-400/45 hover:bg-[#101d30] hover:shadow-xl hover:shadow-black/35 focus-visible:ring-2 focus-visible:ring-indigo-400/50',
      )}
    >
      {inCartQty > 0 && (
        <span className="absolute left-2 top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-indigo-400 px-1.5 text-[11px] font-bold text-slate-950 shadow-md">
          {inCartQty}
        </span>
      )}

      <div className="relative h-24 w-full overflow-hidden border-b border-white/[0.06] bg-gradient-to-br from-[#141e38] to-[#08111e] sm:h-28">
        {imgSrc ? (
          <img
            src={imgSrc}
            alt={title}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Package className="h-5 w-5 text-indigo-300/60" />
          </div>
        )}
        <span
          className={cn(
            'absolute right-2 top-2 rounded-full px-2 py-0.5 text-[9px] font-semibold backdrop-blur-sm sm:text-[10px]',
            outOfStock
              ? 'border border-rose-500/40 bg-rose-950/90 text-rose-300'
              : lowStock
                ? 'border border-amber-500/40 bg-amber-950/90 text-amber-300'
                : 'bg-black/65 text-slate-200',
          )}
        >
          {outOfStock ? 'Out of stock' : lowStock ? `Low: ${qty}` : hasStockTracking ? `${qty} left` : 'In stock'}
        </span>
      </div>

      <div className="flex w-full min-w-0 flex-1 flex-col justify-between p-2.5 sm:p-3.5">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="inline-flex max-w-full truncate rounded-md border border-indigo-400/25 bg-indigo-500/12 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-indigo-300">
              {product.brand || 'Retail'}
            </span>
            {product.variantLabel && <span className="truncate text-[9px] text-slate-400">{product.variantLabel}</span>}
          </div>
          <h3 className="mt-1.5 line-clamp-2 text-xs font-semibold leading-snug text-white sm:mt-2 sm:text-sm">
            {title}
          </h3>
          {product.barcode && (
            <div className="mt-0.5 truncate font-mono text-[9px] text-slate-500 sm:text-[10px]">{product.barcode}</div>
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2 sm:mt-3">
          <span className="truncate text-xs font-bold text-[#e5c176] tabular-nums sm:text-sm">
            {formatNaira(product.retailPrice)}
          </span>
          <span
            className={cn(
              'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition sm:h-7 sm:w-7',
              outOfStock
                ? 'bg-slate-800 text-slate-600'
                : inCartQty > 0
                  ? 'bg-indigo-400 text-slate-950'
                  : 'bg-indigo-500/15 text-indigo-300 group-hover:bg-indigo-400 group-hover:text-slate-950',
            )}
          >
            <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </span>
        </div>
      </div>
    </button>
  );
}
