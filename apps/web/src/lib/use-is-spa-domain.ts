'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { isSpaHostname } from '@/lib/domain-brand';

const subscribeNoop = () => () => {};

/**
 * Hydration-safe client detector for the standalone Spa domain (`spa.zubplug.com.ng`).
 * Keeps SSR/desktop static-export snapshots consistent with `false` on initial render.
 */
export function useIsSpaDomain(spaTitle?: string): boolean {
  const isDesktop = process.env.NEXT_PUBLIC_IS_DESKTOP === 'true';
  const isSpaDomain = useSyncExternalStore(
    subscribeNoop,
    () => !isDesktop && typeof window !== 'undefined' && isSpaHostname(window.location.hostname),
    () => false,
  );

  useEffect(() => {
    if (isSpaDomain && spaTitle && typeof document !== 'undefined') {
      document.title = spaTitle;
    }
  }, [isSpaDomain, spaTitle]);

  return isSpaDomain;
}
