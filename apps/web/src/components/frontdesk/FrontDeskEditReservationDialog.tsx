'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '@/components/ui/dialog';
import { Edit3, Loader2 } from 'lucide-react';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_TEXTAREA_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalField,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';

interface FrontDeskEditReservationDialogProps {
  reservation: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function FrontDeskEditReservationDialog({ reservation, open, onOpenChange }: FrontDeskEditReservationDialogProps) {
  const queryClient = useQueryClient();
  
  const resRoom = reservation.reservationRooms?.[0];
  const [checkIn, setCheckIn] = useState(resRoom?.checkIn ? new Date(resRoom.checkIn).toISOString().split('T')[0] : '');
  const [checkOut, setCheckOut] = useState(resRoom?.checkOut ? new Date(resRoom.checkOut).toISOString().split('T')[0] : '');
  const [adults, setAdults] = useState(reservation.adults?.toString() || '1');
  const [children, setChildren] = useState(reservation.children?.toString() || '0');
  const [specialRequests, setSpecialRequests] = useState(reservation.specialRequests || '');
  const [error, setError] = useState('');

  const { provider } = useLodgeCoreProvider();

  const editMutation = useMutation({
    mutationFn: async () => {
      const payload = { 
        checkIn: new Date(checkIn).toISOString(),
        checkOut: new Date(checkOut).toISOString(),
        adults: parseInt(adults),
        children: parseInt(children),
        specialRequests
      };
      
      const res = await provider.reservations.update(reservation.id, payload);
      if (!res.success) {
        throw new Error(res.error?.message || res.error || 'Failed to update reservation');
      }
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] });
      showActionSuccess({ title: 'Reservation updated successfully', description: 'The stay details are now up to date.' });
      onOpenChange(false);
    },
    onError: (err: Error) => {
      setError(err.message);
    }
  });

  const resetForm = () => {
    setCheckIn(resRoom?.checkIn ? new Date(resRoom.checkIn).toISOString().split('T')[0] : '');
    setCheckOut(resRoom?.checkOut ? new Date(resRoom.checkOut).toISOString().split('T')[0] : '');
    setAdults(reservation.adults?.toString() || '1');
    setChildren(reservation.children?.toString() || '0');
    setSpecialRequests(reservation.specialRequests || '');
    setError('');
  };

  return (
    <Dialog open={open} onOpenChange={(val) => {
      if (!editMutation.isPending) {
        onOpenChange(val);
        if (val) resetForm();
      }
    }}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-[560px] flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<Edit3 className="w-5 h-5" />}
          eyebrow="Reservation Edit"
          title="Edit Details"
          subtitle={`Update reservation details for ${reservation.primaryGuest?.firstName || 'Guest'}`}
          tone="indigo"
          onClose={() => { if (!editMutation.isPending) onOpenChange(false); }}
        />

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          <div className="grid grid-cols-2 gap-4">
            <FrontDeskModalField label="Check-In">
              <Input
                type="date"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
                disabled={editMutation.isPending}
                className={FRONTDESK_INPUT_CLASS}
              />
            </FrontDeskModalField>
            <FrontDeskModalField label="Check-Out">
              <Input
                type="date"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                disabled={editMutation.isPending}
                className={FRONTDESK_INPUT_CLASS}
              />
            </FrontDeskModalField>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FrontDeskModalField label="Adults">
              <Input
                type="number"
                min="1"
                value={adults}
                onChange={(e) => setAdults(e.target.value)}
                disabled={editMutation.isPending}
                className={`${FRONTDESK_INPUT_CLASS} tabular-nums`}
              />
            </FrontDeskModalField>
            <FrontDeskModalField label="Children">
              <Input
                type="number"
                min="0"
                value={children}
                onChange={(e) => setChildren(e.target.value)}
                disabled={editMutation.isPending}
                className={`${FRONTDESK_INPUT_CLASS} tabular-nums`}
              />
            </FrontDeskModalField>
          </div>

          <FrontDeskModalField label="Special Requests">
            <Textarea
              placeholder="Any special requests or notes"
              className={`${FRONTDESK_TEXTAREA_CLASS} resize-none h-24`}
              value={specialRequests}
              onChange={(e) => setSpecialRequests(e.target.value)}
              disabled={editMutation.isPending}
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
            disabled={editMutation.isPending}
            className="h-10 rounded-xl font-medium border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            Cancel
          </Button>
          <Button
            onClick={() => editMutation.mutate()}
            disabled={editMutation.isPending || !checkIn || !checkOut}
            className="h-10 rounded-xl font-bold px-6 bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B]"
          >
            {editMutation.isPending ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Saving...</>
            ) : (
              'Save Changes'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
