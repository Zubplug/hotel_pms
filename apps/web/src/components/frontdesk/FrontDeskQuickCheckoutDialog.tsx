'use client';

import React, { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { CreditCard, Loader2, AlertCircle, CheckCircle2, Key, ArrowRight, Wallet, X, Printer, Monitor } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { cn } from '@/lib/utils';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { ManagerOverrideModal } from '../pos/ManagerOverrideModal';
import { getFolioBalance } from '@/lib/finance/folio-balance';
import { FrontDeskStayTimingBanner } from './FrontDeskStayTimingBanner';
import { formatRoomNumber } from '@/lib/format-room';
import { FrontDeskConfirmDialog, FrontDeskPromptDialog } from './FrontDeskActionDialog';
import { useGuestAccessMode } from './useGuestAccessMode';

interface FrontDeskQuickCheckoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId: string;
  initialReservation?: any;
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(amount);

export function FrontDeskQuickCheckoutDialog({ open, onOpenChange, propertyId, initialReservation }: FrontDeskQuickCheckoutDialogProps) {
  const queryClient = useQueryClient();
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { isManualKeyMode } = useGuestAccessMode(propertyId);
  const [step, setStep] = useState<'IDLE' | 'OFFLINE_REQUIRED' | 'EMERGENCY_REQUESTED' | 'APPROVAL_REQUESTED' | 'LOADING' | 'READING' | 'CONFIRMING' | 'REQUESTING_APPROVAL' | 'CHECKING_OUT' | 'ERASING' | 'SUCCESS' | 'ERROR'>('IDLE');
  const [errorMsg, setErrorMsg] = useState('');
  const [reservation, setReservation] = useState<any>(null);
  const [showManagerOverride, setShowManagerOverride] = useState(false);
  const [printStatus, setPrintStatus] = useState<'IDLE' | 'PRINTING' | 'SUCCESS' | 'FAILED'>('IDLE');
  const [emergencyReasonOpen, setEmergencyReasonOpen] = useState(false);
  const [cityLedgerReasonOpen, setCityLedgerReasonOpen] = useState(false);
  const [cityLedgerConfirmOpen, setCityLedgerConfirmOpen] = useState(false);
  const [cityLedgerReason, setCityLedgerReason] = useState('');
  const [checkoutQueuedForCloudReview, setCheckoutQueuedForCloudReview] = useState(false);
  const [lateFeePending, setLateFeePending] = useState(false);

  const requestEmergencyCheckout = async (reason: string) => {
    if (!initialReservation?.id) return;
    if (isManualKeyMode) {
      setErrorMsg('This property uses manual room keys. Use the normal checkout flow.');
      setStep('ERROR');
      return;
    }
    try {
      // An online emergency checkout must use the same financial control as
      // the desktop flow when the guest still owes money: release the room
      // operationally, leave the folio open, and send City Ledger approval.
      // A settled folio falls through to the existing emergency checkout path.
      const approvalResponse = await fetch(`/api/v1/reservations/${initialReservation.id}/skipper/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, emergency: true }),
      });
      const approvalPayload = await approvalResponse.json().catch(() => ({}));
      if (approvalResponse.ok) {
        setStep('APPROVAL_REQUESTED');
        return;
      }
      if (!['NO_BALANCE', 'CORPORATE_CHECKOUT'].includes(approvalPayload?.error?.code)) {
        throw new Error(approvalPayload?.error?.message || 'Unable to submit City Ledger approval request.');
      }

      const response = await fetch(`/api/v1/reservations/${initialReservation.id}/check-out`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emergency: true, reason, idempotencyKey: `EMERGENCY_CHECKOUT:${initialReservation.id}` }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message || payload?.error || 'Unable to complete emergency checkout.');
      setStep('EMERGENCY_REQUESTED');
    } catch (error: any) {
      setErrorMsg(error?.message || 'Unable to create emergency checkout request.');
      setStep('ERROR');
    }
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      setErrorMsg('');
      setCheckoutQueuedForCloudReview(false);
      setLateFeePending(false);
      // The keycard encoder is a desktop capability. Network connectivity is
      // not the same thing as desktop mode: an offline terminal may still be
      // online, while a browser may be temporarily offline. Only the browser
      // experience should show the desktop-required notice.
      if (!isDesktopMode && !isManualKeyMode) {
        setReservation(initialReservation ?? null);
        setStep('OFFLINE_REQUIRED');
        return;
      }
      if (!initialReservation) { setReservation(null); setStep('IDLE'); return; }
      setReservation(initialReservation);
      const hasDetails = Boolean(
        initialReservation.primaryGuest && initialReservation.reservationRooms?.length &&
        (initialReservation.folios?.length || initialReservation.folio)
      );
      if (hasDetails) { setStep('CONFIRMING'); return; }
      setStep('LOADING');
      try {
        const result = await provider.reservations.get(initialReservation.id);
        const resolved = result?.data?.reservation || result?.data?.data || result?.data || result?.reservation || result;
        if (!resolved?.id) throw new Error('Unable to load reservation details');
        if (!cancelled) { setReservation(resolved); setStep('CONFIRMING'); }
      } catch (err: any) {
        if (!cancelled) { setErrorMsg(err.message || 'Unable to load details'); setStep('ERROR'); }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [open, initialReservation, isDesktopMode, isManualKeyMode, provider]);

  const handleReadCard = async () => {
    if (!isDesktopMode || isManualKeyMode) {
      setStep('OFFLINE_REQUIRED');
      return;
    }
    setStep('READING'); setErrorMsg('');
    try {
      const data = await provider.keycards.read();
      if (!data || data.error) throw new Error(data?.error?.message || 'Failed to trigger read');
      const opId = data.data.operation.id;
      let readData = null;
      for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 1000));
        const pData = await provider.hardware.poll(opId);
        const op = pData.data?.operation;
        if (op?.status === 'SUCCESS' || op?.status === 'COMPLETED') { readData = op.command?.responseData; break; }
        else if (op?.status === 'FAILED' || op?.status === 'ERROR') throw new Error(op.errorMessage || 'Failed to read card');
      }
      if (!readData) throw new Error('Timed out waiting for card read');
      if (!readData.roomNo) throw new Error('Card does not contain a room number');
      const lData = await provider.reservations.lookupByRoom(readData.roomNo, propertyId);
      if (!lData || lData.error) {
        throw new Error(`No active checked-in reservation was found for room ${readData.roomNo}. Confirm the card belongs to the current guest stay and try again.`);
      }
      const resolved = lData.data?.reservation || lData.data?.data || lData.data || lData.reservation || lData;
      if (!resolved?.id && !resolved?.reservationId) throw new Error(`No active reservation found for room ${readData.roomNo}`);
      setReservation({ ...resolved, id: resolved.id || resolved.reservationId, primaryGuest: resolved.primaryGuest || resolved.guest || null, reservationRooms: resolved.reservationRooms || resolved.rooms || [], folios: resolved.folios || (resolved.folio ? [resolved.folio] : []), balance: resolved.balance ?? resolved.folioBalance ?? 0 });
      setStep('CONFIRMING');
    } catch (err: any) { setErrorMsg(err.message); setStep('ERROR'); }
  };

  const handleCheckout = async (managerId?: string, managerPin?: string, reason?: string) => {
    if (!isDesktopMode && !isManualKeyMode) {
      setStep('OFFLINE_REQUIRED');
      return;
    }
    if (!reservation) return;
    // Desktop checkout is local-first. A non-zero cached balance is an audit
    // signal, not a reason to stop the operator: the cloud re-reads the folio
    // and reconciles the city-ledger/payment result after synchronization.
    setCheckoutQueuedForCloudReview(isDesktopMode && Math.abs(balance) > 0.01);
    setStep('CHECKING_OUT');
    try {
      const data = await provider.reservations.checkOut(reservation.id, 'System', 'Device1', { managerId, managerPin, reason });
      if (!data || data.error) throw new Error(data?.error?.message || 'Checkout failed');
      if (isManualKeyMode) {
        setStep('SUCCESS');
        queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
        queryClient.invalidateQueries({ queryKey: ['reservations'] });
        void triggerPrint();
        return;
      }
      setStep('ERASING');
      const cData = await provider.keycards.cancel();
      if (!cData || cData.error) throw new Error(cData?.error?.message || 'Failed to trigger cancel card');
      const opId = cData.data.operation.id;
      let erased = false;
      for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 1000));
        const pData = await provider.hardware.poll(opId);
        const op = pData.data?.operation;
        if (op?.status === 'SUCCESS' || op?.status === 'COMPLETED') { erased = true; break; }
        else if (op?.status === 'FAILED' || op?.status === 'ERROR') throw new Error('Checkout succeeded, but failed to erase card: ' + (op.errorMessage || 'Unknown hardware error'));
      }
      if (!erased) throw new Error('Checkout succeeded, but timed out waiting to erase card.');
      setStep('SUCCESS');
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      triggerPrint();
    } catch (err: any) {
      const msg = err.message || 'Checkout failed';
      if (msg.includes('CREDIT_LIMIT_EXCEEDED')) { setStep('CONFIRMING'); setShowManagerOverride(true); return; }
      setErrorMsg(msg); setStep('ERROR');
    }
  };

  const requestSkipperApproval = async () => {
    if (!reservation || step === 'REQUESTING_APPROVAL') return;
    try {
      setErrorMsg('');
      setCityLedgerReasonOpen(false);
      setCityLedgerConfirmOpen(false);
      setStep('REQUESTING_APPROVAL');
      const result = await provider.reservations.requestSkipperCheckoutApproval(reservation.id, cityLedgerReason);
      if (!result || result.error || result.success === false) throw new Error(result?.error?.message || result?.error || 'Unable to submit approval request');
      setStep('APPROVAL_REQUESTED');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to submit approval request');
      setStep('ERROR');
    }
  };

  const handleOverrideAuthorized = (managerId: string, managerPin: string, reason: string) => { setShowManagerOverride(false); handleCheckout(managerId, managerPin, reason); };

  const triggerPrint = async () => {
    if (!HardwareBridge.isAvailable() || !reservation) return;
    setPrintStatus('PRINTING');
    try {
      const folio = reservation.folios?.[0] || reservation.folio || {};
      const room = reservation.reservationRooms?.[0]?.room || {};
      const guest = reservation.primaryGuest || reservation.guest || {};
      const transactions = (folio.transactions || []).map((t: any) => ({ date: t.date || t.createdAt || new Date().toISOString(), description: t.description || t.type || 'Transaction', reference: t.reference || t.id || null, debitAmount: Number(t.debitAmount ?? t.debit ?? t.charge ?? 0), creditAmount: Number(t.creditAmount ?? t.credit ?? t.payment ?? 0), runningBalance: Number(t.runningBalance ?? 0) }));
      const res = await HardwareBridge.printGuestFolio({ guestName: `${guest.firstName || 'Guest'} ${guest.lastName || ''}`.trim(), roomNumber: formatRoomNumber(room.number || room.code) || 'Unassigned', folioNumber: folio.id || reservation.id, arrivalDate: reservation.checkIn || new Date().toISOString(), departureDate: reservation.checkOut || new Date().toISOString(), transactions, totalCharges: Number(folio.totalCharges || 0), totalPayments: Number(folio.totalPayments || 0), balanceDue: Number(folio.balance || 0), currency: folio.currency || 'NGN', propertyName: reservation.property?.name || 'LodgeCore', propertyAddress: reservation.property?.address, printedAt: new Date().toISOString() });
      const parsed = typeof res === 'string' ? JSON.parse(res) : res;
      setPrintStatus(parsed?.success ? 'SUCCESS' : 'FAILED');
    } catch { setPrintStatus('FAILED'); }
  };

  // Prefer the signed cached balance, but repair stale legacy snapshots from
  // the authoritative counters when charges and payments are available.
  // Without this, an exhausted advance can display as guest credit even when
  // the folio is fully settled.
  const balance = (reservation?.folios || []).reduce(
    (total: number, folio: any) => total + getFolioBalance(folio).signedBalance,
    0,
  );
  const isCorporate = Boolean(reservation?.corporateAccountId || reservation?.corporateAccount);
  const isUnpaid = balance > 0.01;
  const isGuestUnpaid = isUnpaid && !isCorporate;
  const hasGuestCredit = balance < -0.01;

  const guestName = `${reservation?.primaryGuest?.firstName || reservation?.guest?.firstName || 'Guest'} ${reservation?.primaryGuest?.lastName || reservation?.guest?.lastName || ''}`.trim();
  const roomNum = formatRoomNumber(reservation?.reservationRooms?.[0]?.room?.number) || '';
  const initials = guestName.split(' ').map((n: string) => n[0] ?? '').join('').substring(0, 2).toUpperCase() || 'G';

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[520px] p-0 overflow-hidden rounded-3xl border border-white/10 shadow-[0_0_80px_-20px_rgba(0,0,0,0.8)] bg-[#0a0f1c] text-slate-200 flex flex-col max-h-[90vh]">

          {/* Ambient */}
          <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-3xl">
            <div className="absolute -top-20 -right-20 w-60 h-60 bg-[#E5C17B]/10 rounded-full blur-3xl" />
            <div className="absolute -bottom-20 -left-20 w-60 h-60 bg-emerald-600/6 rounded-full blur-3xl" />
            <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />
          </div>

          {/* Header */}
          <div className="relative z-10 flex items-center justify-between px-7 pt-7 pb-5 border-b border-white/8 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#E5C17B]/12 border border-[#E5C17B]/30 flex items-center justify-center">
                <Key className="w-5 h-5 text-indigo-400" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white leading-tight">Quick Checkout</h2>
                <p className="text-slate-500 text-xs font-medium mt-0.5">{isManualKeyMode ? 'Complete checkout and record the physical-key handoff' : isDesktopMode ? 'Read physical card to checkout guest' : 'Available on the offline desktop terminal'}</p>
              </div>
            </div>
            {step !== 'CHECKING_OUT' && step !== 'ERASING' && (
              <button onClick={() => onOpenChange(false)} className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center transition-colors">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            )}
          </div>

          {/* Body */}
          <div className="relative z-10 flex-1 overflow-y-auto p-6 flex flex-col justify-center min-h-[300px]">

            {/* IDLE */}
            {step === 'IDLE' && (
              <div className="flex flex-col items-center text-center gap-6 animate-in zoom-in-95 duration-300">
                <div className="relative">
                  <div className="absolute -inset-4 bg-[#E5C17B]/10 rounded-full animate-ping opacity-50" />
                  <div className="relative w-24 h-24 bg-[#E5C17B]/10 border border-[#E5C17B]/30 rounded-full flex items-center justify-center shadow-[0_0_30px_-8px_rgba(229,193,123,0.35)]">
                    <CreditCard className="h-10 w-10 text-indigo-400" />
                  </div>
                </div>
                <div className="max-w-[260px]">
                  <h3 className="text-lg font-bold text-white mb-2">Place Card on Encoder</h3>
                  <p className="text-sm text-slate-400 leading-relaxed">Place the physical room key on the hardware encoder, then click below to read it.</p>
                </div>
                <button onClick={handleReadCard} className="h-12 px-8 rounded-2xl font-bold text-sm text-[#09090B] bg-[#E5C17B] hover:bg-[#F3DDA8] border border-[#E5C17B] shadow-[0_12px_28px_-6px_rgba(229,193,123,0.45)] hover:shadow-[0_16px_34px_-6px_rgba(229,193,123,0.6)] transition-all hover:-translate-y-0.5 flex items-center gap-2">
                  Read Keycard <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* OFFLINE_REQUIRED */}
            {step === 'OFFLINE_REQUIRED' && (
              <div className="flex flex-col items-center text-center gap-6 animate-in zoom-in-95 duration-300 px-2">
                <div className="relative">
                  <div className="absolute -inset-4 bg-amber-500/10 rounded-full" />
                  <div className="relative w-24 h-24 bg-amber-500/10 border border-amber-500/25 rounded-full flex items-center justify-center">
                    <Monitor className="h-10 w-10 text-amber-300" />
                  </div>
                </div>
                <div className="max-w-[330px]">
                  <h3 className="text-xl font-bold text-white mb-2">{isManualKeyMode ? 'Manual room-key checkout' : 'Use the LodgeCore Desktop terminal'}</h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    {isManualKeyMode ? 'This property uses physical room keys. Checkout records the guest departure and releases the room without requiring a card read or erase.' : 'Quick Checkout reads and erases physical room keycards through the USB encoder, so it is available only from the offline desktop terminal at the front desk.'}
                  </p>
                </div>
                <div className="w-full rounded-2xl bg-amber-500/8 border border-amber-500/20 px-4 py-3 text-left text-xs text-amber-200/80 leading-relaxed">
                  For an unpaid guest, emergency checkout releases the room and sends the open folio for City Ledger approval. A settled guest is completed online; physical card processing follows the Night Audit decision.
                </div>
                {(reservation ?? initialReservation) && (
                  <div className="w-full text-left">
                    <FrontDeskStayTimingBanner
                      kind="LATE_CHECK_OUT"
                      propertyId={(reservation ?? initialReservation)?.propertyId || propertyId}
                      reservationId={(reservation ?? initialReservation)?.id}
                      nightlyRate={Number((reservation ?? initialReservation)?.ratePlanSnapshot?.nightlyRate ?? (reservation ?? initialReservation)?.reservationRooms?.[0]?.nightlyRate ?? 0) || null}
                      alreadyApplied={Boolean((reservation ?? initialReservation)?.lateCheckOut)}
                      onDecisionPendingChange={setLateFeePending}
                    />
                  </div>
                )}
                <button
                  disabled={lateFeePending}
                  onClick={() => setEmergencyReasonOpen(true)}
                  className="w-full h-12 rounded-xl font-bold text-sm text-slate-950 bg-amber-300 hover:bg-amber-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-amber-300"
                >
                  Continue Emergency Checkout
                </button>
                {lateFeePending && (
                  <p className="text-[11px] font-medium text-amber-300 -mt-3">
                    Resolve the late check-out fee above before continuing emergency checkout.
                  </p>
                )}
                <button onClick={() => onOpenChange(false)} className="w-full h-12 rounded-xl font-bold text-sm text-[#09090B] bg-[#E5C17B] hover:bg-[#F3DDA8] border border-[#E5C17B] shadow-[0_12px_28px_-6px_rgba(229,193,123,0.45)] transition-all">
                  Close
                </button>
              </div>
            )}

            {step === 'EMERGENCY_REQUESTED' && (
              <div className="flex flex-col items-center text-center gap-6 animate-in zoom-in-95 duration-300 px-2">
                <CheckCircle2 className="h-16 w-16 text-amber-300" />
                <div className="max-w-[340px]">
                  <h3 className="text-xl font-bold text-white mb-2">Emergency checkout recorded</h3>
                  <p className="text-sm text-slate-400 leading-relaxed">Checkout is complete for cloud operations. The physical card action is held for Night Audit review.</p>
                </div>
                <button onClick={() => onOpenChange(false)} className="w-full h-12 rounded-xl font-bold text-sm text-[#09090B] bg-[#E5C17B] hover:bg-[#F3DDA8] transition-all">Close</button>
              </div>
            )}

            {/* LOADING */}
            {step === 'LOADING' && (
              <div className="flex flex-col items-center text-center gap-5 animate-in fade-in duration-300">
                <Loader2 className="h-10 w-10 text-indigo-400 animate-spin" />
                <div>
                  <h3 className="text-lg font-bold text-white mb-1">Loading Reservation…</h3>
                  <p className="text-sm text-slate-400">Preparing checkout details, please wait.</p>
                </div>
              </div>
            )}

            {/* READING / CHECKING_OUT / ERASING */}
            {(step === 'READING' || step === 'REQUESTING_APPROVAL' || step === 'CHECKING_OUT' || step === 'ERASING') && (
              <div className="flex flex-col items-center text-center gap-6 animate-in fade-in duration-300">
                <div className="relative w-24 h-24">
                  <div className="absolute inset-0 bg-[#E5C17B]/15 rounded-full animate-ping" />
                  <div className="relative w-full h-full bg-[#E5C17B]/10 border border-[#E5C17B]/30 rounded-full flex items-center justify-center shadow-[0_0_30px_-8px_rgba(229,193,123,0.35)]">
                    <Loader2 className="h-10 w-10 text-indigo-400 animate-spin" />
                  </div>
                </div>
                <div>
                  <h3 className="text-xl font-bold text-white mb-2">
                    {step === 'READING' && 'Connecting to Encoder…'}
                    {step === 'REQUESTING_APPROVAL' && 'Submitting City Ledger request…'}
                    {step === 'CHECKING_OUT' && 'Processing Checkout…'}
                    {step === 'ERASING' && 'Erasing Keycard…'}
                  </h3>
                <p className="text-sm text-slate-400 font-medium">{step === 'REQUESTING_APPROVAL' ? 'The checkout is being recorded once and queued for synchronization.' : 'Please do not remove the card'}</p>
                </div>
              </div>
            )}

            {/* CONFIRMING */}
            {step === 'CONFIRMING' && reservation && (
              <div className="animate-in slide-in-from-bottom-4 duration-300 space-y-4">
                {/* Guest card */}
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-white/[0.04] border border-white/8">
                  <div className="w-12 h-12 rounded-full bg-[#E5C17B]/18 flex items-center justify-center font-bold text-[#F3DDA8] text-sm shrink-0">{initials}</div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-white text-base truncate">{guestName}</h3>
                    {roomNum && <p className="text-slate-400 text-sm font-medium">Room {roomNum}</p>}
                  </div>
                </div>
                <FrontDeskStayTimingBanner
                  kind="LATE_CHECK_OUT"
                  propertyId={reservation.propertyId || reservation.property?.id}
                  reservationId={reservation.id}
                  nightlyRate={Number(reservation.ratePlanSnapshot?.nightlyRate ?? reservation.reservationRooms?.[0]?.nightlyRate ?? 0) || null}
                  alreadyApplied={Boolean(reservation.lateCheckOut)}
                  onDecisionPendingChange={setLateFeePending}
                />

                {/* Balance status */}
                {isGuestUnpaid ? (
                  <div className="rounded-2xl bg-red-500/8 border border-red-500/20 p-4">
                    <div className="flex items-start gap-3">
                      <Wallet className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <p className="font-bold text-red-300 text-sm">Outstanding Balance — {isDesktopMode ? 'Cloud Review' : 'Manager Required'}</p>
                        <p className="text-red-400/80 text-xs mt-1 mb-3 leading-relaxed">Guest has a locally observed outstanding balance of <strong className="text-red-300">{formatCurrency(balance)}</strong>. The cloud will recheck the authoritative folio during synchronization.</p>
                        <p className="mb-3 text-xs leading-relaxed text-amber-200/80">For an unpaid checkout, this single action checks the guest out locally, releases the room, and queues one City Ledger approval for cloud review. Do not submit a second checkout.</p>
                        <button
                          disabled={lateFeePending}
                          onClick={() => setCityLedgerReasonOpen(true)}
                          className="w-full h-10 rounded-xl text-xs font-bold text-[#09090B] bg-[#E5C17B] hover:bg-[#F3DDA8] border border-[#E5C17B] shadow-[0_8px_22px_-6px_rgba(229,193,123,0.4)] transition-all mb-2 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          Check Out & Request City Ledger Approval
                        </button>
                        {lateFeePending && (
                          <p className="mb-2 text-[11px] font-medium text-amber-300">
                            Resolve the late departure fee above before checking out.
                          </p>
                        )}
                        <button onClick={() => onOpenChange(false)} className="w-full h-9 rounded-xl text-xs font-bold text-red-300 bg-red-500/15 hover:bg-red-500/25 border border-red-500/20 transition-all">
                          Cancel & View Folio
                        </button>
                      </div>
                    </div>
                  </div>
                ) : isCorporate && isUnpaid ? (
                  <div className="rounded-2xl bg-blue-500/8 border border-blue-500/20 p-4 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-blue-300 text-sm">Corporate Account</p>
                      <p className="text-blue-400/70 text-xs mt-1 leading-relaxed">The charges for this reservation will be automatically routed to the Corporate City Ledger upon checkout.</p>
                    </div>
                  </div>
                ) : hasGuestCredit ? (
                  <div className="rounded-2xl bg-[#E5C17B]/8 border border-[#E5C17B]/25 p-4 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-indigo-300 text-sm">Guest Credit: {formatCurrency(Math.abs(balance))}</p>
                      <p className="text-indigo-400/70 text-xs mt-1 leading-relaxed">Credit will be retained on the account and can be refunded or applied to a future stay.</p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-emerald-500/8 border border-emerald-500/20 p-4 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    <div>
                      <p className="font-bold text-emerald-300 text-sm">Folio Settled</p>
                      <p className="text-emerald-400/70 text-xs mt-0.5">Guest is cleared for checkout.</p>
                    </div>
                  </div>
                )}

                {/* Actions */}
                {!isGuestUnpaid && (
                  <div className="space-y-2 pt-2">
                    <div className="flex gap-3">
                      <button onClick={() => setStep('IDLE')} className="flex-1 h-12 rounded-xl font-bold text-sm text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all">Cancel</button>
                      <button
                        disabled={lateFeePending}
                        onClick={() => handleCheckout()}
                        className="flex-[2] h-12 rounded-xl font-bold text-sm text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-500 shadow-[0_0_20px_-5px_rgba(16,185,129,0.4)] hover:shadow-[0_0_28px_-5px_rgba(16,185,129,0.6)] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {hasGuestCredit ? 'Check Out & Retain Credit' : 'Confirm Checkout'}
                      </button>
                    </div>
                    {lateFeePending && (
                      <p className="text-center text-[11px] font-medium text-amber-300">
                        Resolve the late departure fee above before checking out.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* SUCCESS */}
            {step === 'APPROVAL_REQUESTED' && (
              <div className="flex flex-col items-center text-center gap-6 animate-in zoom-in-95 duration-300">
                <CheckCircle2 className="h-16 w-16 text-indigo-300" />
                <div className="max-w-[320px]"><h3 className="text-xl font-bold text-white mb-2">Checkout recorded — approval pending</h3><p className="text-sm text-slate-400 leading-relaxed">The room was released and sent to housekeeping. One City Ledger approval request has been queued for synchronization. The unpaid folio remains open until Management, Accounting, or General Cashier approves the transfer.</p></div>
                <button onClick={() => onOpenChange(false)} className="w-full h-12 rounded-xl font-bold text-sm text-[#09090B] bg-[#E5C17B] hover:bg-[#F3DDA8] transition-all">Done</button>
              </div>
            )}

            {/* SUCCESS */}
            {step === 'SUCCESS' && (
              <div className="flex flex-col items-center text-center gap-6 animate-in zoom-in-95 duration-300">
                <div className="relative w-24 h-24">
                  <div className="absolute inset-0 bg-emerald-500/10 rounded-full" />
                  <div className="relative w-full h-full bg-emerald-500/10 border border-emerald-500/20 rounded-full flex items-center justify-center shadow-[0_0_30px_-5px_rgba(16,185,129,0.3)]">
                    <CheckCircle2 className="h-10 w-10 text-emerald-400" />
                  </div>
                </div>
                <div>
                  <h3 className="text-2xl font-black text-white mb-2">{checkoutQueuedForCloudReview ? 'Checkout Queued' : 'Checkout Complete'}</h3>
                  <p className="text-slate-400 text-sm max-w-[300px] leading-relaxed">{checkoutQueuedForCloudReview ? `${guestName} was checked out locally. The cloud will verify the folio and finalize any city-ledger or payment reconciliation during sync.` : isManualKeyMode ? `${guestName} has been checked out and the room released. Follow the property's physical-key return procedure.` : `${guestName} has been checked out and the keycard is erased.`}</p>
                </div>

                <div className="w-full p-3 rounded-xl bg-white/[0.04] border border-white/8 flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2 text-slate-400">
                    <Printer className="w-4 h-4" />
                    <span className="font-medium">
                      {printStatus === 'PRINTING' && 'Printing Folio…'}
                      {printStatus === 'SUCCESS' && 'Folio Printed'}
                      {printStatus === 'FAILED' && 'Printer Unavailable'}
                      {printStatus === 'IDLE' && 'Print Skipped'}
                    </span>
                  </div>
                  {printStatus === 'FAILED' && (
                    <button onClick={triggerPrint} className="text-xs font-bold text-indigo-400 hover:text-indigo-300 transition-colors">Retry</button>
                  )}
                </div>

                <button onClick={() => onOpenChange(false)} className="w-full h-12 rounded-xl font-bold text-sm text-white bg-white/8 hover:bg-white/12 border border-white/10 transition-all">
                  Done
                </button>
              </div>
            )}

            {/* ERROR */}
            {step === 'ERROR' && (
              <div className="flex flex-col items-center text-center gap-5 animate-in slide-in-from-bottom-4 duration-300">
                <div className="w-20 h-20 bg-red-500/10 border border-red-500/20 rounded-full flex items-center justify-center">
                  <AlertCircle className="h-9 w-9 text-red-400" />
                </div>
                <div className="max-w-[300px]">
                  <h3 className="text-xl font-bold text-white mb-3">Checkout Failed</h3>
                  <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-sm text-red-300 text-left break-words leading-relaxed">{errorMsg}</div>
                </div>
                <div className="flex gap-3 w-full">
                  <button onClick={() => onOpenChange(false)} className="flex-1 h-12 rounded-xl font-bold text-sm text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all">Cancel</button>
                  <button onClick={() => setStep('IDLE')} className="flex-1 h-12 rounded-xl font-bold text-sm text-[#09090B] bg-[#E5C17B] hover:bg-[#F3DDA8] border border-[#E5C17B] transition-all">Try Again</button>
                </div>
              </div>
            )}

          </div>
        </DialogContent>
      </Dialog>
      <FrontDeskPromptDialog
        open={emergencyReasonOpen}
        onOpenChange={setEmergencyReasonOpen}
        title="Continue emergency checkout"
        description="Record why this online emergency checkout is required. The action will be retained in the operational audit trail."
        label="Emergency checkout reason"
        initialValue="Emergency front-desk operation during desktop outage."
        minLength={10}
        confirmLabel="Continue checkout"
        onConfirm={requestEmergencyCheckout}
      />
      <FrontDeskPromptDialog
        open={cityLedgerReasonOpen}
        onOpenChange={setCityLedgerReasonOpen}
        title="Request City Ledger approval"
        description="Provide the reason for the unpaid checkout request. Management on duty must be informed before proceeding."
        label="Approval request reason"
        initialValue="Guest departed before settling the outstanding folio balance."
        minLength={10}
        confirmLabel="Review request"
        onConfirm={async (reason) => { setCityLedgerReason(reason); setCityLedgerConfirmOpen(true); }}
      />
      <FrontDeskConfirmDialog
        open={cityLedgerConfirmOpen}
        onOpenChange={setCityLedgerConfirmOpen}
        title="Confirm with management on duty"
        description={`This will check out ${guestName}, release room ${roomNum || 'the assigned room'}, and leave ${formatCurrency(balance)} as an open unpaid folio until City Ledger approval is completed.\n\nConfirm that management on duty has been informed before proceeding.`}
        confirmLabel="Confirm & submit request"
        tone="warning"
        onConfirm={requestSkipperApproval}
      />
      <ManagerOverrideModal isOpen={showManagerOverride} actionName="City Ledger Checkout Override" onAuthorized={handleOverrideAuthorized} onCancel={() => setShowManagerOverride(false)} />
    </>
  );
}
