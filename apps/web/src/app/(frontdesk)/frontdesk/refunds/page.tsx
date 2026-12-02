'use client';

import { useQuery } from '@tanstack/react-query';
import { RefreshCw, ArrowLeft, WalletCards, Clock3, CheckCircle2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { goBack } from '@/lib/frontdesk-navigation';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
  FrontDeskPanel,
} from '@/components/frontdesk/frontdesk-ui';

type RefundRequestRow = {
  id: string;
  category: string;
  status: string;
  currency?: string;
  approvedAmount?: number | string | null;
  requestedAmount?: number | string | null;
  requestedMethod?: string | null;
  bankName?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
  updatedAt?: string | null;
  approval?: { details?: { stage?: string | null } | null } | null;
};

const colors: Record<string, string> = {
  PENDING_APPROVAL: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
  APPROVED: 'border-cyan-400/30 bg-cyan-500/15 text-cyan-200',
  PROCESSING: 'border-indigo-400/30 bg-indigo-500/15 text-indigo-200',
  COMPLETED: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
  REJECTED: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  FAILED: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
};

export default function FrontDeskRefundStatusPage() {
  const { propertyId } = useProperty();
  const { provider, isOnline } = useLodgeCoreProvider();
  const query = useQuery({
    queryKey: ['refund-status', propertyId],
    queryFn: () => provider.refunds.list(propertyId),
    enabled: !!propertyId,
    refetchInterval: isOnline ? 15000 : false,
  });
  const requests = ((query.data?.data || query.data || []) as RefundRequestRow[]).filter((request) =>
    ['FOLIO_CREDIT_BALANCE', 'CORPORATE_ADVANCE_BALANCE'].includes(request.category),
  );
  const pending = requests.filter((request) => ['PENDING_APPROVAL', 'PROCESSING'].includes(request.status)).length;
  const completed = requests.filter((request) => request.status === 'COMPLETED').length;
  const router = useRouter();

  return (
    <div className="min-h-screen bg-[#060b16] text-slate-100 pb-20">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest & Corporate Credit Operations"
          title="Refund Control Center"
          description="Track guest-credit and corporate-advance payouts from approval through completion."
          pulseTone="emerald"
          statusBadge="Controlled payouts"
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => goBack(router, '/frontdesk')}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white"
                aria-label="Back to previous screen"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <Button
                onClick={() => query.refetch()}
                disabled={query.isFetching}
                className="h-9 rounded-xl border border-white/[0.12] bg-white/[0.06] text-xs font-semibold text-white hover:bg-white/[0.12]"
              >
                <RefreshCw className={`mr-2 h-3.5 w-3.5 ${query.isFetching ? 'animate-spin' : ''}`} />
                Refresh status
              </Button>
            </div>
          }
        />

        <div className="grid max-w-3xl grid-cols-1 sm:grid-cols-3 gap-3">
          <FrontDeskMetricTile icon={<WalletCards className="h-4 w-4" />} label="Requests" value={requests.length} tone="indigo" />
          <FrontDeskMetricTile icon={<Clock3 className="h-4 w-4" />} label="In review" value={pending} tone="amber" />
          <FrontDeskMetricTile icon={<CheckCircle2 className="h-4 w-4" />} label="Completed" value={completed} tone="emerald" />
        </div>

        <FrontDeskPanel
          eyebrow="Payout Ledger"
          title="Refund Requests"
          subtitle="Live approval and disbursement status"
          icon={<WalletCards className="h-4 w-4" />}
          tone="emerald"
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-sm">
              <thead className="border-b border-white/[0.08] bg-[#060b16] text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Credit source</th>
                  <th className="px-5 py-3.5">Amount</th>
                  <th className="px-5 py-3.5">Bank</th>
                  <th className="px-5 py-3.5">Account name</th>
                  <th className="px-5 py-3.5">Account number</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Last updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {requests.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-14 text-center text-slate-400">
                      No guest or corporate refund requests found.
                    </td>
                  </tr>
                ) : (
                  requests.map((request) => (
                    <tr key={request.id} className="transition-colors hover:bg-white/[0.02]">
                      <td className="px-5 py-4">
                        <div className="font-semibold text-white">
                          {request.category === 'CORPORATE_ADVANCE_BALANCE' ? 'Corporate advance refund' : 'Guest credit refund'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">{request.id}</div>
                      </td>
                      <td className="px-5 py-4 font-bold text-white tabular-nums">
                        {request.currency} {Number(request.approvedAmount || request.requestedAmount).toLocaleString()}
                      </td>
                      <td className="px-5 py-4 text-slate-200">
                        {request.requestedMethod === 'BANK_TRANSFER' ? (request.bankName || 'Bank transfer') : (request.requestedMethod || 'CASH')}
                      </td>
                      <td className="px-5 py-4 text-slate-300">
                        {request.requestedMethod === 'BANK_TRANSFER' ? (request.bankAccountName || '—') : '—'}
                      </td>
                      <td className="px-5 py-4 font-mono text-slate-300">
                        {request.requestedMethod === 'BANK_TRANSFER' ? (request.bankAccountNumber || '—') : '—'}
                      </td>
                      <td className="px-5 py-4">
                        <Badge variant="outline" className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${colors[request.status] || 'border-white/[0.12] bg-white/[0.06] text-slate-300'}`}>
                          {String(request.status || '').replaceAll('_', ' ')}
                        </Badge>
                        {request.approval?.details?.stage && (
                          <div className="mt-1 text-xs text-amber-300">
                            {String(request.approval.details.stage).replaceAll('_', ' ')}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-400">
                        {request.updatedAt ? new Date(request.updatedAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </FrontDeskPanel>
      </div>
    </div>
  );
}
