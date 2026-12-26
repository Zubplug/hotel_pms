'use client';

import Link, { type LinkProps } from 'next/link';
import { Loader2 } from 'lucide-react';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LodgeCoreMark } from '@/components/auth/LodgeCoreMark';
import { cn } from '@/lib/utils';

type NavigationLoadingLinkProps = LinkProps & {
  children: ReactNode;
  className?: string;
  loadingLabel?: string;
  variant?: 'light' | 'dark';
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
  variant = 'light',
  onClick,
  ...props
}: NavigationLoadingLinkProps) {
  const [isNavigating, setIsNavigating] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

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

  const isLight = variant === 'light';

  const overlay =
    isNavigating && mounted
      ? createPortal(
          <div
            className={cn(
              'fixed inset-0 z-[100] flex items-center justify-center px-5 backdrop-blur-sm',
              isLight ? 'bg-slate-900/25' : 'bg-slate-950/75',
            )}
            role="status"
            aria-live="polite"
          >
            <div
              className={cn(
                'w-full max-w-xs rounded-2xl border p-6 text-center shadow-2xl',
                isLight
                  ? 'border-slate-200 bg-white text-slate-900'
                  : 'border-white/10 bg-[#0f172a] text-slate-100',
              )}
            >
              <div
                className={cn(
                  'mx-auto flex h-11 w-11 items-center justify-center rounded-xl shadow-xs',
                  isLight ? 'bg-slate-900 text-white' : 'bg-white/10 text-white',
                )}
              >
                <LodgeCoreMark className="h-5 w-5" />
              </div>
              <p
                className={cn(
                  'mt-4 text-[10px] font-semibold uppercase tracking-[0.16em]',
                  isLight ? 'text-slate-400' : 'text-slate-400',
                )}
              >
                LodgeCore Workspace
              </p>
              <p
                className={cn(
                  'mt-1.5 text-sm font-semibold',
                  isLight ? 'text-slate-900' : 'text-white',
                )}
              >
                {loadingLabel}
              </p>
              <div
                className={cn(
                  'mt-4 h-1 overflow-hidden rounded-full',
                  isLight ? 'bg-slate-100' : 'bg-white/10',
                )}
              >
                <div
                  className={cn(
                    'h-full w-2/5 animate-[loading-bar_1.2s_ease-in-out_infinite] rounded-full',
                    isLight ? 'bg-slate-900' : 'bg-indigo-400',
                  )}
                />
              </div>
              <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Switching workspace…
              </p>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <Link
        {...props}
        aria-busy={isNavigating}
        aria-disabled={isNavigating || undefined}
        className={cn(className, 'relative', isNavigating && 'pointer-events-none')}
        onClick={handleClick}
      >
        {children}
      </Link>
      {overlay}
    </>
  );
}
