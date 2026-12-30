'use client';

import React, { useState } from 'react';
import { Clock, Plus, UserCheck } from 'lucide-react';
import { formatNaira } from '@/lib/spa/phase2-types';
import { cn } from '@/lib/utils';
import type { PosRetailRow, PosServiceRow } from './types';

export const SPA_LOCAL_FALLBACKS = {
  treatments: '/spa-portal/cat-treatments.jpg',
  salon: '/spa-portal/cat-salon.jpg',
  beautyMaintenance: '/spa-portal/cat-beauty-maintenance.jpg',
  products: '/spa-portal/cat-products.jpg',
  consultation: '/spa-portal/cat-consultation.jpg',
  barber: '/spa-portal/cat-barber.jpg',
  packages: '/spa-portal/cat-packages.jpg',
} as const;

export function getSpaServiceFallbackImage(service: Partial<PosServiceRow>): string {
  if (service.isConsultation) return SPA_LOCAL_FALLBACKS.consultation;
  const dept = (service.department || '').toUpperCase();
  const cat = (service.category?.name || '').toUpperCase();
  const name = (service.name || '').toUpperCase();
  if (dept === 'BARBER' || cat.includes('BARBER') || /CUT|FADE|BEARD|SHAVE/.test(name)) {
    return SPA_LOCAL_FALLBACKS.barber;
  }
  if (dept === 'NAILS' || /NAIL|MANI|PEDI|LASH|BROW|WAX|SUGAR|THREAD/.test(`${cat} ${name}`)) {
    return SPA_LOCAL_FALLBACKS.beautyMaintenance;
  }
  if (dept === 'SALON' || dept === 'BEAUTY' || dept === 'MAKEUP' || /HAIR|BRAID|MAKEUP|GLAM|WIG|LOC/.test(`${cat} ${name}`)) {
    return SPA_LOCAL_FALLBACKS.salon;
  }
  return SPA_LOCAL_FALLBACKS.treatments;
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
  const fallbackSrc = getSpaServiceFallbackImage(service);
  const [imgFailed, setImgFailed] = useState(false);
  const imgSrc = !imgFailed && service.imageUrl ? service.imageUrl : fallbackSrc;

  const badgeTone =
    dept === 'BARBER'
      ? 'text-[#f3d48f] bg-[#d4a853]/15 border-[#d4a853]/30'
      : dept === 'SALON' || dept === 'NAILS' || dept === 'BEAUTY' || dept === 'MAKEUP'
        ? 'text-[#f4c6d0] bg-[#d894a3]/15 border-[#d894a3]/30'
        : 'text-teal-200 bg-teal-500/15 border-teal-400/30';

  return (
    <button
      type="button"
      onClick={() => onAdd(service)}
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-[#0c1624] text-left transition-all duration-150 active:scale-[0.985] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d894a3]/50',
        inCartQty > 0
          ? 'border-[#d894a3]/60 bg-[#111f33] shadow-[0_0_0_1px_rgba(216,148,163,0.2)]'
          : 'border-white/[0.08] hover:border-[#d894a3]/45 hover:bg-[#101e31]',
      )}
    >
      {inCartQty > 0 && (
        <span className="absolute left-2 top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-gradient-to-r from-[#e2a4b2] to-[#c97e90] px-1.5 text-[11px] font-bold text-[#14070c] shadow-lg tabular-nums">
          {inCartQty}
        </span>
      )}

      <div className="relative h-24 w-full overflow-hidden bg-[#0a1320]">
        <img
          src={imgSrc}
          alt={service.name}
          loading="lazy"
          onError={() => {
            if (!imgFailed) setImgFailed(true);
          }}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0c1624] via-[#0c1624]/25 to-transparent" />

        <div className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-slate-100 backdrop-blur-sm">
          <Clock className="h-2.5 w-2.5 text-[#e2a4b2]" />
          {service.durationMinutes || 60}m
        </div>

        {(service.requiredTherapists ?? 1) > 1 && (
          <div className="absolute bottom-1.5 left-2 inline-flex items-center gap-1 rounded-full bg-indigo-950/90 px-2 py-0.5 text-[9px] font-semibold text-indigo-200 ring-1 ring-indigo-400/35">
            <UserCheck className="h-2.5 w-2.5" /> {service.requiredTherapists} staff
          </div>
        )}
        {service.isConsultation && (
          <div className="absolute bottom-1.5 right-2 inline-flex items-center rounded-full bg-sky-950/90 px-2 py-0.5 text-[9px] font-semibold text-sky-200 ring-1 ring-sky-400/35">
            Consult
          </div>
        )}
      </div>

      <div className="flex w-full min-w-0 flex-1 flex-col justify-between p-2.5 sm:p-3">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span
              className={cn(
                'inline-flex max-w-full truncate rounded-md border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider',
                badgeTone,
              )}
            >
              {service.category?.name || dept}
            </span>
            {service.variants && service.variants.length > 1 && (
              <span className="shrink-0 text-[9px] font-medium text-slate-400">
                {service.variants.length} opts
              </span>
            )}
          </div>
          <h3 className="mt-1.5 line-clamp-2 text-[12px] font-semibold leading-snug text-white sm:text-[13px]">
            {service.name}
          </h3>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2">
          <span className="truncate text-[13px] font-bold text-[#e5c176] tabular-nums">
            {formatNaira(service.price)}
          </span>
          <span
            className={cn(
              'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition',
              inCartQty > 0
                ? 'bg-[#d894a3] text-[#15080d]'
                : 'bg-white/[0.08] text-slate-100 group-hover:bg-[#d894a3] group-hover:text-[#15080d]',
            )}
          >
            <Plus className="h-3.5 w-3.5" />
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
  const rawImg = product.imageUrl || product.posProduct?.imageUrl || product.posProduct?.image || null;
  const [imgFailed, setImgFailed] = useState(false);
  const imgSrc = !imgFailed && rawImg ? rawImg : SPA_LOCAL_FALLBACKS.products;
  const title = product.posProduct?.name || product.stockItem?.name || 'Retail Product';

  return (
    <button
      type="button"
      disabled={outOfStock}
      onClick={() => onAdd(product)}
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border text-left transition-all duration-150 focus:outline-none',
        outOfStock
          ? 'cursor-not-allowed border-rose-500/20 bg-[#0a121d] opacity-60'
          : inCartQty > 0
            ? 'border-indigo-400/60 bg-[#111f33] shadow-[0_0_0_1px_rgba(129,140,248,0.2)] active:scale-[0.985]'
            : 'border-white/[0.08] bg-[#0c1624] hover:border-indigo-400/45 hover:bg-[#101e31] active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-indigo-400/50',
      )}
    >
      {inCartQty > 0 && (
        <span className="absolute left-2 top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-indigo-400 px-1.5 text-[11px] font-bold text-slate-950 shadow-lg tabular-nums">
          {inCartQty}
        </span>
      )}

      <div className="relative h-24 w-full overflow-hidden bg-[#0e1729]">
        <img
          src={imgSrc}
          alt={title}
          loading="lazy"
          onError={() => {
            if (!imgFailed) setImgFailed(true);
          }}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0c1624] via-[#0c1624]/25 to-transparent" />
        <span
          className={cn(
            'absolute right-2 top-2 rounded-full px-2 py-0.5 text-[9px] font-semibold backdrop-blur-sm sm:text-[10px]',
            outOfStock
              ? 'border border-rose-500/40 bg-rose-950/90 text-rose-300'
              : lowStock
                ? 'border border-amber-500/40 bg-amber-950/90 text-amber-200'
                : 'bg-black/70 text-slate-200',
          )}
        >
          {outOfStock ? 'Out' : lowStock ? `Low: ${qty}` : hasStockTracking ? `${qty} left` : 'In stock'}
        </span>
      </div>

      <div className="flex w-full min-w-0 flex-1 flex-col justify-between p-2.5 sm:p-3">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="inline-flex max-w-full truncate rounded-md border border-indigo-400/25 bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-indigo-200">
              {product.brand || 'Retail'}
            </span>
            {product.variantLabel && (
              <span className="truncate text-[9px] text-slate-400">{product.variantLabel}</span>
            )}
          </div>
          <h3 className="mt-1.5 line-clamp-2 text-[12px] font-semibold leading-snug text-white sm:text-[13px]">
            {title}
          </h3>
          {product.barcode && (
            <div className="mt-0.5 truncate font-mono text-[9px] text-slate-500">{product.barcode}</div>
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2">
          <span className="truncate text-[13px] font-bold text-[#e5c176] tabular-nums">
            {formatNaira(product.retailPrice)}
          </span>
          <span
            className={cn(
              'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition',
              outOfStock
                ? 'bg-slate-800 text-slate-600'
                : inCartQty > 0
                  ? 'bg-indigo-400 text-slate-950'
                  : 'bg-indigo-500/20 text-indigo-200 group-hover:bg-indigo-400 group-hover:text-slate-950',
            )}
          >
            <Plus className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </button>
  );
}
