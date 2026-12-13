'use client';

import Link, { type LinkProps } from 'next/link';
import { Loader2 } from 'lucide-react';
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
        <span className="absolute inset-0 z-10 flex items-center justify-center rounded-[inherit] bg-slate-950/75 text-xs font-semibold text-white backdrop-blur-sm">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>{loadingLabel}</span>
          </span>
        </span>
      )}
    </Link>
  );
}
