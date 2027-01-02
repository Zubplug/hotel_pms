'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SpaFullScreenLoader } from './SpaFullScreenLoader';

const ROUTE_LABELS: Array<[string, string]> = [
  ['/spa/calendar', 'Loading Appointment Calendar…'],
  ['/spa/live', 'Loading Live Operations…'],
  ['/spa/commissions', 'Loading Commissions & Payroll…'],
  ['/spa/consultations', 'Loading Consultations…'],
  ['/spa/customers', 'Loading Clients…'],
  ['/spa/services', 'Loading Services & Packages…'],
  ['/spa/rooms', 'Loading Rooms & Stations…'],
  ['/spa/inventory', 'Loading Inventory…'],
  ['/spa/gift-cards', 'Loading Gift Cards…'],
  ['/spa/loyalty', 'Loading Loyalty Program…'],
  ['/spa/memberships', 'Loading Memberships…'],
  ['/spa/reports', 'Loading Reports & Analytics…'],
  ['/spa/settings', 'Loading Settings…'],
  ['/spa/shifts', 'Loading Shifts…'],
  ['/spa/team', 'Loading Staff & Roles…'],
  ['/spa/therapists', 'Loading Therapists…'],
  ['/spa/therapist-requests', 'Loading Therapist Requests…'],
  ['/spa/mobile-dispatch', 'Loading Mobile Dispatch…'],
  ['/spa/qr', 'Loading QR & Booking Portal…'],
  ['/spa/my-schedule', 'Loading My Schedule…'],
  ['/spa/therapist', 'Loading Therapist Portal…'],
  ['/spa-desk', 'Loading Reception Desk…'],
  ['/spa-pos/register', 'Loading Spa POS Register…'],
  ['/spa-pos/orders', 'Loading POS Orders…'],
  ['/spa-pos/shift', 'Loading Shift Management…'],
  ['/spa-pos/sync', 'Loading Sync Center…'],
  ['/spa-pos', 'Loading Spa POS…'],
  ['/spa', 'Loading Command Center…'],
];

function labelForPath(pathname: string): string {
  for (const [prefix, label] of ROUTE_LABELS) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return label;
  }
  return 'Loading Spa workspace…';
}

/**
 * Heuristic check for initial page-level inline loading placeholders inside a
 * newly navigated Spa route. Intentionally ignores tiny button spinners and
 * background refresh indicators so polling never re-triggers the overlay.
 */
function hasPageLevelInlineLoader(container: HTMLElement | null): boolean {
  if (!container) return false;
  if (container.querySelector('[data-spa-loading="true"], [aria-busy="true"]')) {
    return true;
  }
  // Detect SpaPageSkeleton / Tailwind skeleton placeholders inside main content
  if (container.querySelector('.animate-pulse')) {
    const pulses = container.querySelectorAll('.animate-pulse');
    if (pulses.length >= 2) return true;
  }
  // Detect common full-width inline "Loading ..." placeholders used across Spa pages
  const candidates = container.querySelectorAll('div, p, td, span');
  for (let i = 0; i < Math.min(candidates.length, 160); i++) {
    const el = candidates[i] as HTMLElement;
    if (el.children.length > 2) continue;
    const text = (el.textContent || '').trim();
    if (
      text.length > 0 &&
      text.length <= 64 &&
      /^loading\b/i.test(text) &&
      /(…|\.\.\.|schedule|spa|data|report|payroll|commission|therapist|client|customer|inventory|service|room|shift|order|setting|consult|dashboard|record|team)/i.test(
        text,
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Automatic full-screen loading gate for all Spa routes.
 * - Activates on route change (never on silent 15s polling refreshes).
 * - Holds the branded full-screen overlay until initial page data replaces
 *   inline loading placeholders, then smoothly fades out to reveal the entire
 *   page at once.
 * - Hard safety ceiling (4.5s) guarantees users are never blocked on slow/offline APIs.
 */
export function SpaRouteLoadingGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/spa';
  const containerRef = useRef<HTMLDivElement>(null);
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [mountedOverlay, setMountedOverlay] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let unmountTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    setMountedOverlay(true);
    setOverlayVisible(true);

    const startedAt = Date.now();
    const minDisplayMs = 180;
    const settleQuietMs = 120;
    const maxWaitMs = 4500;

    const finish = () => {
      if (cancelled) return;
      cancelled = true;
      if (settleTimer) clearTimeout(settleTimer);
      if (maxTimer) clearTimeout(maxTimer);
      if (pollTimer) clearInterval(pollTimer);
      observer.disconnect();
      setOverlayVisible(false);
      unmountTimer = setTimeout(() => setMountedOverlay(false), 220);
    };

    const evaluate = () => {
      if (cancelled) return;
      const busy = hasPageLevelInlineLoader(containerRef.current);
      if (busy) {
        if (settleTimer) {
          clearTimeout(settleTimer);
          settleTimer = null;
        }
        return;
      }
      if (!settleTimer) {
        const elapsed = Date.now() - startedAt;
        const wait = Math.max(settleQuietMs, minDisplayMs - elapsed);
        settleTimer = setTimeout(() => {
          if (!hasPageLevelInlineLoader(containerRef.current)) {
            finish();
          } else {
            settleTimer = null;
          }
        }, wait);
      }
    };

    const observer = new MutationObserver(() => evaluate());
    if (containerRef.current) {
      observer.observe(containerRef.current, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-busy', 'data-spa-loading', 'class'],
      });
    }

    // Kick off initial check after React paints the new route
    const kickTimer = setTimeout(evaluate, 40);
    pollTimer = setInterval(evaluate, 160);
    maxTimer = setTimeout(finish, maxWaitMs);

    return () => {
      cancelled = true;
      clearTimeout(kickTimer);
      if (settleTimer) clearTimeout(settleTimer);
      if (maxTimer) clearTimeout(maxTimer);
      if (unmountTimer) clearTimeout(unmountTimer);
      if (pollTimer) clearInterval(pollTimer);
      observer.disconnect();
    };
  }, [pathname]);

  return (
    <>
      <div ref={containerRef} className="contents">
        {children}
      </div>
      {mountedOverlay && (
        <SpaFullScreenLoader
          visible={overlayVisible}
          label={labelForPath(pathname)}
        />
      )}
    </>
  );
}
