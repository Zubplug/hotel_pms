'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { FolioDetailView } from '@/components/finance/FolioDetailView';

function FrontDeskFolioQueryContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const folioId = searchParams.get('folioId');

  if (!folioId) {
    return (
      <main className="min-h-screen bg-[#060b16] text-slate-100 p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-white/[0.08] bg-[#0b1324] p-6 text-sm text-slate-400">
          No folio was selected.
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#060b16] text-slate-100 p-4 sm:p-6">
      <FolioDetailView
        folioId={folioId}
        eventInvoiceId={searchParams.get('eventInvoiceId') || undefined}
        onBack={() => router.back()}
        darkMode
      />
    </main>
  );
}

export default function FrontDeskFolioQueryPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#060b16] p-6" />}>
      <FrontDeskFolioQueryContent />
    </Suspense>
  );
}
