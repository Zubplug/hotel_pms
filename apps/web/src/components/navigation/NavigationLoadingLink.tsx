'use client';

import Link, { type LinkProps } from 'next/link';
import { Hotel, Loader2 } from 'lucide-react';
import { useState, type MouseEvent, type ReactNode } from 'react';

type NavigationLoadingLinkProps = LinkProps & {
  children: ReactNode;
  className?: string;
  loadingLabel?: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/**
 * Gives workspace navigation an immediate acknowledgement and prevents a
 * second click while Next.js is resolving the destination.
 */
export function NavigationLoadingLink({
  children,
  className = '',
  loadingLabel = 'Opening…',
  onClick,
  ...props
}: NavigationLoadingLinkProps) {
  const [isNavigating, setIsNavigating] = useState(false);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }

    if (isNavigating) {
      event.preventDefault();
      return;
    }

    setIsNavigating(true);
  };

  return (
    <Link
      {...props}
      aria-busy={isNavigating}
      aria-disabled={isNavigating || undefined}
      className={`${className} relative${isNavigating ? ' pointer-events-none' : ''}`}
      onClick={handleClick}
    >
      {children}
      {isNavigating && (
        <span
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#050b16]/80 px-5 text-white backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          <span className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#0d1b31]/95 p-7 text-center shadow-[0_24px_80px_rgba(0,0,0,.45)]">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200 shadow-[0_0_32px_rgba(34,211,238,.16)]">
              <Hotel className="h-6 w-6" aria-hidden="true" />
            </span>
            <span className="mt-5 block text-[10px] font-bold uppercase tracking-[.22em] text-cyan-300">LodgeCore workspace</span>
            <span className="mt-2 block text-base font-semibold text-white">{loadingLabel}</span>
            <span className="mt-2 block text-xs leading-5 text-slate-400">Preparing your secure operating workspace…</span>
            <span className="mt-6 block h-1 overflow-hidden rounded-full bg-white/10">
              <span className="block h-full w-2/5 animate-[loading-bar_1.2s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-cyan-300 to-indigo-400" />
            </span>
            <span className="mt-3 inline-flex items-center gap-2 text-[11px] text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" aria-hidden="true" />
              Please wait
            </span>
          </span>
        </span>
      )}
    </Link>
  );
}
