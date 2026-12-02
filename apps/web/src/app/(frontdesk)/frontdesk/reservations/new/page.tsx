'use client';

import React from 'react';
import { FrontDeskReservationForm } from '@/components/frontdesk/FrontDeskReservationForm';
import { ReservationEntryHeader } from '@/components/frontdesk/ReservationEntryHeader';

export default function NewReservationPage() {
  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0]">
      <ReservationEntryHeader isWalkIn={false} />
      <div className="mx-auto max-w-[1440px] px-4 py-8 pb-24 sm:px-6 lg:px-8">
        <FrontDeskReservationForm isWalkIn={false} />
      </div>
    </div>
  );
}
