'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Loader2, RefreshCcw, AlertTriangle, Shield,
  CheckCircle2, XCircle, Clock, TrendingUp, Zap,
} from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { NightAuditData } from '@/types/night-audit';
import { AttentionQueue } from '@/components/night-audit/dashboard/attention-queue';
import { ResolutionManager, ResolutionAction } from '@/components/night-audit/resolution-manager';

/* ─────────────────────────────────────────────────────────────────
 * Loading skeleton
 * ───────────────────────────────────────────────────────────────── */
function LoadingSkeleton() {
  return (
    <div className="min-h-full px-4 pb-16 pt-8 sm:px-6 md:px-8 lg:px-10">
      <div className="mx-auto max-w-[1200px] animate-pulse space-y-6">
        {/* header skeleton */}
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-2xl bg-white/[0.04]" />
          <div className="space-y-2">
            <div className="h-3 w-24 rounded-full bg-white/[0.04]" />
            <div className="h-7 w-48 rounded-lg bg-white/[0.06]" />
          </div>
        </div>
        {/* stat strip skeleton */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-white/[0.03]" />
          ))}
        </div>
        {/* filter bar skeleton */}
        <div className="flex gap-3">
          <div className="h-10 flex-1 rounded-xl bg-white/[0.03]" />
          <div className="h-10 w-64 rounded-lg bg-white/[0.03]" />
        </div>
        {/* items skeleton */}
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-16 rounded-2xl bg-white/[0.03]" />
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────
 * Live pulse dot
 * ───────────────────────────────────────────────────────────────── */
