'use client';

import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Loader2, CheckCircle2, AlertCircle, Key, ArrowRight, Wallet, LogIn, X, Printer, Monitor, ShieldAlert } from 'lucide-react';
import { format } from 'date-fns';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { FrontDeskStayTimingBanner } from './FrontDeskStayTimingBanner';
import { parseGuestAlert } from '@/lib/guest-alerts';
import { formatRoomNumber } from '@/lib/format-room';
import { FrontDeskAddPaymentDialog } from './FrontDeskAddPaymentDialog';
import { formatCurrency, cn } from '@/lib/utils';
import { BypassCheckInModal } from './BypassCheckInModal';
import { FrontDeskPromptDialog } from './FrontDeskActionDialog';
import { getReservationStayTotal } from '@/lib/finance/reservation-pricing';

interface FrontDeskCheckInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservationId: string | null;
  propertyId: string;
}

export function FrontDeskCheckInDialog({ open, onOpenChange, reservationId, propertyId }: FrontDeskCheckInDialogProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  
  const [phase, setPhase] = useState<'IDLE' | 'OFFLINE_REQUIRED' | 'EMERGENCY_REQUESTED' | 'READING' | 'OVERWRITE_CONFIRM' | 'ENCODING' | 'SUCCESS' | 'FAILED'>('IDLE');
  const [operationId, setOperationId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [existingCardData, setExistingCardData] = useState<any>(null);
  const [isDepositOverride, setIsDepositOverride] = useState(false);
  const [showManagerOverride, setShowManagerOverride] = useState(false);
  const [isCollectDepositOpen, setIsCollectDepositOpen] = useState(false);
  const [printStatus, setPrintStatus] = useState<'IDLE' | 'PRINTING' | 'SUCCESS' | 'FAILED'>('IDLE');
  const [overrideCreds, setOverrideCreds] = useState<{ acknowledgedByStaffId?: string, reason?: string } | null>(null);
  const [emergencyReasonOpen, setEmergencyReasonOpen] = useState(false);
  const [earlyFeePending, setEarlyFeePending] = useState(false);
  const [dnrOverridden, setDnrOverridden] = useState(false);

  const requestEmergencyCheckIn = async (reason: string) => {
    if (isManualKeyMode) {
      setErrorMsg('This property uses manual room keys. Use the normal check-in flow.');
      setPhase('FAILED');
      return;
    }
    try {
      setErrorMsg(null);
      const response = await fetch(`/api/v1/reservations/${reservationId}/check-in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emergency: true, reason, idempotencyKey: `EMERGENCY_CHECKIN:${reservationId}` }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message || payload?.error || 'Unable to complete emergency check-in.');
      setPhase('EMERGENCY_REQUESTED');
    } catch (error: any) {
      setErrorMsg(error?.message || 'Unable to create emergency check-in request.');
      setPhase('FAILED');
    }
  };

  const { data: resData, isLoading: isFetching } = useQuery({
    queryKey: ['reservation', reservationId],
    queryFn: async () => {
      if (!reservationId) return null;
      return await provider.reservations.get(reservationId);
    },
    enabled: !!reservationId && open,
  });

  const reservation = resData?.data;
  const { data: propertiesData } = useQuery({
    queryKey: ['properties', 'access-mode'],
    queryFn: () => provider.properties.list(),
    enabled: open,
    staleTime: 60_000,
  });
  const properties = propertiesData?.data || propertiesData || [];
  const currentProperty = Array.isArray(properties) ? properties.find((item: any) => item?.id === propertyId) : null;
  const isManualKeyMode = currentProperty?.keyAccessMode === 'MANUAL_KEY';

  useEffect(() => {
    if (open) {
      setPhase('IDLE'); setOperationId(null); setErrorMsg(null); setExistingCardData(null);
      setIsDepositOverride(false); setShowManagerOverride(false); setIsCollectDepositOpen(false);
      setPrintStatus('IDLE'); setEarlyFeePending(false); setDnrOverridden(false);
    }
  }, [open, reservationId]);

  useEffect(() => {
    if (phase !== 'READING' || !operationId) return;
    const interval = setInterval(async () => {
      try {
        const data = await provider.hardware.poll(operationId);
        const op = data.data.operation;
        if (op.status === 'SUCCESS' || op.status === 'COMPLETED') {
          const cardData = op.command?.responseData;
          if (cardData && cardData.checkOut && new Date(cardData.checkOut) > new Date()) {
            setExistingCardData(cardData); setPhase('OVERWRITE_CONFIRM');
          } else {
            executeCheckInEncoding();
          }
        } else if (op.status === 'FAILED' || op.status === 'ERROR') {
          setPhase('FAILED'); setErrorMsg(op.errorMessage || 'Hardware agent failed to read the card.');
        }
      } catch (err) { console.error(err); }
    }, 1500);
    return () => clearInterval(interval);
  }, [phase, operationId, overrideCreds]);

  useEffect(() => {
    if (phase !== 'ENCODING' || !operationId) return;
    const interval = setInterval(async () => {
      try {
        const data = await provider.hardware.poll(operationId);
        const status = data.data.operation.status;
        if (status === 'SUCCESS' || status === 'COMPLETED') {
          setPhase('SUCCESS');
          queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
          queryClient.invalidateQueries({ queryKey: ['reservations'] });
          triggerPrint();
        } else if (status === 'FAILED' || status === 'ERROR') {
          setPhase('FAILED'); setErrorMsg(data.data.operation.errorMessage || 'Hardware agent failed to encode the card.');
        }
      } catch (err) { console.error(err); }
    }, 1500);
    return () => clearInterval(interval);
  }, [phase, operationId, queryClient, propertyId]);

  const handleStartCheckIn = async () => {
    if (isManualKeyMode) {
      await executeCheckInEncoding();
      return;
    }
    if (!isDesktopMode) {
      setPhase('OFFLINE_REQUIRED');
      return;
    }
    try {
      setPhase('READING'); setErrorMsg(null);
      const data = await provider.keycards.read();
      if (!data || data.error) { setPhase('FAILED'); setErrorMsg(data?.error?.message || 'Failed to initiate read card'); return; }
      setOperationId(data.data.operation.id);
    } catch (err: any) { setPhase('FAILED'); setErrorMsg(err.message || 'Network error occurred'); }
  };

  const executeCheckInEncoding = async () => {
    if (!isDesktopMode) {
      setPhase('OFFLINE_REQUIRED');
      return;
    }
    try {
      setPhase('ENCODING'); setErrorMsg(null); setOperationId(null); 
      const data = await provider.reservations.checkIn(reservationId!, "System", "Device1", { 
        manualKey: isManualKeyMode,
        overrideDeposit: isDepositOverride,
        acknowledgedByStaffId: overrideCreds?.acknowledgedByStaffId,
        reason: overrideCreds?.reason
      });
      if (!data || data.error) { setPhase('FAILED'); setErrorMsg(data?.error?.message || 'Failed to initiate check-in'); return; }
      if (data.data?.operation?.id) {
        setOperationId(data.data.operation.id);
      } else {
        setPhase('SUCCESS');
        queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
        triggerPrint();
      }
    } catch (err: any) { setPhase('FAILED'); setErrorMsg(err.message || 'Network error occurred'); }
  };

  const handleOverrideAuthorized = (staffId: string, reason: string) => {
    setShowManagerOverride(false); setIsDepositOverride(true); setDnrOverridden(true); setOverrideCreds({ acknowledgedByStaffId: staffId, reason });
  };

  const triggerPrint = async () => {
    if (!HardwareBridge.isAvailable()) return;
    setPrintStatus('PRINTING');
    try {
      const res = await HardwareBridge.printRegistrationCard({
        reservationId: reservationId!,
        guestName: `${reservation?.primaryGuest?.firstName} ${reservation?.primaryGuest?.lastName}`,
        checkInVersion: Date.now(), details: {}
      });
      const parsed = typeof res === 'string' ? JSON.parse(res) : res;
      setPrintStatus(parsed?.success ? 'SUCCESS' : 'FAILED');
    } catch { setPrintStatus('FAILED'); }
  };

  // Reassignments leave historical room rows for audit. Use the live room
  // assignment so the preview uses the same Front Desk discount and rate as
  // the check-in transaction; retain a legacy fallback for older records.
  const resRoom = reservation?.reservationRooms?.find((room: { status?: string }) => room.status === 'ACTIVE')
    ?? reservation?.reservationRooms?.[0];
  const room = resRoom?.room;
  const guest = reservation?.primaryGuest;
  const corporateAccount = reservation?.corporateAccount;
  const isCorporateDepositWaived = corporateAccount?.depositPolicy === 'WAIVED';
  // Offline-created Front Desk reservations carry discount values and the
  // manager acknowledgement before synchronization creates the cloud
  // approval ID. The preview must therefore not require that ID.
  const hasValidRoomDiscount = Boolean(
    resRoom?.discountType && (
      resRoom?.discountApprovalId ||
      (resRoom.discountType === 'FIXED_AMOUNT' && Number(resRoom.discountAmount || 0) > 0) ||
      (resRoom.discountType === 'PERCENTAGE' && Number(resRoom.discountPercent || 0) > 0)
    ),
  );
  const isPendingRoomDiscount = Boolean(
    hasValidRoomDiscount && String(resRoom?.discountApprovalId).startsWith('PENDING:'),
  );
  const isFullComplimentary = resRoom?.discountType === 'COMPLIMENTARY' && hasValidRoomDiscount;
  
  let expectedCost = getReservationStayTotal(reservation?.ratePlanSnapshot);
  if (expectedCost <= 0 && resRoom) {
    const baseRate = Number(reservation?.ratePlanSnapshot?.baseRate ?? resRoom?.rateAmount ?? room?.roomType?.baseRate ?? 0);
    const checkIn = reservation?.checkIn || resRoom?.checkIn;
    const checkOut = reservation?.checkOut || resRoom?.checkOut;
    const nights = checkIn && checkOut ? Math.max(1, Math.ceil((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000)) : 1;
    expectedCost = baseRate * nights;
  }
  if (expectedCost > 0 && resRoom && hasValidRoomDiscount) {
    const nights = reservation?.checkIn && reservation?.checkOut
      ? Math.max(1, Math.ceil((new Date(reservation.checkOut).getTime() - new Date(reservation.checkIn).getTime()) / 86400000))
      : 1;
    if (resRoom.discountType === 'FIXED_AMOUNT') expectedCost -= Number(resRoom.discountAmount || 0) * nights;
    else if (resRoom.discountType === 'PERCENTAGE') expectedCost -= expectedCost * (Number(resRoom.discountPercent || 0) / 100);
    else if (resRoom.discountType === 'COMPLIMENTARY') expectedCost = Math.max(0, expectedCost - Number(resRoom.discountAmount || 0) * nights);
    if (expectedCost < 0) expectedCost = 0;
  }
  const folio = reservation?.folios?.[0];
  const advanceDeposit = Number(folio?.availableCredit || 0);
  const totalPayments = Number(folio?.totalPayments || 0);
  const totalCharges = Number(folio?.totalCharges || 0);
  const availableCredit = advanceDeposit + (totalPayments - totalCharges);
  const isDepositSufficient = availableCredit >= expectedCost;
  
  const guestAlert = parseGuestAlert(guest?.preferences);
  const isDnrBlocked = guestAlert.isDoNotRent && !dnrOverridden;
  const isReady = reservation?.status === 'CONFIRMED' && room && (isFullComplimentary || isCorporateDepositWaived || isDepositSufficient || isDepositOverride);
  
  const guestName = `${guest?.firstName || ''} ${guest?.lastName || ''}`.trim();
  const initials = guestName.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase() || 'G';
  const roomNum = room?.number ? formatRoomNumber(room.number) : 'Unassigned';

  return (
    <Dialog open={open && !!reservationId} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] p-0 overflow-hidden rounded-3xl border border-white/10 shadow-[0_0_80px_-20px_rgba(0,0,0,0.8)] bg-[#0a0f1c] text-slate-200 flex flex-col max-h-[90vh]">
        
        {/* Ambient */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-3xl">
          <div className="absolute -top-20 -right-20 w-60 h-60 bg-blue-600/8 rounded-full blur-3xl" />
          <div className="absolute -bottom-20 -left-20 w-60 h-60 bg-emerald-600/6 rounded-full blur-3xl" />
          <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />
        </div>

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between px-7 pt-7 pb-5 border-b border-white/8 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center">
              <LogIn className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white leading-tight">Check-In Guest</h2>
              <p className="text-slate-500 text-xs font-medium mt-0.5">{isManualKeyMode ? 'Issue a physical room key and authorize stay' : isDesktopMode ? 'Issue keycard and authorize stay' : 'Available on the offline desktop terminal'}</p>
            </div>
          </div>
          {phase !== 'ENCODING' && phase !== 'READING' && (
            <button onClick={() => onOpenChange(false)} className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center transition-colors">
              <X className="w-4 h-4 text-slate-400" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="relative z-10 flex-1 overflow-y-auto p-6 flex flex-col justify-center min-h-[300px]">
          
          {!isDesktopMode && !isManualKeyMode && phase !== 'EMERGENCY_REQUESTED' ? (
            <div className="flex flex-col items-center text-center gap-6 animate-in zoom-in-95 duration-300 px-2">
              <div className="relative">
                <div className="absolute -inset-4 bg-amber-500/10 rounded-full" />
                <div className="relative w-24 h-24 bg-amber-500/10 border border-amber-500/25 rounded-full flex items-center justify-center">
                  <Monitor className="h-10 w-10 text-amber-300" />
                </div>
              </div>
              <div className="max-w-[330px]">
                <h3 className="text-xl font-bold text-white mb-2">Use the LodgeCore Desktop terminal</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  {isManualKeyMode ? 'This property uses physical room keys. Check-in remains fully available here and the staff-issued key is recorded for audit.' : 'Check-In issues and encodes a physical room keycard through the USB encoder, so it is available only from the offline desktop terminal at the front desk.'}
                </p>
              </div>
              <div className="w-full rounded-2xl bg-amber-500/8 border border-amber-500/20 px-4 py-3 text-left text-xs text-amber-200/80 leading-relaxed">
                Emergency check-in records the reservation for operations and Night Audit. Physical card processing follows the Night Audit decision.
              </div>
              {reservation && (
                <div className="w-full text-left">
                  <FrontDeskStayTimingBanner
                    kind="EARLY_CHECK_IN"
                    propertyId={reservation.propertyId || propertyId}
                    reservationId={reservation.id}
                    nightlyRate={Number(reservation.ratePlanSnapshot?.nightlyRate ?? reservation.reservationRooms?.[0]?.nightlyRate ?? 0) || null}
                    alreadyApplied={Boolean(reservation.earlyCheckIn)}
                    onDecisionPendingChange={setEarlyFeePending}
                  />
                </div>
              )}
              <button
                disabled={earlyFeePending}
                onClick={() => setEmergencyReasonOpen(true)}
                className="w-full h-12 rounded-xl font-bold text-sm text-slate-950 bg-amber-300 hover:bg-amber-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-amber-300"
              >
                Register Emergency Check-in
              </button>
              {earlyFeePending && (
                <p className="text-[11px] font-medium text-amber-300 -mt-3">
                  Resolve the early arrival fee above before registering emergency check-in.
                </p>
              )}
              <button onClick={() => onOpenChange(false)} className="w-full h-12 rounded-xl font-bold text-sm text-white bg-blue-600 hover:bg-blue-500 border border-blue-500 shadow-[0_0_20px_-5px_rgba(59,130,246,0.5)] transition-all">
                Close
              </button>
            </div>
          ) : phase === 'EMERGENCY_REQUESTED' ? (
            <div className="flex flex-col items-center text-center gap-5 animate-in zoom-in-95 duration-300 px-2">
              <CheckCircle2 className="h-16 w-16 text-amber-300" />
              <div className="max-w-[340px]">
                <h3 className="text-xl font-bold text-white mb-2">Emergency check-in recorded</h3>
                <p className="text-sm text-slate-400 leading-relaxed">The guest is checked in for cloud operations. The physical card action is held for Night Audit review.</p>
              </div>
              <button onClick={() => onOpenChange(false)} className="w-full h-12 rounded-xl font-bold text-sm text-white bg-blue-600 hover:bg-blue-500 transition-all">Close</button>
            </div>
          ) : isFetching ? (
            <div className="flex flex-col items-center text-center gap-5 py-8 animate-in fade-in duration-300">
              <Loader2 className="w-10 h-10 text-blue-400 animate-spin" />
              <p className="text-slate-400 text-sm">Fetching reservation details…</p>
            </div>
          ) : !reservation ? (
            <div className="flex flex-col items-center text-center py-8">
              <div className="w-20 h-20 bg-red-500/10 border border-red-500/20 rounded-full flex items-center justify-center mb-5">
                <AlertCircle className="h-10 w-10 text-red-400" />
              </div>
              <p className="text-red-300 font-bold mb-6">Reservation not found.</p>
              <button onClick={() => onOpenChange(false)} className="h-12 px-8 rounded-xl font-bold text-sm text-white bg-white/10 border border-white/10">Close</button>
            </div>
          ) : (
            <>
              {phase === 'IDLE' && (
                <div className="animate-in fade-in zoom-in-95 duration-300 space-y-5">
                  {/* Info Card */}
                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <h3 className="text-lg font-bold text-white">{guestName}</h3>
                        <p className="text-slate-400 text-xs font-medium mt-0.5">Folio #{reservation.confirmationNumber}</p>
                      </div>
                      <div className="w-10 h-10 rounded-full bg-blue-500/20 text-blue-300 flex items-center justify-center font-bold text-sm">
                        {initials}
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/8">
                      <div>
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Room</p>
                        <p className="font-bold text-slate-300">{roomNum}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Check-Out</p>
                        <p className="font-bold text-slate-300">{reservation.checkOut ? format(new Date(reservation.checkOut), 'MMM d') : 'N/A'}</p>
                      </div>
                    </div>
                    
                    {corporateAccount && (
                      <div className="mt-4 rounded-xl border border-blue-500/20 bg-blue-500/10 p-3 text-xs flex flex-col gap-1">
                        <p className="font-bold text-blue-300">Corporate: {corporateAccount.name}</p>
                        <p className="text-blue-400/80">Deposit Policy: {isCorporateDepositWaived ? 'Waived' : 'Required'}</p>
                      </div>
                    )}
                    {guestAlert.hasAlert && (
                      <div
                        className={cn(
                          'mt-4 rounded-xl border p-3 text-xs space-y-1.5',
                          guestAlert.isDoNotRent
                            ? 'border-rose-500/55 bg-rose-500/15 text-rose-100'
                            : guestAlert.level === 'CAUTION'
                              ? 'border-amber-500/45 bg-amber-500/12 text-amber-100'
                              : 'border-sky-500/40 bg-sky-500/10 text-sky-100',
                        )}
                      >
                        <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[10px]">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          {guestAlert.isDoNotRent
                            ? dnrOverridden
                              ? 'Do Not Rent — Manager Override Authorized'
                              : 'Do Not Rent — Check-In Blocked'
                            : guestAlert.level === 'CAUTION'
                              ? 'Guest Caution Alert'
                              : 'Guest Info Alert'}
                        </p>
                        {guestAlert.reason && <p className="leading-relaxed">{guestAlert.reason}</p>}
                        {isDnrBlocked && (
                          <button
                            type="button"
                            onClick={() => setShowManagerOverride(true)}
                            className="mt-1 inline-flex items-center rounded-lg border border-rose-400/50 bg-rose-500/20 px-3 py-1.5 text-[11px] font-bold text-rose-100 hover:bg-rose-500/30 transition"
                          >
                            Manager Override Required
                          </button>
                        )}
                      </div>
                    )}
                    {isFullComplimentary && (
                      <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs">
                        <p className="font-bold text-emerald-300">Full complimentary authorization recorded</p>
                        <p className="mt-1 text-emerald-400/80">Check in normally. Night Audit will review the complimentary record before room charges are finalized.</p>
                      </div>
                    )}
                    <div className="mt-3">
                      <FrontDeskStayTimingBanner
                        kind="EARLY_CHECK_IN"
                        propertyId={reservation.propertyId || reservation.property?.id}
                        reservationId={reservation.id}
                        nightlyRate={Number(reservation.ratePlanSnapshot?.nightlyRate ?? reservation.reservationRooms?.[0]?.nightlyRate ?? 0) || null}
                        alreadyApplied={Boolean(reservation.earlyCheckIn)}
                        onDecisionPendingChange={setEarlyFeePending}
                      />
                    </div>
                    {isPendingRoomDiscount && !isFullComplimentary && (
                      <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs">
                        <p className="font-bold text-amber-300">Discount pending Night Audit approval</p>
                        <p className="mt-1 text-amber-400/80">The provisional discounted amount is used for check-in. Night Audit will approve or reconcile the concession later.</p>
                      </div>
                    )}
                  </div>

                  {!isReady ? (
                    <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-5 flex flex-col gap-4">
                      {!room ? (
                        <div className="flex items-start gap-3">
                          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                          <p className="text-amber-300 text-sm font-medium leading-relaxed">Guest is not ready for check-in. Please ensure they have a room assigned.</p>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start gap-3">
                            <Wallet className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                            <div className="flex-1">
                              <p className="font-bold text-amber-300 text-sm">{corporateAccount ? 'Corporate Deposit Required' : 'Advance Deposit Required'}</p>
                              
                              <div className="mt-3 space-y-1.5 text-xs">
                                <div className="flex justify-between text-amber-300/70">
                                  <span>Expected Stay Cost</span>
                                  <span className="font-medium text-amber-300/90">{formatCurrency(expectedCost)}</span>
                                </div>
                                <div className="flex justify-between text-amber-300/70">
                                  <span>Available Credit</span>
                                  <span className={cn("font-medium", availableCredit > 0 ? "text-blue-400" : "text-amber-300/90")}>{formatCurrency(availableCredit)}</span>
                                </div>
                                <div className="flex justify-between font-bold text-red-400 pt-1 border-t border-amber-500/20">
                                  <span>Shortfall</span>
                                  <span>{formatCurrency(Math.max(0, expectedCost - availableCredit))}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="flex gap-2 pt-2">
                            <button onClick={() => setIsCollectDepositOpen(true)} className="flex-[3] h-10 rounded-xl font-bold text-xs text-amber-950 bg-amber-500 hover:bg-amber-400 transition-colors">
                              Collect Deposit
                            </button>
                            {!corporateAccount && (
                              <button onClick={() => setShowManagerOverride(true)} className="flex-[2] h-10 rounded-xl font-bold text-xs text-amber-300 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 transition-colors">
                                Bypass
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center text-center gap-5 mt-2">
                      <div className="relative">
                        <div className="absolute -inset-4 bg-blue-500/10 rounded-full animate-ping opacity-50" />
                        <div className="relative w-20 h-20 bg-blue-500/10 border border-blue-500/20 rounded-full flex items-center justify-center shadow-[0_0_30px_-8px_rgba(59,130,246,0.4)]">
                          <Key className="h-8 w-8 text-blue-400" />
                        </div>
                      </div>
                      <div className="max-w-[260px]">
                        <h3 className="text-base font-bold text-white mb-1.5">{isManualKeyMode ? 'Issue room key' : 'Place Blank Card'}</h3>
                        <p className="text-xs text-slate-400 leading-relaxed">{isManualKeyMode ? 'Complete check-in and issue the hotel’s physical room key. The staff action will be recorded for audit.' : 'Place a blank keycard on the encoder, then click below to encode and check-in.'}</p>
                      </div>
                      <button
                        disabled={earlyFeePending || isDnrBlocked}
                        onClick={handleStartCheckIn}
                        className="w-full h-12 rounded-xl font-bold text-sm text-white bg-blue-600 hover:bg-blue-500 shadow-[0_0_20px_-5px_rgba(59,130,246,0.5)] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-600"
                      >
                        {isManualKeyMode ? 'Complete Check-In' : 'Encode Keycard'} <ArrowRight className="w-4 h-4" />
                      </button>
                      {isDnrBlocked ? (
                        <p className="text-[11px] font-medium text-rose-300">
                          Guest is flagged Do Not Rent. Authorize manager override above to check in.
                        </p>
                      ) : earlyFeePending ? (
                        <p className="text-[11px] font-medium text-amber-300">
                          Resolve the early arrival fee above before checking in.
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              )}

              {(phase === 'READING' || phase === 'ENCODING') && (
                <div className="flex flex-col items-center text-center gap-6 animate-in fade-in duration-300">
                  <div className="relative w-24 h-24">
                    <div className="absolute inset-0 bg-blue-500/15 rounded-full animate-ping" />
                    <div className="relative w-full h-full bg-blue-500/10 border border-blue-500/20 rounded-full flex items-center justify-center shadow-[0_0_30px_-8px_rgba(59,130,246,0.4)]">
                      <Loader2 className="h-10 w-10 text-blue-400 animate-spin" />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-white mb-2">
                      {phase === 'READING' && 'Reading Keycard…'}
                      {phase === 'ENCODING' && (isManualKeyMode ? 'Completing Check-In…' : 'Encoding Keycard…')}
                    </h3>
                    <p className="text-sm text-slate-400 font-medium">{isManualKeyMode ? 'Record the issued physical room key.' : 'Please do not remove the card'}</p>
                  </div>
                </div>
              )}

              {phase === 'OVERWRITE_CONFIRM' && (
                <div className="flex flex-col items-center text-center gap-5 animate-in slide-in-from-bottom-4 duration-300">
                  <div className="w-16 h-16 bg-amber-500/10 border border-amber-500/20 rounded-full flex items-center justify-center mb-2">
                    <AlertCircle className="h-8 w-8 text-amber-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white mb-3">Active Card Detected</h3>
                    <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-xl text-left text-sm mb-6">
                      <p className="font-bold text-amber-300 mb-2">This card is currently active:</p>
                      <ul className="space-y-1.5 text-amber-400/80">
                        <li>• Room {existingCardData?.roomNo}</li>
                        <li>• Expires {format(new Date(existingCardData?.checkOut), 'PPP p')}</li>
                      </ul>
                    </div>
                  </div>
                  <div className="flex gap-3 w-full">
                    <button onClick={() => setPhase('IDLE')} className="flex-1 h-12 rounded-xl font-bold text-sm text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all">
                      Cancel
                    </button>
                    <button onClick={() => executeCheckInEncoding()} className="flex-1 h-12 rounded-xl font-bold text-sm text-amber-950 bg-amber-500 hover:bg-amber-400 shadow-[0_0_20px_-5px_rgba(245,158,11,0.4)] transition-all">
                      Overwrite Card
                    </button>
                  </div>
                </div>
              )}

              {phase === 'SUCCESS' && (
                <div className="flex flex-col items-center text-center gap-6 animate-in zoom-in-95 duration-300">
                  <div className="relative w-24 h-24">
                    <div className="absolute inset-0 bg-emerald-500/10 rounded-full" />
                    <div className="relative w-full h-full bg-emerald-500/10 border border-emerald-500/20 rounded-full flex items-center justify-center shadow-[0_0_30px_-5px_rgba(16,185,129,0.3)]">
                      <CheckCircle2 className="h-10 w-10 text-emerald-400" />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-2xl font-black text-white mb-2">Check-In Complete</h3>
                    <p className="text-slate-400 text-sm max-w-[260px] leading-relaxed">{guestName} has been checked in and {isManualKeyMode ? 'the manually issued room key has been recorded.' : 'the keycard is ready.'}</p>
                  </div>

                  <div className="w-full p-3 rounded-xl bg-white/[0.04] border border-white/8 flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2 text-slate-400">
                      <Printer className="w-4 h-4" />
                      <span className="font-medium">
                        {printStatus === 'PRINTING' && 'Printing Registration Card…'}
                        {printStatus === 'SUCCESS' && 'Registration Card Printed'}
                        {printStatus === 'FAILED' && 'Printer Unavailable'}
                        {printStatus === 'IDLE' && 'Print Skipped'}
                      </span>
                    </div>
                    {printStatus === 'FAILED' && (
                      <button onClick={triggerPrint} className="text-xs font-bold text-blue-400 hover:text-blue-300 transition-colors">Retry</button>
                    )}
                  </div>

                  <div className="flex gap-3 w-full">
                    <button onClick={() => router.push(`/frontdesk/reservations/${reservation.id}`)} className="flex-[2] h-12 rounded-xl font-bold text-sm text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 transition-all">
                      View Folio
                    </button>
                    <button onClick={() => onOpenChange(false)} className="flex-[3] h-12 rounded-xl font-bold text-sm text-white bg-blue-600 hover:bg-blue-500 transition-all">
                      Done
                    </button>
                  </div>
                </div>
              )}

              {phase === 'FAILED' && (
                <div className="flex flex-col items-center text-center gap-5 animate-in slide-in-from-bottom-4 duration-300">
                  <div className="w-20 h-20 bg-red-500/10 border border-red-500/20 rounded-full flex items-center justify-center">
                    <AlertCircle className="h-9 w-9 text-red-400" />
                  </div>
                  <div className="max-w-[300px]">
                    <h3 className="text-xl font-bold text-white mb-3">Check-In Failed</h3>
                    <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-sm text-red-300 text-left break-words leading-relaxed">{errorMsg}</div>
                  </div>
                  <div className="flex gap-3 w-full">
                    <button onClick={() => onOpenChange(false)} className="flex-1 h-12 rounded-xl font-bold text-sm text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all">Cancel</button>
                    <button onClick={() => setPhase('IDLE')} className="flex-1 h-12 rounded-xl font-bold text-sm text-white bg-blue-600 hover:bg-blue-500 border border-blue-500 transition-all">Try Again</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
      
      {folio && (
        <FrontDeskAddPaymentDialog
          open={isCollectDepositOpen}
          onOpenChange={setIsCollectDepositOpen}
          folio={folio}
          initialAmount={Math.max(0, expectedCost - availableCredit)}
          mode="deposit"
          onPaymentSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['reservation', reservationId] });
            setIsCollectDepositOpen(false);
          }}
        />
      )}

      <BypassCheckInModal 
        isOpen={showManagerOverride} 
        propertyId={propertyId}
        onAuthorized={handleOverrideAuthorized} 
        onClose={() => setShowManagerOverride(false)} 
      />
      <FrontDeskPromptDialog
        open={emergencyReasonOpen}
        onOpenChange={setEmergencyReasonOpen}
        title="Register emergency check-in"
        description="Record why this online emergency check-in is required. The reason will be retained in the operational audit trail."
        label="Emergency check-in reason"
        initialValue="Emergency front-desk operation during desktop outage."
        minLength={10}
        confirmLabel="Register check-in"
        onConfirm={requestEmergencyCheckIn}
      />
    </Dialog>
  );
}
