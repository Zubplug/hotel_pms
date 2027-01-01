'use client';

import React, { useEffect, useState } from 'react';
import { MapPin, Navigation, Phone, ShieldCheck, AlertTriangle, CheckCircle2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { SpaConfirmModal } from '@/components/spa/admin/SpaConfirmModal';

type DispatchInfo = {
  appointmentId: string;
  appointmentNumber: string;
  operatingMode: 'IN_SPA_ONLY' | 'HYBRID' | 'MOBILE_ONLY';
  deliveryMode: string;
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: string | null;
  mapsUrl: string | null;
  emergencyDispatchContact: string | null;
  dispatch: {
    stage: 'SCHEDULED' | 'EN_ROUTE' | 'ARRIVED';
    zoneName?: string | null;
    landmark?: string | null;
    travelBufferMinutes?: number;
    enRouteAt?: string | null;
    arrivedAt?: string | null;
    pinRequired: boolean;
    pinVerified: boolean;
    emergencyDispatchContact?: string | null;
  } | null;
};

export function MobileDispatchCard({ appointmentId }: { appointmentId: string }) {
  const [info, setInfo] = useState<DispatchInfo | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [sosConfirmOpen, setSosConfirmOpen] = useState(false);

  async function load() {
    const res = await fetch(`/api/v1/spa/therapist/appointments/${appointmentId}/dispatch`, {
      cache: 'no-store',
    });
    if (!res.ok) return;
    const json = (await res.json()) as DispatchInfo;
    setInfo(json);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentId]);

  if (!info) return null;
  if (info.operatingMode !== 'MOBILE_ONLY' && info.deliveryMode === 'IN_SPA' && !info.dispatch) {
    return null;
  }

  const stage = info.dispatch?.stage ?? 'SCHEDULED';
  const pinRequired = Boolean(info.dispatch?.pinRequired);

  async function trigger(action: 'EN_ROUTE' | 'ARRIVED') {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/spa/therapist/appointments/${appointmentId}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'ARRIVED' && pinRequired ? { arrivalPin: pin.trim() } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Could not update dispatch status');
        return;
      }
      toast.success(action === 'EN_ROUTE' ? 'Marked En Route' : 'Arrival confirmed');
      setPin('');
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-cyan-500/25 bg-[#0a1626] p-4 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Truck className="h-4 w-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-white">Mobile Dispatch</h3>
          {info.dispatch?.zoneName && (
            <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
              {info.dispatch.zoneName}
            </span>
          )}
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            stage === 'ARRIVED'
              ? 'bg-emerald-500/20 text-emerald-300'
              : stage === 'EN_ROUTE'
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-slate-700 text-slate-200'
          }`}
        >
          {stage.replace('_', ' ')}
        </span>
      </div>

      <div className="space-y-1.5 text-xs text-slate-300">
        {info.deliveryAddress && (
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <div>
              <div className="font-medium text-white">{info.deliveryAddress}</div>
              {info.dispatch?.landmark && (
                <div className="text-[11px] text-slate-400">Landmark: {info.dispatch.landmark}</div>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {info.customerPhone && (
            <a
              href={`tel:${info.customerPhone}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/10"
            >
              <Phone className="h-3.5 w-3.5 text-emerald-400" />
              {info.customerPhone}
            </a>
          )}
          {info.mapsUrl && (
            <a
              href={info.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20"
            >
              <Navigation className="h-3.5 w-3.5" />
              Open in Maps
            </a>
          )}
        </div>
      </div>

      {stage === 'SCHEDULED' && (
        <button
          type="button"
          disabled={busy}
          onClick={() => trigger('EN_ROUTE')}
          className="h-10 w-full rounded-xl bg-amber-500 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
        >
          {busy ? 'Updating...' : 'Mark En Route to Client'}
        </button>
      )}

      {stage === 'EN_ROUTE' && (
        <div className="space-y-2">
          {pinRequired && (
            <label className="block">
              <span className="mb-1 flex items-center gap-1 text-[11px] font-medium text-amber-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                Enter 6-digit Customer Arrival PIN
              </span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="e.g. 482913"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="h-10 w-full rounded-xl border border-amber-400/40 bg-[#07101c] px-3 text-sm tracking-[0.25em] text-white outline-none focus:border-cyan-400"
              />
            </label>
          )}
          <button
            type="button"
            disabled={busy || (pinRequired && pin.length !== 6)}
            onClick={() => trigger('ARRIVED')}
            className="h-10 w-full rounded-xl bg-emerald-500 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy ? 'Verifying...' : pinRequired ? 'Verify PIN & Mark Arrived' : 'Mark Arrived at Client'}
          </button>
        </div>
      )}

      {stage === 'ARRIVED' && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            Arrived{info.dispatch?.pinVerified ? ' · Arrival PIN verified' : ''}. You can now start treatment.
          </span>
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-rose-500/25 bg-rose-500/5 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] text-rose-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span>
              {info.emergencyDispatchContact ? (
                <>
                  Emergency dispatch: <strong>{info.emergencyDispatchContact}</strong>
                </>
              ) : (
                'Safety check-in & SOS dispatch alert'
              )}
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setSosConfirmOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            <AlertTriangle className="h-3 w-3" /> 1-Tap SOS
          </button>
        </div>
        {info.emergencyDispatchContact && (
          <div className="flex flex-wrap gap-2">
            <a
              href={`tel:${info.emergencyDispatchContact.replace(/[^\d+]/g, '')}`}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/20"
            >
              <Phone className="h-3 w-3" /> Call Dispatch
            </a>
            <a
              href={`https://wa.me/${info.emergencyDispatchContact.replace(/\D/g, '')}?text=${encodeURIComponent(
                `SAFETY CHECK-IN (${info.appointmentNumber}) — Address: ${info.deliveryAddress || 'N/A'}`,
              )}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/20"
            >
              WhatsApp Dispatch
            </a>
          </div>
        )}
      </div>

      <SpaConfirmModal
        open={sosConfirmOpen}
        onOpenChange={setSosConfirmOpen}
        tone="danger"
        eyebrow="Emergency Safety Alert"
        title="Send urgent SOS alert to dispatch?"
        description={
          <span>
            This immediately alerts the dispatch team for appointment{' '}
            <strong className="text-white">{info.appointmentNumber}</strong>. Your current GPS location (if permitted
            by your device) will be attached.
          </span>
        }
        confirmLabel="Send SOS Alert"
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            let latitude: number | null = null;
            let longitude: number | null = null;
            let accuracyMeters: number | null = null;
            if (typeof navigator !== 'undefined' && navigator.geolocation) {
              await new Promise<void>((resolve) => {
                navigator.geolocation.getCurrentPosition(
                  (pos) => {
                    latitude = pos.coords.latitude;
                    longitude = pos.coords.longitude;
                    accuracyMeters = Math.round(pos.coords.accuracy);
                    resolve();
                  },
                  () => resolve(),
                  { timeout: 3500, enableHighAccuracy: true },
                );
              });
            }
            const res = await fetch('/api/v1/spa/therapist/sos', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                appointmentId: info.appointmentId,
                appointmentNumber: info.appointmentNumber,
                address: info.deliveryAddress,
                latitude,
                longitude,
                accuracyMeters,
              }),
            });
            if (!res.ok) throw new Error('Unable to send SOS alert');
            toast.error(
              latitude != null
                ? 'SOS alert with GPS location sent to dispatch team!'
                : 'SOS alert logged & sent to dispatch team!',
              { duration: 6000 },
            );
            setSosConfirmOpen(false);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Unable to send SOS alert');
          } finally {
            setBusy(false);
          }
        }}
      />
    </section>
  );
}
