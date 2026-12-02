'use client';

import React, { Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Loader2, ArrowLeft, UserRound, BedDouble, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FrontDeskReservationDetail } from '@/components/frontdesk/FrontDeskReservationDetail';
import { goBack } from '@/lib/frontdesk-navigation';
import { formatRoomNumber } from '@/lib/format-room';

function ReservationDetailContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const router = useRouter();

  const { data: res, isLoading, error } = useQuery({
    queryKey: ['reservation', id],
    queryFn: async () => {
      if (!id) throw new Error("No ID");
      return provider.reservations.get(id);
    },
    enabled: !!id,
    refetchInterval: 3000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const reservation = res?.data || res;

  if (!id || id === 'undefined') {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] p-6 sm:p-10">
        <div className="max-w-3xl mx-auto mt-8 space-y-5">
          <div className="bg-rose-500/10 text-rose-200 p-6 rounded-2xl border border-rose-400/25 font-medium">
            Reservation could not be loaded. Missing or invalid reservation ID.
          </div>
          <Button className="rounded-xl h-11 px-5 border border-white/[0.1] bg-[#14161D] text-zinc-200 hover:bg-[#191C26] hover:text-[#F8F6F0]" onClick={() => goBack(router, '/frontdesk/reservations')}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Back to Search
          </Button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#E5C17B]" />
      </div>
    );
  }

  if (error || !reservation || reservation.error) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] p-6 sm:p-10">
        <div className="max-w-3xl mx-auto mt-8 space-y-5">
          <div className="bg-rose-500/10 text-rose-200 p-6 rounded-2xl border border-rose-400/25 font-medium">
            Reservation not found or an error occurred.
          </div>
          <Button className="rounded-xl h-11 px-5 border border-white/[0.1] bg-[#14161D] text-zinc-200 hover:bg-[#191C26] hover:text-[#F8F6F0]" onClick={() => goBack(router, '/frontdesk/reservations')}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Back to Search
          </Button>
        </div>
      </div>
    );
  }

  if (String(reservation.status || '').toUpperCase() === 'EXPIRED') {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] p-6 sm:p-10">
        <div className="max-w-3xl mx-auto mt-8 space-y-5">
          <div className="bg-[#111216] text-zinc-300 p-6 rounded-2xl border border-white/[0.08] font-medium">
            This reservation is no longer available in Front Desk.
          </div>
          <Button className="rounded-xl h-11 px-5 border border-white/[0.1] bg-[#14161D] text-zinc-200 hover:bg-[#191C26] hover:text-[#F8F6F0]" onClick={() => goBack(router, '/frontdesk/reservations')}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Back to Search
          </Button>
        </div>
      </div>
    );
  }

  if (propertyId && reservation.propertyId && reservation.propertyId !== propertyId) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] p-6 sm:p-10">
        <div className="max-w-3xl mx-auto mt-8">
          <div className="bg-amber-500/10 text-amber-200 p-6 rounded-2xl border border-amber-400/25 font-medium">
            This reservation belongs to another property. Please switch your active property.
          </div>
        </div>
      </div>
    );
  }

  const guestName = reservation.primaryGuest ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}` : 'Guest profile';
  const room = reservation.reservationRooms?.[0]?.room;
  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] pb-24">
      <div className="relative overflow-hidden bg-[#09090B] border-b border-white/[0.08] px-5 py-7 text-[#F8F6F0] sm:px-8 lg:px-10">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#E5C17B]/45 to-transparent" />
        <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-[#E5C17B]/[0.1] blur-[90px]" />
        <div className="relative mx-auto max-w-[1440px]">
          <div className="mb-6 flex items-center gap-3">
            <button type="button" onClick={() => goBack(router, '/frontdesk/reservations')} className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-[#14161D] text-zinc-300 hover:bg-[#191C26] hover:text-[#F8F6F0]" aria-label="Back to previous screen">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-semibold text-zinc-500">Front Desk</span>
            <span className="text-zinc-700">/</span>
            <span className="text-xs font-semibold text-[#E5C17B]">Guest profile</span>
            <span className="ml-auto flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.2em] text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Secure folio
            </span>
          </div>
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E5C17B]/35 bg-[#E5C17B]/12 text-lg font-bold text-[#F3DDA8] shrink-0">
                <UserRound className="h-6 w-6" />
              </div>
              <div>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-[.22em] text-[#E5C17B]">Reservation cockpit</p>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{guestName}</h1>
                <p className="mt-1 text-sm font-mono text-zinc-400">Confirmation {reservation.confirmationNumber || reservation.id.slice(0, 8).toUpperCase()}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200">
                {reservation.status?.replace(/_/g, ' ')}
              </span>
              {room && (
                <span className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200">
                  <BedDouble className="h-3.5 w-3.5 text-cyan-300" /> Room {formatRoomNumber(room.number)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8">
        <FrontDeskReservationDetail reservation={reservation} darkMode />
      </div>
    </div>
  );
}

export default function FrontDeskReservationPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#E5C17B]" />
      </div>
    }>
      <ReservationDetailContent />
    </Suspense>
  );
}
