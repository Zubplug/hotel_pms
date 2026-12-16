'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  STANZEL_PHONE_DISPLAY,
  STANZEL_PHONE_HREF,
  STANZEL_WHATSAPP_HREF,
} from '@/lib/site-contact';

const TRANSACTIONAL_PREFIXES = ['/booking', '/manage', '/refund-status', '/corporate'];

function isTransactionalPath(pathname: string) {
  return TRANSACTIONAL_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function MobileBottomNav() {
  const pathname = usePathname();

  if (isTransactionalPath(pathname)) return null;

  return (
    <nav className="mobile-bottom-nav" aria-label="Quick actions">
      <a
        className="mobile-bottom-nav__icon mobile-bottom-nav__call"
        href={STANZEL_PHONE_HREF}
        aria-label={`Call Stanzel Grand Resort on ${STANZEL_PHONE_DISPLAY}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.62 2.63a2 2 0 0 1-.45 2.11L8 9.73a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.85.29 1.73.5 2.63.62A2 2 0 0 1 22 16.92z" />
        </svg>
      </a>

      <a
        className="mobile-bottom-nav__icon mobile-bottom-nav__whatsapp"
        href={STANZEL_WHATSAPP_HREF}
        target="_blank"
        rel="noreferrer"
        aria-label="Chat with Stanzel Grand Resort on WhatsApp"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
          <path d="M20.52 3.48A11.86 11.86 0 0 0 12.07 0C5.52 0 .19 5.33.19 11.88c0 2.09.55 4.13 1.59 5.93L.09 24l6.33-1.66a11.9 11.9 0 0 0 5.65 1.44h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.18-1.24-6.17-3.44-8.42ZM12.08 21.75h-.01a9.85 9.85 0 0 1-5.02-1.37l-.36-.21-3.76.99 1-3.67-.23-.38a9.84 9.84 0 0 1-1.51-5.23C2.19 6.46 6.62 2.03 12.08 2.03c2.65 0 5.14 1.03 7.02 2.91a9.86 9.86 0 0 1 2.91 7.03c0 5.46-4.44 9.89-9.93 9.89Zm5.42-7.41c-.3-.15-1.78-.88-2.05-.98-.27-.1-.47-.15-.67.15-.2.3-.77.98-.94 1.18-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.76-1.67-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.49 0 1.47 1.07 2.89 1.22 3.09.15.2 2.1 3.2 5.09 4.49.71.31 1.27.49 1.7.63.71.23 1.36.2 1.87.12.57-.08 1.78-.73 2.03-1.43.25-.7.25-1.3.17-1.43-.07-.12-.27-.2-.57-.35Z" />
        </svg>
      </a>

      <Link className="mobile-bottom-nav__book" href="/booking" aria-label="Book a room at Stanzel Grand Resort">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
        </svg>
        <span>Book a room</span>
      </Link>
    </nav>
  );
}
