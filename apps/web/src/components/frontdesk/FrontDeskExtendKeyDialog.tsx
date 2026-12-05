'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogContent,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Loader2, AlertCircle, CheckCircle2, ArrowRight, KeySquare } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatRoomNumber } from '@/lib/format-room';
import {
  FRONTDESK_DIALOG_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';
import { useGuestAccessMode } from './useGuestAccessMode';

interface FrontDeskExtendKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  reservation: any;
}

export function FrontDeskExtendKeyDialog({ open, onOpenChange, reservation }: FrontDeskExtendKeyDialogProps) {
  const router = useRouter();
  const { provider } = useLodgeCoreProvider();
  const { isManualKeyMode } = useGuestAccessMode(reservation?.propertyId);
  
  const [phase, setPhase] = useState<'IDLE' | 'READING' | 'ENCODING' | 'SUCCESS' | 'FAILED'>('IDLE');
  const [readOperationId, setReadOperationId] = useState<string | null>(null);
  const [encodeOperationId, setEncodeOperationId] = useState<string | null>(null);
  const [hardwareStatus, setHardwareStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Reset state when opened
  useEffect(() => {
    if (open) {
      setPhase('IDLE');
      setReadOperationId(null);
      setEncodeOperationId(null);
      setErrorMsg(null);
      setHardwareStatus('');
    }
  }, [open]);

  // Polling Effect for Reading
  useEffect(() => {
    if (phase !== 'READING' || !readOperationId) return;

    const interval = setInterval(async () => {
      try {
        const data = await provider.hardware.poll(readOperationId);
        if (!data || data.error) throw new Error('Failed to poll operation status');
        
        const op = data.data.operation;
        const status = op.status;
        
        setHardwareStatus(status);

        if (status === 'SUCCESS' || status === 'COMPLETED') {
          // Card read successfully. Proceed to Encode.
          executeEncodeCard(readOperationId);
        } else if (status === 'FAILED') {
          setPhase('FAILED');
          setErrorMsg(op.errorMessage || 'Hardware agent failed to read the card.');
        }
      } catch (err) {
        console.error(err);
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [phase, readOperationId]);

  // Polling Effect for Encoding
  useEffect(() => {
    if (phase !== 'ENCODING' || !encodeOperationId) return;

    const interval = setInterval(async () => {
      try {
        const data = await provider.hardware.poll(encodeOperationId);
        if (!data || data.error) throw new Error('Failed to poll operation status');
        
        const status = data.data.operation.status;
        
        setHardwareStatus(status);

        if (status === 'SUCCESS' || status === 'COMPLETED') {
          setPhase('SUCCESS');
          router.refresh();
        } else if (status === 'FAILED') {
          setPhase('FAILED');
          setErrorMsg(data.data.operation.errorMessage || 'Hardware agent failed to encode the card.');
        }
      } catch (err) {
        console.error(err);
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [phase, encodeOperationId, router]);

  const handleStartExtension = async () => {
    if (isManualKeyMode) {
      setErrorMsg(null);
      setPhase('SUCCESS');
      return;
    }
    try {
      setPhase('READING');
      setHardwareStatus('STARTING');
      setErrorMsg(null);

      const data = await provider.keycards.read();

      if (!data || data.error) {
        setPhase('FAILED');
        setErrorMsg(data?.error?.message || 'Failed to initiate read card');
        return;
      }

      setReadOperationId(data.data.operation.id);
      setHardwareStatus(data.data.operation.status);
    } catch (err: unknown) {
      setPhase('FAILED');
      setErrorMsg(err instanceof Error ? err.message : 'Network error occurred');
    }
  };

  const executeEncodeCard = async (readOpId: string) => {
    try {
      setPhase('ENCODING');
      setHardwareStatus('VERIFYING_CARD');
      setErrorMsg(null);

      const roomId = reservation?.reservationRooms?.[0]?.room?.id;
      if (!roomId) {
        setPhase('FAILED');
        setErrorMsg('Reservation has no assigned room.');
        return;
      }

      const data = await provider.keycards.encode(roomId, '', reservation.id);

      if (!data || data.error) {
        setPhase('FAILED');
        setErrorMsg(data?.error?.message || 'Failed to initiate encode.');
        return;
      }

      setEncodeOperationId(data.data.operation.id);
      setHardwareStatus(data.data.operation.status);
    } catch (err: unknown) {
      setPhase('FAILED');
      setErrorMsg(err instanceof Error ? err.message : 'Network error occurred');
    }
  };

  const getStatusText = () => {
    switch (hardwareStatus) {
      case 'QUEUED':
        return 'Command sent to queue...';
      case 'DISPATCHING':
        return 'Waiting for Windows Agent to pick up...';
      case 'WAITING_FOR_CARD':
        return 'Please place the guest\'s current card on the USB Encoder now.';
      case 'CARD_DETECTED':
        return 'Card detected. Processing...';
      case 'VERIFYING_CARD':
        return 'Verifying card belongs to correct room...';
      case 'ENCODING':
        return 'Writing new expiration date to card...';
      default:
        return hardwareStatus || 'Initializing...';
    }
  };

  const roomName = formatRoomNumber(reservation?.reservationRooms?.[0]?.room?.number) || 'Unassigned';

  return (
    <Dialog open={open} onOpenChange={(val) => {
      // Prevent closing by clicking outside while encoding or reading
      if ((phase === 'ENCODING' || phase === 'READING') && !val) return;
      onOpenChange(val);
    }}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-[540px] flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<KeySquare className="w-5 h-5" />}
          eyebrow={isManualKeyMode ? 'Manual Room Access' : 'Hardware Keycard'}
          title={isManualKeyMode ? 'Confirm Room-Key Extension' : 'Extend Key Card'}
          subtitle={isManualKeyMode ? 'Record the extended stay and update the physical key at the desk' : 'Update the physical access card expiration'}
          tone="cyan"
          onClose={() => { if (phase !== 'ENCODING' && phase !== 'READING') onOpenChange(false); }}
        />

        <div className="p-6 sm:p-7 min-h-[290px] flex flex-col justify-center overflow-y-auto flex-1">

          {phase === 'IDLE' && (
            <div className="w-full max-w-sm mx-auto space-y-6">
              <div className="bg-[#14161D] rounded-2xl border border-white/[0.08] p-5 text-center">
                <div className="w-12 h-12 bg-cyan-500/15 border border-cyan-400/25 rounded-full flex items-center justify-center text-base font-bold text-cyan-200 mx-auto mb-3">
                  {reservation?.primaryGuest?.firstName?.[0]}{reservation?.primaryGuest?.lastName?.[0]}
                </div>
                <h3 className="text-base font-bold text-white">
                  {reservation?.primaryGuest?.firstName} {reservation?.primaryGuest?.lastName}
                </h3>
                <p className="text-slate-400 text-xs font-medium mt-0.5">Room {roomName}</p>
              </div>

              <div className="text-center space-y-1.5">
                <h3 className="text-base font-bold text-white">{isManualKeyMode ? 'Update the physical room key' : 'Place Card on Encoder'}</h3>
                <p className="text-slate-400 max-w-[300px] mx-auto text-xs sm:text-sm leading-relaxed">
                  {isManualKeyMode ? 'No encoder is configured for this property. Confirm the stay extension, then issue or update the physical key according to hotel procedure.' : 'Place the current physical room key on the USB hardware encoder to verify and update it.'}
                </p>
              </div>

              <div className="flex gap-3">
                <Button variant="outline" className="flex-1 h-11 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white font-semibold" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button onClick={handleStartExtension} className="flex-1 h-11 rounded-xl bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] text-sm font-bold shadow-[0_10px_24px_rgba(229,193,123,0.28)]">
                  {isManualKeyMode ? 'Confirm Extension' : 'Update Key'} <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </div>
          )}

          {(phase === 'READING' || phase === 'ENCODING') && (
            <div className="text-center space-y-5 py-4">
              <div className="relative w-20 h-20 mx-auto">
                <div className="absolute inset-0 bg-cyan-500/20 rounded-full animate-ping" />
                <div className="relative w-full h-full bg-[#14161D] rounded-full border-2 border-sky-400/50 flex items-center justify-center shadow-lg">
                  <Loader2 className="h-8 w-8 text-cyan-300 animate-spin" />
                </div>
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">
                  {phase === 'READING' ? 'Reading Card...' : 'Updating Card...'}
                </h3>
                <p className="text-slate-400 mt-1.5 text-sm">{getStatusText()}</p>
              </div>
            </div>
          )}

          {phase === 'SUCCESS' && (
            <div className="text-center space-y-5 py-4">
              <div className="w-16 h-16 bg-emerald-500/15 border border-emerald-400/25 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8 text-emerald-300" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white mb-1.5">{isManualKeyMode ? 'Stay Extension Recorded' : 'Card Updated Successfully'}</h3>
                <p className="text-slate-400 text-sm max-w-[300px] mx-auto">
                  {isManualKeyMode ? 'The new check-out date is recorded. Issue or update the physical room key at the front desk.' : 'The physical keycard has been updated with the new check-out date and is ready to use.'}
                </p>
              </div>
              <Button onClick={() => onOpenChange(false)} className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold">
                Done
              </Button>
            </div>
          )}

          {phase === 'FAILED' && (
            <div className="text-center space-y-5 py-4">
              <div className="w-16 h-16 bg-rose-500/15 border border-rose-400/25 rounded-full flex items-center justify-center mx-auto">
                <AlertCircle className="h-8 w-8 text-rose-300" />
              </div>
              <h3 className="text-lg font-bold text-white">Hardware Error</h3>
              <FrontDeskModalCallout tone="rose" className="text-left break-words">
                {errorMsg}
              </FrontDeskModalCallout>
              <div className="flex gap-3">
                <Button onClick={() => onOpenChange(false)} variant="outline" className="flex-1 h-11 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] font-semibold">
                  Cancel
                </Button>
                <Button onClick={handleStartExtension} className="flex-1 h-11 rounded-xl bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] font-bold">
                  Try Again
                </Button>
              </div>
            </div>
          )}

        </div>
      </DialogContent>
    </Dialog>
  );
}
