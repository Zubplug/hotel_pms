'use client';

import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

type SpaPageLoadingContextValue = {
  setLoading: (id: string, busy: boolean) => void;
};

const SpaPageLoadingContext = createContext<SpaPageLoadingContextValue | null>(null);

/**
 * Optional hook for Spa views to drive the slim 2px top progress bar during
 * genuine foreground loads without ever locking the sidebar or header.
 */
export function useSpaPageLoading(isLoading: boolean) {
  const ctx = useContext(SpaPageLoadingContext);
  const id = useId();
  useEffect(() => {
    if (!ctx) return;
    ctx.setLoading(id, isLoading);
    return () => ctx.setLoading(id, false);
  }, [ctx, id, isLoading]);
}

/**
 * Persistent-shell route progress bar (Linear / Stripe / Fresha pattern).
 * - Never hides or locks out the sidebar, header, or page content.
 * - Glides a razor-thin 2px rose-gold/champagne bar across the top edge on
 *   route navigation and whenever an active page reports a foreground load.
 * - Zero MutationObserver hacks, zero artificial delay, zero layout shift.
 */
export function SpaRouteLoadingGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/spa';
  const activeIdsRef = useRef<Set<string>>(new Set());
  const [navLoading, setNavLoading] = useState(false);
  const [activeCount, setActiveCount] = useState(0);

  const setLoading = useCallback((id: string, busy: boolean) => {
    const set = activeIdsRef.current;
    const had = set.has(id);
    if (busy && !had) {
      set.add(id);
      setActiveCount(set.size);
    } else if (!busy && had) {
      set.delete(id);
      setActiveCount(set.size);
    }
  }, []);

  // Brief non-blocking top-bar pulse on route change (never covers content)
  useEffect(() => {
    setNavLoading(true);
    const t = setTimeout(() => setNavLoading(false), 320);
    return () => clearTimeout(t);
  }, [pathname]);

  const showBar = navLoading || activeCount > 0;
  const contextValue = useMemo(() => ({ setLoading }), [setLoading]);

  return (
    <SpaPageLoadingContext.Provider value={contextValue}>
      {showBar && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-[9990] h-[2px] overflow-hidden bg-transparent"
        >
          <div className="h-full w-2/5 animate-[spaTopBar_1s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-[#d894a3] via-[#e5c177] to-[#d894a3] shadow-[0_0_8px_rgba(216,148,163,0.65)]" />
          <style jsx>{`
            @keyframes spaTopBar {
              0% {
                transform: translateX(-100%);
              }
              100% {
                transform: translateX(350%);
              }
            }
          `}</style>
        </div>
      )}
      {children}
    </SpaPageLoadingContext.Provider>
  );
}
