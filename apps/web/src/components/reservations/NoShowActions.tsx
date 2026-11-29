'use client';

import { useState } from 'react';
import { AlertCircle, Clock3, Loader2, RotateCcw } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

export function NoShowActions({ reservation, onUpdated }: { reservation: any; onUpdated?: () => void }) {
  const [lateArrivalOpen, setLateArrivalOpen] = useState(false);
  const [noShowOpen, setNoShowOpen] = useState(false);
  const [reinstatementOpen, setReinstatementOpen] = useState(false);
  const [newCheckInDate, setNewCheckInDate] = useState(() => formatDateInput(new Date()));
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<any>(null);
  const { provider } = useLodgeCoreProvider();
  const arrivalOverdue = reservation.status === 'CONFIRMED' && isArrivalOverdue(reservation);
  const hasAdvanceCredit = getAvailableAdvanceCredit(reservation) > 0.01;

  async function request(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setMessage(null);
    try {
      const result = path === 'late-arrival'
        ? await provider.reservations.markLateArrival(reservation.id, String(body.notes || ''))
        : path === 'no-show'
          ? await provider.reservations.assessNoShow(reservation.id, body as { overrideLateArrival?: boolean; reason?: string })
          : await provider.reservations.reinstate(reservation.id, String(body.reason || ''), String(body.newCheckInDate || ''));
      if (!result?.success) throw new Error(result?.error?.message || result?.error || 'Request failed');
      return result.data;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Request failed');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveLateArrival() {
    const data = await request('late-arrival', { notes: notes.trim() });
    if (data) {
      setLateArrivalOpen(false);
      setNotes('');
      onUpdated?.();
    }
  }

  async function assessNoShow() {
    const data = await request('no-show', {
      overrideLateArrival: reservation.lateArrivalExpected === true,
      reason: reason.trim(),
    });
    if (data) {
      setNoShowOpen(false);
      setReason('');
      setAssessment(data.assessment);
      onUpdated?.();
    }
  }

  async function reinstateReservation() {
    const data = await request('reinstate', { reason: reason.trim(), newCheckInDate });
    if (data) {
      setReinstatementOpen(false);
      setReason('');
      setNewCheckInDate(formatDateInput(new Date()));
      setMessage('Reinstatement request submitted. Awaiting Manager, General Cashier, or Accountant approval.');
      onUpdated?.();
    }
  }

  if (reservation.status === 'CONFIRMED') return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-semibold text-amber-900"><Clock3 className="h-4 w-4" /> Arrival management</div>
        {arrivalOverdue && <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800">Arrival date passed</span>}
      </div>
      {arrivalOverdue && hasAdvanceCredit && <p className="text-sm text-red-800">Review this arrival. Record a late arrival or assess no-show; the property policy will be checked before completion.</p>}
      {!hasAdvanceCredit && <p className="text-sm text-amber-900">Arrival actions are unavailable because this reservation has no available approved advance credit. Record the advance payment first.</p>}
      {reservation.lateArrivalExpected && <p className="text-sm text-amber-900">Late arrival is authorised. If the guest did not arrive, provide a reason before converting this reservation to no-show.</p>}
      <div className="flex flex-wrap gap-2">
        {reservation.lateArrivalExpected ? (
          <Button size="sm" variant="destructive" disabled={busy || !arrivalOverdue || !hasAdvanceCredit} onClick={() => setNoShowOpen(true)}>
            Assess authorised no-show
          </Button>
        ) : (
          <>
            <Button size="sm" variant="outline" disabled={!hasAdvanceCredit} onClick={() => setLateArrivalOpen(true)}>Record late arrival</Button>
            <Button size="sm" variant="destructive" disabled={busy || !arrivalOverdue || !hasAdvanceCredit} onClick={() => setNoShowOpen(true)}>
              {arrivalOverdue ? 'Assess no-show now' : 'Assess no-show'}
            </Button>
          </>
        )}
      </div>
      {!arrivalOverdue && hasAdvanceCredit && <p className="text-xs text-amber-800">No-show assessment becomes available after the configured arrival cutoff and grace period.</p>}
      {message && <p className="text-sm text-red-700">{message}</p>}
      {assessment && <AssessmentCard assessment={assessment} />}

      <Dialog open={lateArrivalOpen} onOpenChange={setLateArrivalOpen}>
        <DialogContent className="max-w-lg border-slate-700 bg-slate-950 text-slate-100">
          <DialogHeader>
            <DialogTitle className="text-white">Record late arrival</DialogTitle>
            <DialogDescription className="text-slate-400">Capture the expected arrival time or the guest communication so the reservation remains visible to Night Audit and the next shift.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="late-arrival-notes" className="text-sm font-medium text-slate-200">Arrival details</label>
            <Textarea id="late-arrival-notes" value={notes} onChange={event => setNotes(event.target.value)} placeholder="Example: Guest called at 21:30 and expects to arrive by 23:00." className="min-h-28 border-slate-700 bg-slate-900 text-slate-100 placeholder:text-slate-500" autoFocus />
            <p className="text-xs text-slate-500">This note is retained with the reservation audit trail.</p>
          </div>
          {message && <p className="text-sm text-rose-300">{message}</p>}
          <DialogFooter className="border-slate-800 bg-slate-900/60">
            <Button variant="outline" onClick={() => setLateArrivalOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={saveLateArrival} disabled={busy || notes.trim().length < 3}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save late arrival
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={noShowOpen} onOpenChange={setNoShowOpen}>
        <DialogContent className="max-w-lg border-slate-700 bg-slate-950 text-slate-100">
          <DialogHeader>
            <DialogTitle className="text-white">Assess reservation as no-show</DialogTitle>
            <DialogDescription className="text-slate-400">Confirm that the guest has not arrived after the configured cutoff. The no-show policy will be evaluated and the reservation audit record will be updated.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 rounded-xl border border-rose-400/20 bg-rose-400/5 p-4 text-sm text-slate-300">
            <p className="font-semibold text-rose-200">This is an operational status change.</p>
            <p>The reservation will be marked as no-show and its active room assignment will be released when no conflicting stay exists.</p>
            {reservation.lateArrivalExpected && <p className="text-amber-200">A late arrival was previously authorised. A clear reason is required to override that authorisation.</p>}
          </div>
          <div className="space-y-2">
            <label htmlFor="no-show-reason" className="text-sm font-medium text-slate-200">Operational reason {reservation.lateArrivalExpected ? '(required)' : '(optional)'}</label>
            <Textarea id="no-show-reason" value={reason} onChange={event => setReason(event.target.value)} placeholder={reservation.lateArrivalExpected ? 'Explain why the authorised late arrival is being converted to no-show.' : 'Add a brief operational note, if useful.'} className="min-h-24 border-slate-700 bg-slate-900 text-slate-100 placeholder:text-slate-500" autoFocus />
          </div>
          {message && <p className="text-sm text-rose-300">{message}</p>}
          <DialogFooter className="border-slate-800 bg-slate-900/60">
            <Button variant="outline" onClick={() => setNoShowOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={assessNoShow} disabled={busy || (reservation.lateArrivalExpected && reason.trim().length < 10)}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirm no-show
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );

  if (reservation.status === 'NO_SHOW') return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-4 space-y-3">
      <div className="flex items-center gap-2 font-semibold text-red-900"><AlertCircle className="h-4 w-4" /> No-show assessed</div>
      <p className="text-sm text-red-800">Refund eligible: {reservation.currency} {Number(reservation.noShowRefundableAmount || 0).toFixed(2)}. Submit a <strong>No-show refund</strong> request from the folio.</p>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => { setNewCheckInDate(formatDateInput(new Date())); setReinstatementOpen(true); }}><RotateCcw className="mr-2 h-4 w-4" />Request reinstatement</Button>
      {message && <p className="text-sm text-red-700">{message}</p>}

      <Dialog open={reinstatementOpen} onOpenChange={setReinstatementOpen}>
        <DialogContent className="max-w-lg border-slate-700 bg-slate-950 text-slate-100">
          <DialogHeader>
            <DialogTitle className="text-white">Request reservation reinstatement</DialogTitle>
            <DialogDescription className="text-slate-400">Explain why this no-show reservation should be restored. The request is subject to the property policy and the logged-in user&apos;s approval authority.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm text-slate-300">
            <p className="font-semibold text-amber-200">Reinstatement changes the reservation back to confirmed.</p>
            <p>If approved, the reservation will return to the confirmed workflow using the new arrival date below. Any refund or no-show financial action remains separately auditable.</p>
          </div>
          <div className="space-y-2">
            <label htmlFor="reinstatement-arrival-date" className="text-sm font-medium text-slate-200">New arrival date</label>
            <input id="reinstatement-arrival-date" type="date" min={formatDateInput(new Date())} value={newCheckInDate} onChange={event => setNewCheckInDate(event.target.value)} className="h-10 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-slate-100" />
            <p className="text-xs text-slate-500">The original stay length will be preserved and the checkout date will be moved automatically.</p>
          </div>
          <div className="space-y-2">
            <label htmlFor="reinstatement-reason" className="text-sm font-medium text-slate-200">Reason for reinstatement</label>
            <Textarea id="reinstatement-reason" value={reason} onChange={event => setReason(event.target.value)} placeholder="Example: Guest arrived after the cutoff and management approved reinstatement." className="min-h-28 border-slate-700 bg-slate-900 text-slate-100 placeholder:text-slate-500" autoFocus />
            <p className="text-xs text-slate-500">Provide at least 10 characters for the audit record.</p>
          </div>
          {message && <p className="text-sm text-rose-300">{message}</p>}
          <DialogFooter className="border-slate-800 bg-slate-900/60">
            <Button variant="outline" onClick={() => setReinstatementOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={reinstateReservation} disabled={busy || reason.trim().length < 10}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Submit reinstatement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
  return null;
}

function AssessmentCard({ assessment }: { assessment: any }) {
  return <div className="rounded-md bg-white p-3 text-sm"><p>Total nights: {assessment.totalNights}</p><p>No-show charge: {Number(assessment.noShowCharge).toFixed(2)}</p><p className="font-semibold">Maximum refundable: {Number(assessment.refundableAmount).toFixed(2)}</p></div>;
}

function isArrivalOverdue(reservation: any) {
  if (!reservation.checkIn) return false;
  const checkIn = new Date(reservation.checkIn);
  if (Number.isNaN(checkIn.getTime())) return false;
  const cutoff = new Date(checkIn);
  cutoff.setDate(cutoff.getDate() + 1);
  const [hours, minutes] = String(reservation.noShowPolicy?.cutoffTime || '02:00')
    .split(':')
    .map(Number);
  cutoff.setHours(Number.isFinite(hours) ? hours : 2, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  cutoff.setTime(cutoff.getTime() + Math.max(0, Number(reservation.noShowPolicy?.gracePeriodMinutes || 0)) * 60_000);
  return Date.now() >= cutoff.getTime();
}

function formatDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getAvailableAdvanceCredit(reservation: any) {
  const folios = Array.isArray(reservation?.folios)
    ? reservation.folios
    : reservation?.folio
      ? [reservation.folio]
      : [];
  return folios.reduce((total: number, folio: any) => {
    if (typeof folio?.availableCredit === 'number') return total + Math.max(0, folio.availableCredit);
    return total + (Array.isArray(folio?.credits)
      ? folio.credits.reduce((sum: number, credit: any) =>
          sum + (['NOT_REQUIRED', 'APPROVED', undefined].includes(credit?.approvalStatus) ? Math.max(0, Number(credit?.remainingAmount || 0)) : 0), 0)
      : 0);
  }, 0);
}
