'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Dialog, DialogContent, DialogFooter, DialogClose
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { format, startOfDay } from 'date-fns';
import { Loader2, CheckCircle2, AlertCircle, CalendarClock, ArrowRight, CreditCard, Monitor } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatRoomNumber } from '@/lib/format-room';
import {
  FRONTDESK_DIALOG_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';
import { FrontDeskReviewDialog } from './FrontDeskActionDialog';
import { useGuestAccessMode } from './useGuestAccessMode';

interface FrontDeskExtendStayDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  reservation: any;
  correctionMode?: boolean;
}

export function FrontDeskExtendStayDialog({ open, onOpenChange, reservation, correctionMode = false }: FrontDeskExtendStayDialogProps) {
  const router = useRouter();

  const [phase, setPhase] = useState<'SELECT' | 'CARD_UPDATE_REQUIRED' | 'PREVIEW' | 'PROCESSING' | 'PROMPT_ENCODE' | 'ENCODING' | 'SUCCESS' | 'FAILED'>('SELECT');
  const [newCheckoutDate, setNewCheckoutDate] = useState<Date | undefined>(undefined);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [previewData, setPreviewData] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [extensionApplied, setExtensionApplied] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionReviewOpen, setCorrectionReviewOpen] = useState(false);

  const currentCheckOut = new Date(reservation.checkOut);
  const minDate = startOfDay(correctionMode ? new Date(reservation.checkIn) : currentCheckOut);

  // Reset state on open
  useEffect(() => {
    if (open) {
      setPhase('SELECT');
      setNewCheckoutDate(undefined);
      setPreviewData(null);
      setErrorMsg(null);
      setExtensionApplied(false);
      setCorrectionReason('');
    }
  }, [open]);

  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { isManualKeyMode } = useGuestAccessMode(reservation?.propertyId);

  const handlePreview = async () => {
    if (!newCheckoutDate) return;
    setPhase('PROCESSING');
    setErrorMsg(null);
    try {
      const res = await provider.reservations.previewExtendStay(reservation.id, newCheckoutDate.toISOString());
      if (!res.success) { setPhase('FAILED'); setErrorMsg(res.error?.message || res.error || 'Preview failed'); return; }
      setPreviewData(res.data);
      setPhase('PREVIEW');
    } catch (err: unknown) {
      setPhase('FAILED');
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    }
  };

  const handleEncodeCard = async () => {
    if (isManualKeyMode) {
      setPhase('SUCCESS');
      router.refresh();
      return;
    }
    if (!isDesktopMode) {
      setPhase('CARD_UPDATE_REQUIRED');
      return;
    }
    setPhase('ENCODING');
    setErrorMsg(null);
    try {
      const roomId = reservation.reservationRooms?.[0]?.room?.id
        || reservation.reservationRooms?.[0]?.roomId
        || reservation.roomId;
      if (!roomId) throw new Error('Stay extended, but no assigned room was found for keycard encoding.');

      const encodeResult = await provider.keycards.encode(roomId, '', reservation.id);
      if (!encodeResult?.success || encodeResult?.error) {
        throw new Error(encodeResult?.error?.message || encodeResult?.error || 'Keycard encoding failed.');
      }

      setPhase('SUCCESS');
      router.refresh();
    } catch (err: unknown) {
      setPhase('FAILED');
      setErrorMsg(err instanceof Error ? err.message : 'Keycard encoding failed');
    }
  };

  const handleConfirmExtend = async () => {
    if (!newCheckoutDate) return;
    setPhase('PROCESSING');
    setErrorMsg(null);
    try {
      const res = await provider.reservations.extendStay(reservation.id, newCheckoutDate.toISOString());
      if (!res.success) { setPhase('FAILED'); setErrorMsg(res.error?.message || res.error || 'Extension failed'); return; }
      setExtensionApplied(true);
      setPhase(isManualKeyMode ? 'SUCCESS' : isDesktopMode ? 'PROMPT_ENCODE' : 'CARD_UPDATE_REQUIRED');
      if (!isDesktopMode || isManualKeyMode) router.refresh();
    } catch (err: unknown) {
      setPhase('FAILED');
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    }
  };

  const handleCorrectCheckout = async () => {
    if (!newCheckoutDate || correctionReason.trim().length < 3) return;
    setPhase('PROCESSING');
    setErrorMsg(null);
    try {
      const res = await provider.reservations.update(reservation.id, {
        checkOut: newCheckoutDate.toISOString(),
        correctionReason: correctionReason.trim(),
      });
      if (!res.success) {
        setPhase('FAILED');
        setErrorMsg(res.error?.message || res.error || 'Checkout correction failed');
        return;
      }
      setPhase('SUCCESS');
      router.refresh();
    } catch (err: unknown) {
      setPhase('FAILED');
      setErrorMsg(err instanceof Error ? err.message : 'Checkout correction failed');
    }
  };

  const requestCorrectionReview = () => {
    if (!newCheckoutDate || correctionReason.trim().length < 3) return;
    setCorrectionReviewOpen(true);
  };

  const formatMoney = (amount: number, currency?: string | null) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: currency || 'NGN', maximumFractionDigits: 0 }).format(amount);

  return (
    <>
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if ((phase === 'PROCESSING' || phase === 'ENCODING') && !val) return;
        onOpenChange(val);
      }}
    >
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-[580px] flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<CalendarClock className="w-5 h-5" />}
          eyebrow="Stay Extension"
          title="Extend Stay"
          subtitle={`Adjust check-out date for room ${formatRoomNumber(reservation.reservationRooms?.[0]?.room?.number || reservation.roomNumber)}`}
          tone="cyan"
          onClose={() => {
            if (phase !== 'PROCESSING' && phase !== 'ENCODING') onOpenChange(false);
          }}
        />

        <div className="px-6 py-6 overflow-y-auto flex-1">
          {phase === 'CARD_UPDATE_REQUIRED' ? (
            <div className="flex flex-col items-center justify-center py-6 text-center space-y-5">
              <div className="w-20 h-20 rounded-full bg-amber-500/15 border border-amber-400/25 flex items-center justify-center">
                <Monitor className="h-9 w-9 text-amber-300" />
              </div>
              <div className="space-y-2 max-w-[380px]">
                <h3 className="text-xl font-bold text-white">Use the LodgeCore Desktop terminal</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  The stay dates and folio have been updated. {isManualKeyMode ? 'Issue or update the hotel’s physical room key according to your property procedure.' : 'The guest’s physical keycard must now be updated from the offline desktop terminal at the front desk.'}
                </p>
              </div>
              <FrontDeskModalCallout tone="amber" className="text-left max-w-[440px]">
                {isManualKeyMode ? 'No encoder is required for this property. The extension is recorded and staff can issue the replacement key manually.' : 'Open LodgeCore Desktop on the computer connected to the keycard encoder and use Extend Stay to update the guest&apos;s keycard.'}
              </FrontDeskModalCallout>
            </div>
          ) : phase === 'SELECT' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between p-4 bg-[#14161D] rounded-2xl border border-white/[0.08]">
                <div>
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Current Check-Out</p>
                  <p className="font-semibold text-white text-sm sm:text-base">{format(currentCheckOut, 'EEEE, MMM do, yyyy')}</p>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-500 shrink-0" />
                <div className="text-right">
                  <p className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider mb-1">New Check-Out</p>
                  <p className="font-semibold text-white text-sm sm:text-base">
                    {newCheckoutDate ? format(newCheckoutDate, 'EEEE, MMM do, yyyy') : 'Select date'}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-300">{correctionMode ? 'Select Correct Check-Out Date' : 'Select New Check-Out Date'}</label>
                <div className="w-full">
                  <DatePicker
                    value={newCheckoutDate}
                    onChange={setNewCheckoutDate}
                    placeholder="Pick a date..."
                    disabledDays={(date) => date <= minDate}
                    className="h-11 rounded-xl border-white/[0.1] bg-[#14161D] text-[#F8F6F0] hover:bg-[#191C26]"
                  />
                </div>
                <p className="text-xs text-slate-400">{correctionMode ? 'Only future, unbilled date corrections are allowed.' : 'Must be after the current check-out date.'}</p>
              </div>
              {correctionMode && (
                <div className="space-y-2.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-300">Correction reason</label>
                  <Input
                    value={correctionReason}
                    onChange={(event) => setCorrectionReason(event.target.value)}
                    placeholder="Front Desk selected the wrong future date"
                    disabled={phase !== 'SELECT'}
                    className="h-11 rounded-xl border-white/[0.1] bg-[#14161D] text-[#F8F6F0]"
                  />
                </div>
              )}
            </div>
          )}

          {phase === 'PREVIEW' && previewData && (
            <div className="space-y-5">
              <div className="border border-white/[0.08] bg-[#14161D] rounded-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-white/[0.08] bg-white/[0.02] flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-cyan-300" />
                  <span className="font-semibold text-sm text-white">Financial Summary</span>
                </div>
                <div className="p-5 space-y-4">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-slate-400 font-medium">Additional Nights</span>
                    <span className="font-bold text-cyan-200 bg-cyan-500/15 border border-cyan-400/25 px-2.5 py-0.5 rounded-lg tabular-nums">{previewData.additionalNights}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-slate-400 font-medium">Rate per Night</span>
                    <span className="font-semibold text-white tabular-nums">{formatMoney(Number(previewData.ratePerNight), previewData.currency)}</span>
                  </div>
                  <div className="border-t border-white/[0.08] pt-4 mt-2 flex justify-between items-center">
                    <span className="font-bold text-slate-200">Total Additional Charge</span>
                    <span className="font-black text-xl text-emerald-300 tabular-nums">{formatMoney(previewData.additionalCharge, previewData.currency)}</span>
                  </div>
                </div>
              </div>

              <FrontDeskModalCallout tone="amber" icon={<AlertCircle className="w-4 h-4" />}>
                This amount is an estimate. Room charges for the extended nights will be posted during Night Audit. {isManualKeyMode ? 'Update the physical room key manually if required.' : 'You will encode the updated keycard next.'}
              </FrontDeskModalCallout>
            </div>
          )}

          {isDesktopMode && !isManualKeyMode && phase === 'PROMPT_ENCODE' && (
            <div className="flex flex-col items-center py-8 space-y-4 text-center">
              <div className="w-16 h-16 bg-cyan-500/15 border border-cyan-400/25 rounded-full flex items-center justify-center">
                <CreditCard className="w-8 h-8 text-cyan-300" />
              </div>
              <div>
                <p className="font-bold text-xl text-white tracking-tight">Stay Extended</p>
                <p className="text-slate-400 text-sm mt-2 max-w-[300px] mx-auto leading-relaxed">
                  Please place the guest&apos;s keycard on the encoder to update their check-out time.
                </p>
              </div>
            </div>
          )}

          {(phase === 'PROCESSING' || phase === 'ENCODING') && (
            <div className="flex flex-col items-center justify-center py-12 space-y-4">
              <Loader2 className="w-10 h-10 text-cyan-400 animate-spin" />
              <p className="text-sm font-medium text-slate-300">
                {phase === 'ENCODING' ? 'Place the guest card on the encoder to update its checkout time...' : 'Processing extension...'}
              </p>
            </div>
          )}

          {phase === 'SUCCESS' && (
            <div className="flex flex-col items-center py-8 space-y-4 text-center">
              <div className="w-16 h-16 bg-emerald-500/15 border border-emerald-400/25 rounded-full flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-300" />
              </div>
              <div>
                <p className="font-bold text-xl text-white tracking-tight">{correctionMode ? 'Checkout corrected' : 'Stay Extended!'}</p>
                <p className="text-slate-400 text-sm mt-2 max-w-[300px] mx-auto leading-relaxed">
                  {correctionMode ? 'The future checkout date was corrected. No financial adjustment was created.' : `The reservation has been successfully extended and ${isManualKeyMode ? 'the manual room-key procedure is complete.' : 'the keycard updated.'}`}
                </p>
              </div>
            </div>
          )}

          {phase === 'FAILED' && (
            <div className="flex flex-col items-center py-8 space-y-4 text-center">
              <div className="w-16 h-16 bg-rose-500/15 border border-rose-400/25 rounded-full flex items-center justify-center">
                <AlertCircle className="w-8 h-8 text-rose-300" />
              </div>
              <div>
                <p className="font-bold text-xl text-white tracking-tight">Extension Failed</p>
                <p className="text-rose-300 text-sm font-medium mt-2 max-w-[320px] mx-auto leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          )}
        </div>

        <div className="bg-[#080e1c] px-6 py-4 border-t border-white/[0.08] shrink-0">
          <DialogFooter className="flex w-full sm:justify-between gap-2">
            {phase === 'CARD_UPDATE_REQUIRED' && (
              <Button onClick={() => onOpenChange(false)} className="w-full rounded-xl h-11 font-bold bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B]">
                Close
              </Button>
            )}
            {phase === 'SELECT' && (
              <>
                <DialogClose render={
                  <Button variant="outline" className="rounded-xl h-11 px-6 font-semibold border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white">Cancel</Button>
                } />
                <Button
                  onClick={correctionMode ? requestCorrectionReview : handlePreview}
                  disabled={!newCheckoutDate || newCheckoutDate <= minDate || (correctionMode && correctionReason.trim().length < 3)}
                  className="rounded-xl h-11 px-6 font-bold bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] ml-auto"
                >
                  {correctionMode ? 'Save Correction' : 'Calculate Charges'}
                </Button>
              </>
            )}
            {phase === 'PREVIEW' && (
              <>
                <Button variant="outline" onClick={() => setPhase('SELECT')} className="rounded-xl h-11 px-6 font-semibold border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white">Back</Button>
                <Button onClick={handleConfirmExtend} className="rounded-xl h-11 px-6 font-semibold bg-emerald-600 hover:bg-emerald-500 text-white ml-auto">
                  Confirm Extension
                </Button>
              </>
            )}
            {isDesktopMode && !isManualKeyMode && phase === 'PROMPT_ENCODE' && (
              <>
                <DialogClose render={
                  <Button variant="outline" className="rounded-xl h-11 px-6 font-semibold border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white">Skip / Do Later</Button>
                } />
                <Button onClick={handleEncodeCard} className="rounded-xl h-11 px-6 font-bold bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] ml-auto">
                  Encode Key Card
                </Button>
              </>
            )}
            {phase === 'FAILED' && (
              <>
                <DialogClose render={
                  <Button variant="outline" className="rounded-xl h-11 px-6 font-semibold border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white">Close</Button>
                } />
                <Button onClick={extensionApplied && !isManualKeyMode ? handleEncodeCard : handlePreview} className="rounded-xl h-11 px-6 font-bold bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] ml-auto">
                  {extensionApplied && !isManualKeyMode ? 'Retry Keycard' : 'Try Again'}
                </Button>
              </>
            )}
            {isDesktopMode && phase === 'SUCCESS' && (
              <DialogClose render={
                <Button className="w-full rounded-xl h-11 font-semibold bg-emerald-600 hover:bg-emerald-500 text-white">
                  Done
                </Button>
              } />
            )}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
    <FrontDeskReviewDialog
      open={correctionReviewOpen}
      onOpenChange={setCorrectionReviewOpen}
      title="Review checkout correction"
      subtitle="Confirm the future date before the correction is written to the reservation and sync audit."
      tone="warning"
      items={[
        { label: 'Guest', value: `${reservation.primaryGuest?.firstName || ''} ${reservation.primaryGuest?.lastName || ''}`.trim() || 'Guest' },
        { label: 'Current checkout', value: format(currentCheckOut, 'EEE, MMM d, yyyy') },
        { label: 'Corrected checkout', value: newCheckoutDate ? format(newCheckoutDate, 'EEE, MMM d, yyyy') : 'Not selected', tone: 'positive' },
        { label: 'Reason', value: correctionReason.trim() },
      ]}
      note="No charge or refund will be created. The correction is allowed only while the corrected date is future and the stay has no posted room or tax charges."
      confirmLabel="Save checkout correction"
      onConfirm={handleCorrectCheckout}
    />
    </>
  );
}
