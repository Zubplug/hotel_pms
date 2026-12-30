'use client';

import { usePathname } from 'next/navigation';
import { useMemo } from 'react';

export interface SpaShellRoutes {
  isPosShell: boolean;
  isDeskShell: boolean;
  isAdminShell: boolean;
  isFrontlineShell: boolean;
  calendarHref: string;
  consultationsHref: string;
  liveHref: string;
  customersHref: string;
  ordersHref: string;
  shiftHref: string;
}

/**
 * Resolves shell-safe navigation targets for pages shared between:
 * - /spa/* (Admin shell)
 * - /spa-desk/* (Receptionist shell)
 * - /spa-pos/* (Cashier / Combined Desk + POS shell)
 *
 * Prevents receptionists and cashiers (especially in offline Desktop mode)
 * from ever being kicked into the Admin or Therapist shell.
 */
export function useSpaShellRoutes(): SpaShellRoutes {
  const pathname = usePathname() || '/spa';

  return useMemo(() => {
    const isPosShell = pathname === '/spa-pos' || pathname.startsWith('/spa-pos/');
    const isDeskShell = pathname === '/spa-desk' || pathname.startsWith('/spa-desk/');
    const isFrontlineShell = isPosShell || isDeskShell;

    return {
      isPosShell,
      isDeskShell,
      isAdminShell: !isFrontlineShell,
      isFrontlineShell,
      calendarHref: isPosShell
        ? '/spa-pos/appointments'
        : isDeskShell
          ? '/spa-desk/calendar'
          : '/spa/calendar',
      consultationsHref: isPosShell
        ? '/spa-pos/consultations'
        : isDeskShell
          ? '/spa-desk/consultations'
          : '/spa/consultations',
      liveHref: isPosShell
        ? '/spa-pos/live'
        : isDeskShell
          ? '/spa-desk/live'
          : '/spa/live',
      customersHref: isPosShell
        ? '/spa-pos/customers'
        : isDeskShell
          ? '/spa-desk/customers'
          : '/spa/customers',
      ordersHref: isPosShell ? '/spa-pos/orders' : '/spa/pos',
      shiftHref: isPosShell ? '/spa-pos/shift' : '/spa/shifts',
    };
  }, [pathname]);
}
