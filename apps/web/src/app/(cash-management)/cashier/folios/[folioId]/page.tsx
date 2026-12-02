'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useSession } from 'next-auth/react';
import { FolioDetailView } from '@/components/finance/FolioDetailView';

function CashierFolioContent() {
  const { folioId } = useParams<{ folioId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  
  const isGeneralCashier = session?.user?.role === 'GENERAL_CASHIER';
  
  return (
    <div className="min-h-full bg-[#09090B] p-4 sm:p-6">
      <main className="mx-auto max-w-6xl">
        <FolioDetailView
          folioId={folioId}
          eventInvoiceId={searchParams.get('eventInvoiceId') || undefined}
          onBack={() => router.back()}
          readOnly={isGeneralCashier}
          darkMode
        />
      </main>
    </div>
  );
}

export default function CashierFolioPage() {
  return <Suspense fallback={<main className="max-w-6xl p-6" />}><CashierFolioContent /></Suspense>;
}
