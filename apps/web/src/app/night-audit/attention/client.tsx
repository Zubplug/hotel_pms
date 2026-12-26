'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, RefreshCcw, AlertTriangle, Shield,
  CheckCircle2, XCircle,
} from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { NightAuditData } from '@/types/night-audit';
import { AttentionQueue } from '@/components/night-audit/dashboard/attention-queue';
import { ResolutionManager, ResolutionAction } from '@/components/night-audit/resolution-manager';

function LoadingSkeleton() {
  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1280px] animate-pulse space-y-5">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-slate-200" />
          <div className="space-y-2">
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="h-6 w-48 rounded bg-slate-200" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[...Array(4)].map((_, i) => <div key={i} className="h-24 rounded-2xl bg-slate-200/80" />)}
        </div>
        <div className="flex gap-3">
          <div className="h-10 flex-1 rounded-xl bg-slate-200/80" />
          <div className="h-10 w-64 rounded-xl bg-slate-200/80" />
        </div>
        {[...Array(5)].map((_, i) => <div key={i} className="h-16 rounded-2xl bg-slate-200/80" />)}
      </div>
    </div>
  );
}

export function AttentionQueueClient() {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const [data, setData] = useState<NightAuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  if (!data) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-5 bg-[#f6f7f9] px-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <div>
          <p className="text-base font-semibold text-slate-900">Failed to load</p>
          <p className="mt-1 max-w-sm text-sm text-slate-500">{error || 'No attention data available.'}</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
        >
          <RefreshCcw className="h-4 w-4" /> Try again
        </button>
      </div>
    );
  }

  const auditReady = !data.system.openPosSessions?.length && !data.system.openFrontdeskSessions?.length;

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1280px] space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Link
              href="/night-audit"
              className="mb-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-xs transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Night Audit Overview
            </Link>

            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  Night Audit · Controls
                </p>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                  Attention Queue
                </h1>
                <p className="mt-0.5 text-sm text-slate-500">{data.property.name}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:flex-col sm:items-end">
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCcw className={refreshing ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>

            <div
              className={
                auditReady
                  ? 'inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700'
                  : 'inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700'
              }
            >
              {auditReady
                ? <><CheckCircle2 className="h-3.5 w-3.5" /> Operational shifts clear</>
                : <><XCircle className="h-3.5 w-3.5" /> Open shifts remain</>}
            </div>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <p className="text-sm text-rose-800">{error}</p>
          </div>
        )}

        <AttentionQueue
          data={data}
          onResolveItem={(action, item) => setResolutionAction({ type: action as any, item })}
        />
      </div>

      <ResolutionManager
        action={resolutionAction}
        onClose={() => setResolutionAction(null)}
        onSuccess={handleResolutionSuccess}
      />
    </div>
  );
}
