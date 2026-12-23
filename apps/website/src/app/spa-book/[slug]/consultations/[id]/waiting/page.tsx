'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import '../../../spa-portal.css';

export default function ConsultationWaitingPage() {
  const params = useParams<{ slug: string; id: string }>();
  const slug = params.slug;
  const id = params.id;
  const [status, setStatus] = useState<'CONNECTING' | 'WAITING' | 'ERROR'>('CONNECTING');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(
          `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/join-token`,
          { method: 'POST' },
        );
        if (!active) return;
        if (res.ok) {
          setStatus('WAITING');
        } else {
          const json = await res.json().catch(() => ({}));
          setStatus('ERROR');
          setErrorMsg(json.error || 'Unable to enter this consultation room right now.');
        }
      } catch {
        if (active) {
          setStatus('ERROR');
          setErrorMsg('Connection issue. Please refresh and try again.');
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [slug, id]);

  return (
    <div className="spa-portal flex min-h-[100dvh] flex-col items-center justify-center p-5">
      <div className="spa-surface spa-rise w-full max-w-md space-y-5 p-7 text-center sm:p-8">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
          {status === 'CONNECTING' ? (
            <span className="spa-spin h-7 w-7 rounded-full border-2 border-[color:var(--brand-line)] border-t-[color:var(--brand-deep)]" />
          ) : status === 'WAITING' ? (
            <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
            </svg>
          ) : (
            <svg className="h-7 w-7 text-[#9e352e]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v4M12 16h.01" />
            </svg>
          )}
        </div>

        <div>
          <span className="spa-eyebrow justify-center text-[color:var(--champagne)]">Private Consultation</span>
          <h1 className="spa-display mt-1.5 text-3xl font-semibold text-[color:var(--ink)]">
            {status === 'CONNECTING'
              ? 'Preparing your room'
              : status === 'WAITING'
                ? 'Your specialist is ready soon'
                : 'Room unavailable'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[color:var(--muted)]">
            {status === 'CONNECTING'
              ? 'Securing your private encrypted session...'
              : status === 'WAITING'
                ? 'You are checked in. Enter the consultation room whenever you are ready to begin chatting or join video.'
                : errorMsg}
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          {status !== 'ERROR' && (
            <Link
              href={`/spa-book/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/room`}
              className="spa-button spa-button-ink w-full"
            >
              Enter consultation room
            </Link>
          )}
          <Link
            href={`/spa-book/${encodeURIComponent(slug)}`}
            className="spa-button spa-button-outline spa-button-sm w-full"
          >
            Back to Spa Portal
          </Link>
        </div>
      </div>
    </div>
  );
}