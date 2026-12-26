import React from 'react';
import { NightAuditData } from '@/types/night-audit';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { ResolutionAction } from '../resolution-manager';
import { ReviewSummaryStrip } from './review-step-header';

interface CashControlReviewProps {
  data: NightAuditData;
  onResolve: (action: NonNullable<ResolutionAction>['type'], item: unknown) => void;
}

const formatMoney = (amount: number, currency: string = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);

export function CashControlReview({ data, onResolve }: CashControlReviewProps) {
  const { cashHandovers, unverifiedTransactions, pendingCashDrops = [] } = data.cash;
  const propertyId = data.property.id;
  const currency = data.property.baseCurrency || 'NGN';
  const pendingTransactions = unverifiedTransactions?.filter((t) => t.verificationStatus === 'UNVERIFIED') || [];
  const hasIssues = (cashHandovers?.length || 0) > 0 || pendingTransactions.length > 0 || (pendingCashDrops?.length || 0) > 0;

  if (!hasIssues) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-600">
          <CheckCircle2 className="h-4 w-4" />
        </span>
        <span className="font-medium">All cash controls and payments are verified.</span>
      </div>
    );
  }

  const handoverCount = cashHandovers?.length || 0;
  const dropCount = pendingCashDrops?.length || 0;

  return (
    <div className="space-y-6">
      <ReviewSummaryStrip
        blockers={pendingTransactions.length}
        notices={handoverCount + dropCount}
        pills={[
          { label: 'Unverified Payments', count: pendingTransactions.length, tone: 'emerald' },
          { label: 'Cash Handovers', count: handoverCount, tone: 'amber' },
          { label: 'Cash Drops', count: dropCount, tone: 'amber' },
        ]}
      />

      {cashHandovers?.length > 0 && (
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-amber-900">Pending Cash Handovers (Notice)</h4>
              <p className="mt-0.5 text-xs text-slate-500">Cash handovers should be accepted by the General Cashier; they do not prevent the auditor from closing the day.</p>
            </div>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-0.5 text-xs font-semibold text-amber-800">
              {cashHandovers.length} pending
            </span>
          </div>
          <div className="space-y-2">
            {cashHandovers.map((handover) => (
              <div key={handover.id} className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">{handover.drawerName || handover.location || 'Cash drawer'}</p>
                  <p className="mt-0.5 text-xs text-slate-600">Handed over by {handover.handedOverBy ? `${handover.handedOverBy.firstName} ${handover.handedOverBy.lastName}` : 'Assigned cashier'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onResolve('CASH_HANDOVER', handover)}
                  className="rounded-xl border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-amber-800 shadow-xs transition hover:bg-amber-50"
                >
                  Receive handover
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {pendingTransactions.length > 0 && (
        <div>
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-emerald-900">Transaction Verification (Blocker)</h4>
            <p className="mt-0.5 text-xs text-slate-500">Review and verify POS and Front Desk payments before close.</p>
          </div>
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {pendingTransactions.length} <span className="font-sans text-sm font-normal text-slate-600">pending receipts</span>
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Totaling <span className="font-mono font-semibold text-slate-900">{formatMoney(pendingTransactions.reduce((acc: number, val) => acc + Number(val.amount || 0), 0), currency)}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onResolve('TRANSACTION_VERIFICATION', { propertyId, unverifiedTransactions: pendingTransactions })}
              className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 sm:w-auto"
            >
              Verify Transactions
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {pendingCashDrops?.length > 0 && (
        <div className="pt-1">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-amber-900">Pending Cash Drops</h4>
            <p className="mt-0.5 text-xs text-slate-500">Unverified physical cash drops from POS/Front Desk shifts.</p>
          </div>
          <div className="space-y-2">
            {pendingCashDrops.map((drop) => (
              <div key={drop.id} className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-mono font-semibold text-slate-900">
                    {formatMoney(drop.amount, currency)} <span className="font-sans text-slate-500">· {drop.location}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">Dropped by <span className="font-medium text-slate-800">{drop.cashierName}</span></p>
                </div>
                <button
                  type="button"
                  onClick={() => onResolve('CASH_DROP', drop)}
                  className="w-full shrink-0 rounded-xl border border-amber-300 bg-white px-4 py-2 text-xs font-semibold text-amber-800 shadow-xs transition hover:bg-amber-50 sm:w-auto"
                >
                  Confirm Drop
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
