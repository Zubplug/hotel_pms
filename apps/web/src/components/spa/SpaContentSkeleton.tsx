'use client';

import React, { useEffect, useState } from 'react';

export type SpaSkeletonVariant = 'dashboard' | 'calendar' | 'table' | 'cards';

/**
 * Shared shape-matched content-area skeleton for LodgeCore Spa pages.
 * Renders strictly inside `<main>` so the sidebar, header, and navigation stay
 * interactive at 0ms while keeping CLS at 0 when real data arrives.
 * Delays appearance by 150ms by default so instant offline/cached loads never flash.
 */
export function SpaContentSkeleton({
  variant = 'dashboard',
  rows = 6,
  delayMs = 150,
}: {
  variant?: SpaSkeletonVariant;
  rows?: number;
  delayMs?: number;
}) {
  const [show, setShow] = useState(delayMs <= 0);
  useEffect(() => {
    if (delayMs <= 0) return;
    const t = setTimeout(() => setShow(true), delayMs);
    return () => clearTimeout(t);
  }, [delayMs]);

  if (!show) return null;

  if (variant === 'calendar') {
    return (
      <div className="mx-auto w-full max-w-[1440px] space-y-5 animate-pulse">
        {/* Header row */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <div className="h-3 w-32 rounded bg-white/[0.06]" />
            <div className="h-7 w-60 rounded-lg bg-white/[0.08]" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-36 rounded-xl bg-white/[0.07]" />
            <div className="h-9 w-32 rounded-xl bg-white/[0.07]" />
          </div>
        </div>
        {/* KPI cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl border border-white/[0.06] bg-[#0c1624] p-4">
              <div className="h-3 w-24 rounded bg-white/[0.06]" />
              <div className="mt-4 h-7 w-14 rounded bg-white/[0.08]" />
            </div>
          ))}
        </div>
        {/* Filter strip */}
        <div className="flex flex-wrap gap-2 rounded-2xl border border-white/[0.06] bg-[#0c1624]/80 p-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-7 w-24 rounded-full bg-white/[0.06]" />
          ))}
        </div>
        {/* Lanes grid */}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-72 rounded-2xl border border-white/[0.06] bg-[#0c1624] p-4 space-y-3">
              <div className="h-4 w-36 rounded bg-white/[0.08]" />
              <div className="h-20 rounded-xl bg-white/[0.04]" />
              <div className="h-20 rounded-xl bg-white/[0.04]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div className="w-full space-y-4 animate-pulse">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <div className="h-3 w-28 rounded bg-white/[0.06]" />
            <div className="h-7 w-56 rounded-lg bg-white/[0.08]" />
          </div>
          <div className="h-9 w-36 rounded-xl bg-white/[0.07]" />
        </div>
        <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-[#0c1624]">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div className="h-3 w-28 rounded bg-white/[0.06]" />
            <div className="h-3 w-20 rounded bg-white/[0.06]" />
          </div>
          <div className="divide-y divide-white/[0.05]">
            {Array.from({ length: rows }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="h-9 w-9 shrink-0 rounded-full bg-white/[0.06]" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-36 rounded bg-white/[0.08]" />
                    <div className="h-2.5 w-24 rounded bg-white/[0.05]" />
                  </div>
                </div>
                <div className="h-6 w-20 rounded-full bg-white/[0.06]" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'cards') {
    return (
      <div className="w-full space-y-5 animate-pulse">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <div className="h-3 w-28 rounded bg-white/[0.06]" />
            <div className="h-7 w-52 rounded-lg bg-white/[0.08]" />
          </div>
          <div className="h-9 w-32 rounded-xl bg-white/[0.07]" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="h-36 rounded-2xl border border-white/[0.06] bg-[#0c1624] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="h-4 w-32 rounded bg-white/[0.08]" />
                <div className="h-5 w-16 rounded-full bg-white/[0.06]" />
              </div>
              <div className="h-3 w-44 rounded bg-white/[0.05]" />
              <div className="h-3 w-28 rounded bg-white/[0.05]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Default: dashboard
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="h-3 w-28 rounded bg-white/[0.06]" />
          <div className="h-7 w-64 rounded-lg bg-white/[0.08]" />
          <div className="h-3.5 w-80 max-w-full rounded bg-white/[0.05]" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-28 rounded-xl bg-white/[0.07]" />
          <div className="h-9 w-28 rounded-xl bg-white/[0.07]" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-28 rounded-2xl border border-white/[0.06] bg-[#0c1624] p-4">
            <div className="flex justify-between">
              <div className="h-3 w-24 rounded bg-white/[0.06]" />
              <div className="h-8 w-8 rounded-xl bg-white/[0.06]" />
            </div>
            <div className="mt-4 h-7 w-28 rounded bg-white/[0.08]" />
            <div className="mt-2 h-2.5 w-32 rounded bg-white/[0.05]" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-72 rounded-2xl border border-white/[0.06] bg-[#0c1624] lg:col-span-2" />
        <div className="h-72 rounded-2xl border border-white/[0.06] bg-[#0c1624]" />
      </div>
    </div>
  );
}
