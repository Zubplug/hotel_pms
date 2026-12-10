'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import { formatRoomNumber } from '@/lib/format-room';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_TEXTAREA_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalField,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';
import { FrontDeskReviewDialog } from './FrontDeskActionDialog';

interface FrontDeskCancelReservationDialogProps {
  reservation: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function FrontDeskCancelReservationDialog({ reservation, open, onOpenChange }: FrontDeskCancelReservationDialogProps) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);

  const { provider } = useLodgeCoreProvider();

  const cancelMutation = useMutation({
    mutationFn: async () => {
      const res = await provider.reservations.cancel(reservation.id, reason);
      if (!res.success) {
        throw new Error(res.error?.message || res.error || 'Failed to cancel reservation');
      }
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] });
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard'] });
      showActionSuccess({ title: 'Reservation cancelled successfully', description: `Room ${formatRoomNumber(room?.number || '')} has been released.` });
      onOpenChange(false);
      setReason('');
    },
    onError: (err: Error) => {
      setError(err.message);
    }
  });

  const resRoom = reservation.reservationRooms?.[0];
  const room = resRoom?.room;
  const guest = reservation.primaryGuest;

    return (
      <>
      <Dialog open={open} onOpenChange={(val) => {
      if (!cancelMutation.isPending) {
        onOpenChange(val);
        if (!val) {
          setError('');
          setReason('');
        }
      }
    }}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-[540px] flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<AlertCircle className="w-5 h-5" />}
          eyebrow="Destructive Action"
          title="Cancel Reservation?"
          subtitle="This cannot be undone. Room inventory will be released immediately."
          tone="rose"
          onClose={() => { if (!cancelMutation.isPending) onOpenChange(false); }}
        />

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          <div className="bg-[#14161D] rounded-xl p-4 border border-white/[0.08] space-y-1.5">
            <p className="font-bold text-white">{guest?.firstName} {guest?.lastName}</p>
            <p className="text-xs font-mono text-slate-400">Confirmation #{reservation.confirmationNumber}</p>
            <p className="text-xs text-slate-300">Room {formatRoomNumber(room?.number) || 'Unassigned'} · {room?.roomType?.name || 'Standard'}</p>
            <p className="text-xs text-slate-400">
              {resRoom?.checkIn ? format(new Date(resRoom.checkIn), 'MMM d, yyyy') : 'N/A'} -&gt; {resRoom?.checkOut ? format(new Date(resRoom.checkOut), 'MMM d, yyyy') : 'N/A'}
            </p>
          </div>

          <FrontDeskModalField label="Cancellation Reason" required>
            <Textarea
              placeholder="e.g. Guest requested cancellation over phone"
              className={`${FRONTDESK_TEXTAREA_CLASS} resize-none h-24`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={cancelMutation.isPending}
            />
          </FrontDeskModalField>

          {error && (
            <FrontDeskModalCallout tone="rose">{error}</FrontDeskModalCallout>
          )}
        </div>

        <DialogFooter className="bg-[#080e1c] px-6 py-4 border-t border-white/[0.08] shrink-0 gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={cancelMutation.isPending}
            className="h-10 rounded-xl font-medium border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            Keep Reservation
          </Button>
          <Button
            variant="destructive"
            onClick={() => setReviewOpen(true)}
            disabled={cancelMutation.isPending || reason.trim().length < 3}
            className="h-10 rounded-xl font-bold px-6 bg-rose-600 hover:bg-rose-500 text-white"
          >
            {cancelMutation.isPending ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Cancelling...</>
            ) : (
              'Cancel Reservation'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <FrontDeskReviewDialog
      open={reviewOpen}
      onOpenChange={setReviewOpen}
      title="Review reservation cancellation"
      subtitle="This releases the reservation and room inventory immediately."
      tone="danger"
      items={[
        { label: 'Guest', value: `${guest?.firstName || ''} ${guest?.lastName || ''}`.trim() || 'Guest' },
        { label: 'Confirmation', value: reservation.confirmationNumber || '—' },
        { label: 'Room', value: formatRoomNumber(room?.number) || 'Unassigned' },
        { label: 'Stay', value: `${resRoom?.checkIn ? format(new Date(resRoom.checkIn), 'MMM d, yyyy') : 'N/A'} → ${resRoom?.checkOut ? format(new Date(resRoom.checkOut), 'MMM d, yyyy') : 'N/A'}` },
        { label: 'Reason', value: reason.trim() },
      ]}
      note="Cancellation cannot be undone from this screen. Any deposit, refund, or financial exception remains subject to the property's approval workflow."
      confirmLabel="Cancel reservation"
      onConfirm={async () => { await cancelMutation.mutateAsync(); }}
    />
      </>
  );
}
