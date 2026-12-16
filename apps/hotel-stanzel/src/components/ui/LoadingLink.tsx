'use client';

import Link, { type LinkProps } from 'next/link';
import { useState, type MouseEvent, type ReactNode } from 'react';

type LoadingLinkProps = LinkProps & {
  children: ReactNode;
  loadingLabel?: string;
  className?: string;
  id?: string;
  'aria-label'?: string;
};

export function LoadingLink({ children, loadingLabel = 'Opening…', onClick, ...props }: LoadingLinkProps) {
  const [loading, setLoading] = useState(false);

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
    if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      setLoading(true);
    }
  }

  return (
    <Link
      {...props}
      onClick={handleClick}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      className={`${props.className ?? ''}${loading ? ' is-loading' : ''}`.trim()}
    >
      {loading ? loadingLabel : children}
    </Link>
  );
}
