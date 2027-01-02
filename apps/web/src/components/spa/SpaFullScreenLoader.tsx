'use client';

import React from 'react';
import { Sparkles } from 'lucide-react';

/**
 * Luxury full-screen loading overlay shared across all LodgeCore Spa workspaces
 * (/spa, /spa-desk, /spa-pos, /spa/therapist). Designed to sit cleanly over the
 * viewport with zero layout shift and fade out smoothly once the page is ready.
 */
export function SpaFullScreenLoader({
  visible = true,
  label = 'Loading Spa workspace…',
  sublabel = 'Preparing live data for you',
}: {
  visible?: boolean;
  label?: string;
  sublabel?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={visible}
      className={`fixed inset-0 z-[9990] flex flex-col items-center justify-center bg-[#07101c]/[0.97] backdrop-blur-md transition-opacity duration-200 ease-out ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div className="relative flex flex-col items-center gap-5 px-6 text-center">
        {/* Ambient radial glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 h-40 w-40 rounded-full bg-[#d894a3]/15 blur-3xl"
        />

        {/* Dual-ring luxury spinner */}
        <div className="relative flex h-16 w-16 items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-white/[0.08]"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-[#d894a3] border-r-[#e5c177]/70"
            style={{ animationDuration: '0.95s' }}
          />
          <span
            aria-hidden="true"
            className="absolute inset-2 animate-spin rounded-full border border-transparent border-b-[#e5c177]/60"
            style={{ animationDuration: '1.6s', animationDirection: 'reverse' }}
          />
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d894a3]/25 bg-[#0c1624] text-[#f0c0ca] shadow-inner">
            <Sparkles className="h-4 w-4 animate-pulse" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#e5c177]">
            LodgeCore Spa &amp; Wellness
          </p>
          <p className="text-sm font-semibold text-white">{label}</p>
          <p className="text-xs text-slate-400">{sublabel}</p>
        </div>

        {/* Sleek indeterminate progress bar */}
        <div className="relative h-1 w-44 overflow-hidden rounded-full bg-white/[0.08]">
          <div className="absolute inset-y-0 left-0 w-1/2 animate-[spaLoadSlide_1.2s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-[#d894a3] via-[#e5c177] to-[#d894a3]" />
        </div>
      </div>

      <style jsx>{`
        @keyframes spaLoadSlide {
          0% {
            transform: translateX(-100%);
          }
          100% {
            transform: translateX(200%);
          }
        }
      `}</style>
    </div>
  );
}
