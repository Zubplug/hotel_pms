'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CalendarPlus, Check, Clock3, ShieldCheck, Sparkles, UserRound, Users, Wifi } from 'lucide-react';
import { goBack } from '@/lib/frontdesk-navigation';

interface ReservationEntryHeaderProps {
  isWalkIn: boolean;
  isReturningGuest?: boolean;
  partyMode?: boolean;
}

export function ReservationEntryHeader({ isWalkIn, isReturningGuest = false, partyMode = false }: ReservationEntryHeaderProps) {
  const router = useRouter();
  const switchMode = (nextPartyMode: boolean) => {
    const params = new URLSearchParams(window.location.search);
    if (nextPartyMode) params.set('mode', 'party');
    else params.delete('mode');
    const query = params.toString();
    router.push(`${window.location.pathname}${query ? `?${query}` : ''}`);
  };
  const title = partyMode
    ? (isWalkIn ? 'Welcome a payer-led walk-in party' : 'Create a payer-led reservation party')
    : isWalkIn
      ? (isReturningGuest ? 'New stay for a returning guest' : 'Welcome a walk-in guest')
      : 'Create a new reservation';
  const description = partyMode
    ? 'Create separate guest reservations and rooms while routing the party stay charges to one lead payer folio.'
    : isWalkIn
      ? 'Move from guest details to a ready room in one smooth desk-side flow.'
      : 'Build a polished, fully traceable stay with live availability and pricing confidence.';

  return (
    <header className="relative overflow-hidden border-b border-white/[0.08] bg-[#09090B] px-5 py-7 text-[#F8F6F0] sm:px-8 sm:py-9 lg:px-10">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#E5C17B]/45 to-transparent" />
      <div className="pointer-events-none absolute -right-24 -top-36 h-[440px] w-[440px] rounded-full bg-[#E5C17B]/[0.09] blur-[95px]" />
      <div className="pointer-events-none absolute bottom-[-150px] left-[34%] h-[300px] w-[300px] rounded-full bg-cyan-400/10 blur-[90px]" />
      <div className="relative mx-auto max-w-[1440px]">
        <div className="mb-7 flex items-center gap-3">
          <button
            onClick={() => goBack(router, '/frontdesk/reservations')}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Back to front desk"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="text-xs font-semibold text-slate-500">Front Desk</span>
          <span className="text-slate-700">/</span>
          <span className="text-xs font-semibold text-[#E5C17B]">{isWalkIn ? 'Walk-In' : 'New Reservation'}</span>
          <span className="ml-auto hidden items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-emerald-300 sm:flex">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" /> Live workspace
          </span>
        </div>

        <div className="flex flex-col gap-8 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.24em] text-[#E5C17B]">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E5C17B]/30 bg-[#E5C17B]/12">
                {isWalkIn ? <Clock3 className="h-3.5 w-3.5" /> : <CalendarPlus className="h-3.5 w-3.5" />}
              </span>
              {isWalkIn ? 'Immediate arrival desk' : 'Reservations command center'}
            </div>
            <h1 className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl lg:text-[42px]">{title}</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-400">{description}</p>
            <div className="mt-5 inline-flex rounded-xl border border-white/10 bg-white/[.04] p-1" role="tablist" aria-label="Reservation entry type">
              <button type="button" role="tab" aria-selected={!partyMode} onClick={() => switchMode(false)} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${!partyMode ? 'bg-[#E5C17B] text-[#09090B]' : 'text-slate-400 hover:text-white'}`}>
                <UserRound className="h-3.5 w-3.5" /> Single reservation
              </button>
              <button type="button" role="tab" aria-selected={partyMode} onClick={() => switchMode(true)} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${partyMode ? 'bg-cyan-300 text-[#07131c]' : 'text-slate-400 hover:text-white'}`}>
                <Users className="h-3.5 w-3.5" /> Payer-led party
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:gap-3">
            <HeaderBadge icon={<UserRound className="h-3.5 w-3.5" />} label={isReturningGuest ? 'Profile linked' : 'Guest first'} />
            <HeaderBadge icon={<ShieldCheck className="h-3.5 w-3.5" />} label="Auditable" />
            <HeaderBadge icon={<Wifi className="h-3.5 w-3.5" />} label="Offline-ready" />
          </div>
        </div>

        <div className="mt-8 grid max-w-3xl grid-cols-3 gap-2 sm:gap-3">
          <ProgressStep label="Guest" active />
          <ProgressStep label="Stay & room" active />
          <ProgressStep label={isWalkIn ? 'Check-in ready' : 'Confirm booking'} />
        </div>
      </div>
    </header>
  );
}

function HeaderBadge({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-2 text-[10px] font-semibold text-slate-300 sm:px-3">
      <span className="text-[#E5C17B]">{icon}</span>{label}
    </span>
  );
}

function ProgressStep({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${active ? 'border-[#E5C17B]/35 bg-[#E5C17B]/12 text-[#F6DFB0]' : 'border-white/[0.08] bg-[#111216] text-zinc-500'}`}>
      <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${active ? 'bg-[#E5C17B] text-[#09090B]' : 'border border-white/15 text-zinc-500'}`}>
        {active ? <Check className="h-3 w-3" /> : <Sparkles className="h-2.5 w-2.5" />}
      </span>
      <span className="truncate">{label}</span>
    </div>
  );
}
