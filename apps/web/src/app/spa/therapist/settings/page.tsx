'use client';

import React, { useEffect, useState } from 'react';
import { Bell, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { cn } from '@/lib/utils';
import { MobilePayoutSettingsCard } from '@/components/spa/therapist/MobilePayoutSettingsCard';
import { TherapistPhotosCard } from '@/components/spa/therapist/TherapistPhotosCard';
import { TherapistServicesCard } from '@/components/spa/therapist/TherapistServicesCard';

const PREF_KEY = 'lodgecore_therapist_ui_prefs_v1';

export default function SpaTherapistSettingsPage() {
  const { isOnline, isDesktopMode } = useLodgeCoreProvider();
  const [soundAlerts, setSoundAlerts] = useState(true);
  const [compactCards, setCompactCards] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.soundAlerts === 'boolean') setSoundAlerts(parsed.soundAlerts);
        if (typeof parsed.compactCards === 'boolean') setCompactCards(parsed.compactCards);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function updatePref(next: { soundAlerts: boolean; compactCards: boolean }) {
    setSoundAlerts(next.soundAlerts);
    setCompactCards(next.compactCards);
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">Preferences</p>
        <h1 className="mt-1 text-2xl font-bold text-white">Settings</h1>
        <p className="mt-1 text-sm text-slate-400">Personal workspace display preferences and sync status.</p>
      </header>

      <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          {isOnline ? <Wifi className="h-4 w-4 text-emerald-400" /> : <WifiOff className="h-4 w-4 text-amber-400" />}
          Connectivity &amp; Synchronization
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className={cn('rounded-xl border p-3.5', isOnline ? 'border-emerald-400/25 bg-emerald-500/[0.07] text-emerald-200' : 'border-amber-400/25 bg-amber-500/[0.07] text-amber-200')}>
            <p className="font-semibold">Network Status</p>
            <p className="mt-1">{isOnline ? 'Connected — changes confirm immediately with server.' : 'Offline — actions require reconnection to confirm with server.'}</p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 text-slate-300">
            <p className="font-semibold text-white">Environment</p>
            <p className="mt-1">{isDesktopMode ? 'Desktop Shell (uses existing LodgeCore sync engine)' : 'Web Application (live server session)'}</p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 space-y-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Bell className="h-4 w-4 text-[#d4a853]" /> Workspace Preferences
        </h2>
        <label className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5 text-xs">
          <div>
            <p className="font-semibold text-white">Appointment Alert Chime</p>
            <p className="text-slate-400">Play a gentle chime when a new client arrives or is assigned.</p>
          </div>
          <input
            type="checkbox"
            checked={soundAlerts}
            onChange={(e) => updatePref({ soundAlerts: e.target.checked, compactCards })}
            className="h-4 w-4 accent-[#d894a3]"
          />
        </label>
        <label className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5 text-xs">
          <div>
            <p className="font-semibold text-white">Compact Schedule Cards</p>
            <p className="text-slate-400">Show more appointments on screen with reduced vertical spacing.</p>
          </div>
          <input
            type="checkbox"
            checked={compactCards}
            onChange={(e) => updatePref({ soundAlerts, compactCards: e.target.checked })}
            className="h-4 w-4 accent-[#d894a3]"
          />
        </label>
      </section>

      <TherapistPhotosCard />

      <TherapistServicesCard />

      <MobilePayoutSettingsCard />

      <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 text-xs text-slate-400">
        <p className="flex items-center gap-2 font-semibold text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-400" /> Access &amp; Privacy Boundaries
        </p>
        <p className="mt-2 leading-relaxed">
          Commission rates, role permissions, consultation opt-in status, and branch assignments are managed strictly by your Spa Manager. For account security or access updates, contact management.
        </p>
      </section>
    </div>
  );
}
