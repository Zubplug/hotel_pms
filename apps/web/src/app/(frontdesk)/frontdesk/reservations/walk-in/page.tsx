'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import { FrontDeskReservationForm } from '@/components/frontdesk/FrontDeskReservationForm';
import { ReservationEntryHeader } from '@/components/frontdesk/ReservationEntryHeader';
import { FrontDeskReservationPartyForm } from '@/components/frontdesk/FrontDeskReservationPartyForm';

export default function WalkInPage() {
  const searchParams = useSearchParams();
  const prefillGuestId = searchParams.get('guestId') ?? undefined;
  const partyMode = searchParams.get('mode') === 'party';

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0]">
      <ReservationEntryHeader isWalkIn isReturningGuest={!!prefillGuestId} partyMode={partyMode} />
      <div className="mx-auto max-w-[1440px] px-4 py-8 pb-24 sm:px-6 lg:px-8">
        {prefillGuestId && (
          <div className="mb-5 flex items-center gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-200 shadow-sm">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/25 border border-emerald-400/30 text-emerald-300 shrink-0">✓</span>
            Returning guest profile linked — any available guest credit will be reviewed after the stay is created.
          </div>
        )}
        {partyMode ? <FrontDeskReservationPartyForm embedded isWalkIn prefillGuestId={prefillGuestId} /> : <FrontDeskReservationForm isWalkIn={true} prefillGuestId={prefillGuestId} />}
      </div>
    </div>
  );
}
