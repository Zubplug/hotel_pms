'use client';

import React from 'react';
import { Ban, Clock3, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';

export type WorkspaceBlockKind = 'license_expired' | 'license_revoked' | 'property_suspended';

export function WorkspaceAccessBlockedScreen({
  kind,
  workspaceLabel,
  propertyName,
  reason,
  suspendedAt,
  expiresAt,
  isOffline = false,
  onRetry,
  onSignOut,
}: {
  kind: WorkspaceBlockKind;
  workspaceLabel?: string;
  propertyName?: string | null;
  reason?: string | null;
  suspendedAt?: string | null;
  expiresAt?: string | null;
  isOffline?: boolean;
  onRetry?: () => void;
  onSignOut?: () => void;
}) {
  const isSuspended = kind === 'property_suspended';
  const isRevoked = kind === 'license_revoked';

  const Icon = isSuspended ? Ban : isRevoked ? ShieldAlert : Clock3;
  const accentWrap = isSuspended || isRevoked
    ? 'border-rose-400/30 bg-rose-500/10 text-rose-300'
    : 'border-amber-400/30 bg-amber-500/10 text-amber-300';
  const eyebrowColor = isSuspended || isRevoked ? 'text-rose-300/80' : 'text-amber-300/80';

  const eyebrow = isSuspended
    ? 'Property suspended'
    : isRevoked
      ? 'License revoked'
      : 'Subscription expired';

  const title = isSuspended
    ? `${propertyName ? `${propertyName} is` : 'This property is'} currently suspended`
    : isRevoked
      ? 'Desktop license has been revoked'
      : `Your ${workspaceLabel || 'LodgeCore'} subscription has expired`;

  const description = isSuspended
    ? `Access to ${workspaceLabel || 'this workspace'} has been temporarily paused by LodgeCore HQ. Your data is safe and remains protected.`
    : isRevoked
      ? 'This terminal license has been revoked. Please contact LodgeCore support before continuing operations.'
      : isOffline
        ? `This offline desktop subscription has expired. Connect to the internet once renewed to synchronize and restore ${workspaceLabel || 'access'}.`
        : `Access to ${workspaceLabel || 'this console'} is paused because your subscription is no longer active. Renew to continue operations.`;

  const dateLabel = isSuspended
    ? suspendedAt
      ? `Suspended on ${new Date(suspendedAt).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
      : null
    : expiresAt
      ? `License ended on ${new Date(expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`
      : null;

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#060b16] px-6 py-12 text-center text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.14) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at center, black 40%, transparent 85%)',
        }}
      />

      <div className="relative z-10 w-full max-w-lg rounded-3xl border border-white/[0.1] bg-[#0b1526]/90 p-8 shadow-[0_30px_90px_rgba(0,0,0,0.6)] backdrop-blur-xl sm:p-10">
        <div className={`mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border ${accentWrap}`}>
          <Icon className="h-8 w-8" />
        </div>

        <p className={`text-[11px] font-bold uppercase tracking-[0.22em] ${eyebrowColor}`}>
          {eyebrow}
        </p>
        <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-400">
          {description}
        </p>

        {isSuspended && reason && (
          <div className="mt-5 rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] p-4 text-left">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-rose-300">
              Reason from HQ
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-rose-100">
              {reason}
            </p>
          </div>
        )}

        {dateLabel && (
          <p className="mt-4 text-xs text-slate-500">
            {dateLabel}
          </p>
        )}

        <div className="mt-6 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-left text-xs text-slate-300">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Need help restoring access?
          </p>
          <p className="mt-2">
            Email:{' '}
            <a href="mailto:support@lodgecore.com" className="font-semibold text-teal-300 hover:underline">
              support@lodgecore.com
            </a>
          </p>
          <p className="mt-1">
            Portal:{' '}
            <a href="https://lodgecore.zubplug.com.ng" target="_blank" rel="noreferrer" className="font-semibold text-teal-300 hover:underline">
              lodgecore.zubplug.com.ng
            </a>
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 rounded-xl border border-teal-400/30 bg-teal-500/15 px-4 py-2.5 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/25"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {isOffline ? 'Sync & Check Again' : 'Check Status'}
            </button>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
