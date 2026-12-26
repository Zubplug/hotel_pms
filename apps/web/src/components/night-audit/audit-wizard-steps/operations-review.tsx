import React from 'react';
import { NightAuditData } from '@/types/night-audit';
import { CheckCircle2 } from 'lucide-react';
import { ResolutionAction } from '../resolution-manager';
import { ReviewSummaryStrip } from './review-step-header';

interface OperationsReviewProps {
  data: NightAuditData;
  onResolve: (action: NonNullable<ResolutionAction>['type'], item: unknown) => void;
}

export function OperationsReview({ data, onResolve }: OperationsReviewProps) {
  const { arrivals, departures, roomReconciliation } = data.operational;
  const arrivalCount = arrivals?.length || 0;
  const departureCount = departures?.length || 0;
  const discrepancyCount = roomReconciliation?.filter((r) => r.issue).length || 0;
  const hasIssues = arrivalCount > 0 || departureCount > 0 || discrepancyCount > 0;

  if (!hasIssues) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-600">
          <CheckCircle2 className="h-4 w-4" />
        </span>
        <span className="font-medium">All arrivals, departures, and rooms are processed.</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ReviewSummaryStrip
        blockers={arrivalCount + departureCount}
        notices={discrepancyCount}
        pills={[
          { label: 'Arrivals', count: arrivalCount, tone: 'rose' },
          { label: 'Departures', count: departureCount, tone: 'rose' },
          { label: 'Room Discrepancies', count: discrepancyCount, tone: 'amber' },
        ]}
      />
      {arrivals?.length > 0 && (
        <div>
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-800">Pending Arrivals — Front Desk action required</h4>
            <p className="mt-0.5 text-xs text-rose-600">Guests scheduled to arrive today must be handled by Front Desk before the audit can close.</p>
          </div>
          <div className="space-y-2">
            {arrivals.map((arr) => (
              <div key={arr.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm transition-colors hover:border-rose-300 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{arr.primaryGuest?.firstName} {arr.primaryGuest?.lastName}</p>
                  <p className="mt-0.5 text-xs text-slate-500">Confirmation: <span className="font-mono font-medium text-slate-700">{arr.confirmationNumber}</span></p>
                  <p className="mt-0.5 text-xs text-slate-500">Room: <span className="font-medium text-slate-700">{arr.reservationRooms?.map((room: { room?: { number?: string } }) => room.room?.number).filter(Boolean).join(', ') || 'Unassigned'}</span></p>
                  <p className="mt-3 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs leading-5 text-rose-800">Contact Front Desk to check in the guest, record a late arrival, cancel the reservation, or complete the no-show process.</p>
                </div>
                <span className="shrink-0 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-rose-700">Awaiting Front Desk</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {departures?.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-800">Pending Departures — Front Desk action required</h4>
            <p className="mt-0.5 text-xs text-rose-600">Guests scheduled to depart today must be handled by Front Desk before the audit can close.</p>
          </div>
          <div className="space-y-2">
            {departures.map((dep) => (
              <div key={dep.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm transition-colors hover:border-rose-300 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{dep.primaryGuest?.firstName} {dep.primaryGuest?.lastName}</p>
                  <p className="mt-0.5 text-xs text-slate-500">Confirmation: <span className="font-mono font-medium text-slate-700">{dep.confirmationNumber}</span></p>
                  <p className="mt-0.5 text-xs text-slate-500">Room: <span className="font-medium text-slate-700">{dep.reservationRooms?.map((room: { room?: { number?: string } }) => room.room?.number).filter(Boolean).join(', ') || 'Unassigned'}</span></p>
                  <p className="mt-3 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs leading-5 text-rose-800">Contact Front Desk to complete checkout, collect payment, extend the stay, or submit the appropriate City Ledger or refund workflow.</p>
                </div>
                <span className="shrink-0 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-rose-700">Awaiting Front Desk</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {roomReconciliation?.filter((r) => r.issue).length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-amber-800">Room Discrepancies</h4>
            <p className="mt-0.5 text-xs text-amber-700">Rooms where the Housekeeping status doesn&apos;t match the expected Front Desk status.</p>
          </div>
          <div className="space-y-2">
            {roomReconciliation.filter((r) => r.issue).map((rm) => (
              <div key={rm.roomId} className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm transition-colors hover:border-amber-300 sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">Room {rm.roomNumber}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-medium text-amber-800">
                    <span className="rounded border border-amber-200 bg-white px-1.5 py-0.5">PMS: {rm.pmsStatus}</span>
                    <span>Expected: {rm.expected}</span>
                    <span className="rounded border border-amber-200 bg-white px-1.5 py-0.5">HK: {rm.hkStatus}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onResolve('ROOM_DISCREPANCY', rm)}
                  className="w-full shrink-0 rounded-lg border border-amber-300 bg-white px-4 py-2 text-center text-xs font-semibold text-amber-800 transition hover:bg-amber-100 sm:w-auto"
                >
                  Fix
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