function LivePulse({ refreshing }: { refreshing: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="relative flex h-2 w-2">
        <span className={`absolute inline-flex h-full w-full rounded-full ${refreshing ? 'bg-amber-400' : 'bg-emerald-400'} opacity-75 ${refreshing ? 'animate-ping' : 'animate-ping'}`} />
        <span className={`relative inline-flex h-2 w-2 rounded-full ${refreshing ? 'bg-amber-400' : 'bg-emerald-400'}`} />
      </span>
      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
        {refreshing ? 'Refreshing…' : 'Live'}
      </span>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────
 * Main client component
 * ───────────────────────────────────────────────────────────────── */
export function AttentionQueueClient() {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const [data,            setData]            = useState<NightAuditData | null>(null);
  const [loading,         setLoading]         = useState(true);
  const [refreshing,      setRefreshing]      = useState(false);
  const [error,           setError]           = useState<string | null>(null);
  const [resolutionAction, setResolutionAction] = useState<ResolutionAction>(null);
  const requestInFlight = useRef(false);

  const load = useCallback(async (quiet = false) => {
    if (!propertyId || requestInFlight.current) return;
    requestInFlight.current = true;
    quiet ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/v1/night-audit/status?propertyId=${encodeURIComponent(propertyId)}`,
        { cache: 'no-store' }
      );
      const raw = await response.text();
      let payload: { data?: NightAuditData; error?: { message?: string } } | null = null;
      try { payload = raw ? JSON.parse(raw) : null; } catch { /* ignore */ }

      if (!response.ok) {
        throw new Error(
          payload?.error?.message ??
          `Night Audit status request failed (${response.status}${response.statusText ? ` ${response.statusText}` : ''}).`
        );
      }
      if (!payload?.data) {
        const contentType = response.headers.get('content-type') || '';
        throw new Error(
          contentType.includes('text/html')
            ? 'Night Audit status returned an HTML page instead of data. Refresh or sign in again.'
            : 'Night Audit status returned an invalid response. Please refresh.'
        );
      }
      setData(payload.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the attention queue');
    } finally {
      setLoading(false);
      setRefreshing(false);
      requestInFlight.current = false;
    }
  }, [propertyId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!propertyId) return;
    const timer = window.setInterval(() => { void load(true); }, 30_000);
    return () => window.clearInterval(timer);
  }, [propertyId, load]);

  const handleResolutionSuccess = () => {
    setResolutionAction(null);
    void load(true);
  };

  if (propertyLoading || loading) return <LoadingSkeleton />;

  /* ── Error state ── */
  if (!data) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-6 px-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-400/20 bg-rose-400/[0.06]"
          style={{ boxShadow: '0 0 40px -12px rgba(244,63,94,0.3)' }}>
          <AlertTriangle className="h-7 w-7 text-rose-400" />
        </div>
        <div>
          <p className="text-base font-semibold text-rose-300">Failed to load</p>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500">{error || 'No attention data available.'}</p>
        </div>
        <button onClick={() => void load()}
          className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-slate-300 transition-all hover:bg-white/[0.07] hover:text-white">
          <RefreshCcw className="h-4 w-4" /> Try again
        </button>
      </div>
    );
  }

  /* ── Summary counts for header chips ── */
  const auditReady = !data.system.openPosSessions?.length && !data.system.openFrontdeskSessions?.length;

  return (
    <div className="min-h-full px-4 pb-20 pt-8 sm:px-6 md:px-8 lg:px-10">
      <div className="mx-auto max-w-[1200px] space-y-8">

        {/* ── Page header ──────────────────────────────────── */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Link
              href="/night-audit"
              className="mb-4 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 text-[11px] font-semibold text-slate-500 transition-all hover:border-white/[0.1] hover:bg-white/[0.05] hover:text-slate-200"
            >
              <ArrowLeft className="h-3 w-3" /> Night Audit Overview
            </Link>

            <div className="flex items-center gap-4">
              {/* Icon */}
              <div
                className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
                style={{
                  background:  'linear-gradient(135deg, rgba(244,63,94,0.15), rgba(139,92,246,0.10))',
                  border:      '1px solid rgba(244,63,94,0.25)',
                  boxShadow:   '0 0 32px -8px rgba(244,63,94,0.35)',
                }}
              >
                <Shield className="h-6 w-6 text-rose-300" />
                {/* corner pulse */}
                <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5">
                  <span className={`absolute inline-flex h-full w-full rounded-full ${auditReady ? 'bg-emerald-400' : 'bg-rose-400'} opacity-75 animate-ping`} />
                  <span className={`relative inline-flex h-3.5 w-3.5 rounded-full ${auditReady ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                </span>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-rose-400/60">
                  Night Audit · Controls
                </p>
                <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-white">
                  Attention Queue
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  {data.property.name}
                </p>
              </div>
            </div>
          </div>

          {/* Right controls */}
          <div className="flex flex-col items-end gap-3">
            <button
              onClick={() => void load(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-slate-300 transition-all hover:bg-white/[0.07] hover:text-white disabled:opacity-50"
            >
              <RefreshCcw className={refreshing ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
              Refresh
            </button>
            <LivePulse refreshing={refreshing} />

            {/* Audit-ready chip */}
            <div
              className="flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold"
              style={
                auditReady
                  ? { borderColor: 'rgba(16,185,129,0.25)', background: 'rgba(16,185,129,0.08)', color: '#6ee7b7' }
                  : { borderColor: 'rgba(244,63,94,0.20)',  background: 'rgba(244,63,94,0.07)',  color: '#fda4af' }
              }
            >
              {auditReady
                ? <><CheckCircle2 className="h-3.5 w-3.5" /> Audit ready to close</>
                : <><XCircle       className="h-3.5 w-3.5" /> Audit not ready</>}
            </div>
          </div>
        </div>

        {/* ── Inline error banner ───────────────────────────── */}
        {error && (
          <div
            className="flex items-start gap-3 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4"
            style={{ boxShadow: '0 0 24px -8px rgba(244,63,94,0.2)' }}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <p className="text-sm text-rose-300">{error}</p>
          </div>
        )}

        {/* ── Attention queue ───────────────────────────────── */}
        <AttentionQueue
          data={data}
          onResolveItem={(action, item) => setResolutionAction({ type: action as any, item })}
        />
      </div>

      {/* Resolution modal */}
      <ResolutionManager
        action={resolutionAction}
        onClose={() => setResolutionAction(null)}
        onSuccess={handleResolutionSuccess}
      />
    </div>
  );
}
