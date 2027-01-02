'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, ShieldAlert, Sparkles, Star, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  formatDateShort,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type ClientDetail = {
  clientKey: string;
  name: string;
  customerType: string;
  phone: string | null;
  email: string | null;
  vipLevel: string | null;
  preferences: unknown;
  visitCount: number;
  completedCount: number;
  allergies: Array<{ id: string; label: string; value: string | null }>;
  aftercareHistory: Array<{ id: string; text: string; recordedAt: string }>;
  notes: Array<{ id: string; label: string; text: string; recordedAt: string }>;
  history: Array<{
    appointmentId: string;
    appointmentNumber: string;
    status: string;
    scheduledStart: string;
    rating: { rating: number; review: string | null; tags: string[] } | null;
    items: Array<{
      id: string;
      serviceName: string;
      category: string | null;
      durationMinutes: number;
      roomName: string | null;
      sessionId: string | null;
      sessionStatus: string | null;
    }>;
  }>;
};

export default function SpaTherapistClientProfilePage() {
  const params = useParams<{ clientKey: string }>();
  const clientKey = params?.clientKey;
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useSpaPageLoading(loading && !client);

  const loadClient = useCallback(async (silent = false) => {
    if (!clientKey) return;
    const cacheKey = `spa_therapist_client_${clientKey}`;
    const cached = !silent ? getSpaViewCache<ClientDetail>(cacheKey) : null;
    if (cached) {
      setClient(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch(`/api/v1/spa/therapist/clients/${encodeURIComponent(clientKey)}`, {
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) setError(body?.error || 'Client profile unavailable.');
      } else {
        const next = body.client as ClientDetail;
        setClient(next);
        setSpaViewCache(cacheKey, next);
      }
    } catch {
      if (!silent && !cached) setError('Network error while loading client profile.');
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [clientKey]);

  useEffect(() => {
    void loadClient();
  }, [loadClient]);

  if (loading && !client) {
    return (
      <div className="mx-auto max-w-5xl">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  if (error || !client) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-300" />
        <p className="mt-2 text-sm text-rose-200">{error || 'Client not found.'}</p>
        <Link href="/spa/therapist/clients" className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Clients
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <Link href="/spa/therapist/clients" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to My Clients
      </Link>

      <section className="rounded-2xl border border-white/[0.08] bg-[#0c1624] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-[#e8b4bf]" />
              <h1 className="text-2xl font-bold text-white">{client.name}</h1>
              {client.vipLevel && (
                <span className="rounded-full border border-[#d4a853]/35 bg-[#d4a853]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#f0d28d]">
                  VIP · {client.vipLevel}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {[client.phone, client.email, client.customerType.replace(/_/g, ' ')].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#08111e] px-4 py-2 text-right text-xs">
            <p className="font-bold text-white">{client.visitCount} Visits</p>
            <p className="text-slate-400">{client.completedCount} Completed</p>
          </div>
        </div>
      </section>

      {client.allergies.length > 0 && (
        <section className="rounded-2xl border border-rose-400/35 bg-rose-500/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-rose-200">
            <ShieldAlert className="h-4 w-4 text-rose-300" /> Allergies &amp; Contraindications
          </h2>
          <div className="mt-2 flex flex-wrap gap-2 text-xs text-rose-100">
            {client.allergies.map((a) => (
              <span key={a.id} className="rounded-lg border border-rose-400/20 bg-black/20 px-2.5 py-1">
                <strong>{a.label}:</strong> {a.value || 'Noted'}
              </span>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles className="h-4 w-4 text-[#e8b4bf]" /> Treatment History
          </h2>
          {client.history.map((h) => (
            <div key={h.appointmentId} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/spa/therapist/appointments/${h.appointmentId}`} className="font-mono font-semibold text-[#e2aeb9] hover:underline">
                  {h.appointmentNumber}
                </Link>
                <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold', therapistStatusBadge(h.status))}>
                  {therapistStatusLabel(h.status)}
                </span>
              </div>
              <p className="mt-1 text-slate-400">{formatDateShort(h.scheduledStart)}</p>
              <ul className="mt-2 space-y-1">
                {h.items.map((it) => (
                  <li key={it.id} className="text-slate-200">
                    {it.serviceName} ({it.durationMinutes} min){it.roomName ? ` · ${it.roomName}` : ''}
                  </li>
                ))}
              </ul>
              {h.rating && (
                <div className="mt-2 flex items-center gap-1.5 text-amber-300">
                  <Star className="h-3.5 w-3.5 fill-amber-300" /> {h.rating.rating}/5
                  {h.rating.review && <span className="text-slate-400">— {h.rating.review}</span>}
                </div>
              )}
            </div>
          ))}
        </section>

        <div className="space-y-5">
          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="text-sm font-semibold text-white">Aftercare History</h2>
            {client.aftercareHistory.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">No aftercare records yet.</p>
            ) : (
              <div className="mt-3 space-y-2 text-xs">
                {client.aftercareHistory.map((a) => (
                  <div key={a.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                    <p className="text-slate-200">{a.text}</p>
                    <p className="mt-1 text-[10px] text-slate-500">{formatDateShort(a.recordedAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="text-sm font-semibold text-white">Authorized Notes</h2>
            {client.notes.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">No practitioner notes saved yet.</p>
            ) : (
              <div className="mt-3 space-y-2 text-xs">
                {client.notes.map((n) => (
                  <div key={n.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                    <p className="text-[10px] font-semibold uppercase text-slate-500">{n.label}</p>
                    <p className="mt-1 text-slate-200">{n.text}</p>
                    <p className="mt-1 text-[10px] text-slate-500">{formatDateShort(n.recordedAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
