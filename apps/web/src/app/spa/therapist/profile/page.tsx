'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Award, Clock, MapPin, Save, Sparkles, UserCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { DAY_NAMES } from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const PROFILE_CACHE_KEY = 'spa_therapist_profile';

type ProfilePayload = {
  linked: boolean;
  canAccessConsultations?: boolean;
  profile: {
    id: string;
    displayName: string;
    email: string | null;
    phone: string | null;
    bio: string | null;
    specialties: string[];
    languages: string[];
    acceptingWalkIns: boolean;
    isConsultant: boolean;
    consultationChannels: string[];
    consultantRatingAvg: number | null;
    consultantRatingCount: number;
    locationName: string | null;
  } | null;
  qualifiedServices: Array<{ id: string; name: string; durationMinutes: number; category: string | null }>;
  workingHours: Array<{ id: string; dayOfWeek: number; startTime: string; endTime: string; isWorking: boolean }>;
};

export default function SpaTherapistProfilePage() {
  const [data, setData] = useState<ProfilePayload | null>(null);
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [languagesText, setLanguagesText] = useState('');
  const [acceptingWalkIns, setAcceptingWalkIns] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useSpaPageLoading(loading && !data);

  const applyProfile = useCallback((body: ProfilePayload) => {
    setData(body);
    setPhone(body.profile?.phone || '');
    setBio(body.profile?.bio || '');
    setLanguagesText((body.profile?.languages || []).join(', '));
    setAcceptingWalkIns(body.profile?.acceptingWalkIns ?? true);
  }, []);

  const load = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<ProfilePayload>(PROFILE_CACHE_KEY) : null;
    if (cached) {
      applyProfile(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const res = await fetch('/api/v1/spa/therapist/profile', { cache: 'no-store' });
      const body = (await res.json().catch(() => ({}))) as ProfilePayload;
      if (res.ok) {
        applyProfile(body);
        setSpaViewCache(PROFILE_CACHE_KEY, body);
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [applyProfile]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const languages = languagesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/v1/spa/therapist/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: phone.trim() || null,
          bio: bio.trim() || null,
          languages,
          acceptingWalkIns,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) toast.error(body?.error || 'Could not update profile.');
      else {
        toast.success('Profile updated.');
        await load(true);
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-5xl">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  if (!data?.linked || !data.profile) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-amber-400/25 bg-amber-500/10 p-6 text-sm text-amber-100">
        No active <code className="rounded bg-black/20 px-1">SpaTherapist</code> profile is linked to your account yet.
      </div>
    );
  }

  const p = data.profile;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">Practitioner Record</p>
        <h1 className="mt-1 text-2xl font-bold text-white">My Profile</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-400">
          <MapPin className="h-3.5 w-3.5" /> {p.locationName || 'Assigned Branch'}
          {p.isConsultant && <span className="ml-2 rounded-full border border-teal-400/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-200">Consultant</span>}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <form onSubmit={saveProfile} className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <UserCircle2 className="h-4 w-4 text-[#e8b4bf]" /> Personal Details
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="text-slate-400">Display Name (managed by Admin)</span>
              <input value={p.displayName} disabled className="mt-1 w-full rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-sm text-slate-400" />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Email (managed by Admin)</span>
              <input value={p.email || ''} disabled className="mt-1 w-full rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-sm text-slate-400" />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-300">Phone</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white" />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-300">Languages (comma-separated)</span>
              <input value={languagesText} onChange={(e) => setLanguagesText(e.target.value)} placeholder="English, Yoruba" className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white" />
            </label>
          </div>
          <label className="block text-xs">
            <span className="font-medium text-slate-300">Bio</span>
            <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white" />
          </label>
          <label className="flex items-center gap-2.5 text-xs text-slate-200">
            <input type="checkbox" checked={acceptingWalkIns} onChange={(e) => setAcceptingWalkIns(e.target.checked)} className="h-4 w-4 rounded accent-[#d894a3]" />
            Currently accepting walk-in assignments
          </label>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-60">
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </form>

        <div className="space-y-5">
          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Award className="h-4 w-4 text-[#d4a853]" /> Specialties
            </h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {p.specialties.length === 0 ? (
                <p className="text-xs text-slate-400">No specialties assigned.</p>
              ) : (
                p.specialties.map((s) => (
                  <span key={s} className="rounded-full border border-[#d894a3]/25 bg-[#d894a3]/10 px-2.5 py-1 text-[11px] font-medium text-[#f2c8d1]">
                    {s}
                  </span>
                ))
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-teal-300" /> Qualified Services
            </h2>
            {data.qualifiedServices.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">No services explicitly mapped yet.</p>
            ) : (
              <ul className="mt-3 space-y-1.5 text-xs">
                {data.qualifiedServices.map((q) => (
                  <li key={q.id} className="flex items-center justify-between rounded-lg bg-[#08111e] px-3 py-2 text-slate-200">
                    <span className="truncate">{q.name}</span>
                    <span className="shrink-0 text-slate-500">{q.durationMinutes}m</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Clock className="h-4 w-4 text-emerald-300" /> Working Hours
            </h2>
            <div className="mt-3 space-y-1 text-xs">
              {data.workingHours.map((w) => (
                <div key={w.id} className={cn('flex justify-between rounded-lg px-2.5 py-1.5', w.isWorking ? 'bg-emerald-500/[0.06] text-emerald-100' : 'text-slate-500')}>
                  <span>{DAY_NAMES[w.dayOfWeek]}</span>
                  <span>{w.isWorking ? `${w.startTime}–${w.endTime}` : 'Off'}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
