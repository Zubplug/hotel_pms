'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '@/components/ui/dialog';
import { RefreshCw, MapPin, Loader2, Check, Monitor } from 'lucide-react';
import { toast } from 'sonner';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import { FrontDeskReviewDialog } from './FrontDeskActionDialog';
import { useGuestAccessMode } from './useGuestAccessMode';
import {
  FRONTDESK_DIALOG_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';

interface RoomTypePreview {
  id?: string;
  name?: string;
  baseRate?: number | string;
  currency?: string;
}

interface RoomPreview {
  id: string;
  number?: string | number;
  roomTypeId?: string;
  roomType?: RoomTypePreview;
}

interface ReservationRoomPreview {
  checkIn?: string;
  checkOut?: string;
  rateAmount?: number | string;
  room?: RoomPreview;
}

interface ReservationPreview {
  id: string;
  propertyId: string;
  status: string;
  reservationRooms?: ReservationRoomPreview[];
}

interface FrontDeskReassignRoomDialogProps {
  reservation: ReservationPreview;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function FrontDeskReassignRoomDialog({ reservation, open, onOpenChange }: FrontDeskReassignRoomDialogProps) {
  const queryClient = useQueryClient();
  const resRoom = reservation.reservationRooms?.[0];
  const currentRoom = resRoom?.room;
  const currentRate = Number(currentRoom?.roomType?.baseRate || resRoom?.rateAmount || 0);
  const nights = resRoom?.checkIn && resRoom?.checkOut
    ? Math.max(0, Math.ceil((new Date(resRoom.checkOut).getTime() - (reservation.status === 'CHECKED_IN'
      ? Math.max(new Date(resRoom.checkIn).setHours(0, 0, 0, 0), new Date().setHours(0, 0, 0, 0) + 86400000)
      : new Date(resRoom.checkIn).getTime())) / 86400000))
    : 0;
  
  // A checked-in guest is moving for the remaining stay. Using the original
  // check-in date makes an old reservation overlap itself and can hide rooms
  // that are available now. The current night is still part of the stay, so
  // start from today rather than tomorrow (which breaks one-night stays).
  const availabilityStart = reservation.status === 'CHECKED_IN'
    ? new Date(Math.max(
        new Date(resRoom?.checkIn || 0).setHours(0, 0, 0, 0),
        new Date().setHours(0, 0, 0, 0),
      ))
    : (resRoom?.checkIn ? new Date(resRoom.checkIn) : null);
  const checkIn = availabilityStart ? availabilityStart.toISOString().split('T')[0] : '';
  const checkOut = resRoom?.checkOut ? new Date(resRoom.checkOut).toISOString().split('T')[0] : '';

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [upgradeConfirmationOpen, setUpgradeConfirmationOpen] = useState(false);

  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { isManualKeyMode } = useGuestAccessMode(reservation.propertyId);
  // A checked-in guest's room change must use the desktop terminal because
  // the new physical keycard is encoded locally. Network connectivity does
  // not change whether this is a desktop capability.
  const requiresDesktop = !isManualKeyMode && !isDesktopMode && reservation.status === 'CHECKED_IN';

  const { data: availableRooms, isLoading: isLoadingRooms } = useQuery({
    queryKey: ['available-rooms', reservation.propertyId, checkIn, checkOut],
    queryFn: async () => {
      const res = await provider.rooms.getAvailable(reservation.propertyId, '', checkIn, checkOut);
      if (!res.success) throw new Error(res.error?.message || res.error || 'Failed to fetch rooms');
      // The desktop repository and online API already apply the complete
      // sellable-status and date-overlap rules. Do not narrow the result to
      // the literal AVAILABLE status here: CLEAN, INSPECTED and date-scoped
      // RESERVED rooms are valid reassignment targets too.
      return res.data || [];
    },
    enabled: open && !!checkIn && !!checkOut && !requiresDesktop,
  });

  const selectedRoomPreview = availableRooms?.find((r: RoomPreview) => r.id === selectedRoomId);
  const selectedRate = Number(selectedRoomPreview?.roomType?.baseRate || 0);
  const upgradeAmount = Math.max(0, selectedRate - currentRate) * nights;
  const downgradeCredit = Math.max(0, currentRate - selectedRate) * nights;

  const reassignMutation = useMutation({
    mutationFn: async () => {
      if (requiresDesktop) throw new Error('Room changes for checked-in guests must be completed from the offline desktop terminal so the new keycard can be encoded.');
      if (!selectedRoomId) throw new Error('No room selected');
      const selectedRoom = availableRooms?.find((r: RoomPreview) => r.id === selectedRoomId);
      if (!selectedRoom) throw new Error('Invalid room selected');
      const res = await provider.reservations.reassignRoom(reservation.id, { 
        roomId: selectedRoom.id,
        roomTypeId: selectedRoom.roomTypeId,
      });
      if (!res.success) throw new Error(res.error?.message || res.error || 'Failed to reassign room');
      return { data: res.data, roomId: selectedRoom.id };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] });
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard'] });
      showActionSuccess({ title: 'Room changed successfully', description: 'The reservation has been assigned to the new room.' });
      onOpenChange(false);
      if (reservation.status === 'CHECKED_IN' && isDesktopMode && !isManualKeyMode) {
        void encodeNewRoomCard(result.roomId);
      }
    },
    onError: (err: Error) => {
      setError(err.message);
    }
  });

  const encodeNewRoomCard = async (roomId: string) => {
    const encodeResult = await provider.keycards.encode(roomId, '', reservation.id);
    if (!encodeResult?.success || encodeResult?.error) {
      toast.error(encodeResult?.error?.message || encodeResult?.error || 'Room changed, but new room card encoding failed. Use Retry Card.');
    } else {
      showActionSuccess({ title: 'Room card encoding started', description: 'The new room key is being prepared.' });
    }
    queryClient.invalidateQueries({ queryKey: ['reservation', reservation.id] });
  };

  const handleReassign = () => {
    if (selectedRoomId) setUpgradeConfirmationOpen(true);
  };

  const handleOpenChange = (val: boolean) => {
    if (!reassignMutation.isPending) {
      onOpenChange(val);
      if (!val) {
        setError('');
        setSelectedRoomId(null);
      }
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-[580px] flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<RefreshCw className="w-5 h-5" />}
          eyebrow="Room Assignment"
          title="Reassign Room"
          subtitle="Select an available room for this reservation"
          tone="emerald"
          onClose={() => handleOpenChange(false)}
        />

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {requiresDesktop ? (
            <div className="flex flex-col items-center justify-center py-6 text-center space-y-5">
              <div className="w-20 h-20 rounded-full bg-amber-500/15 border border-amber-400/25 flex items-center justify-center">
                <Monitor className="h-9 w-9 text-amber-300" />
              </div>
              <div className="space-y-2 max-w-[380px]">
                <h3 className="text-xl font-bold text-white">Use the LodgeCore Desktop terminal</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  This guest is already checked in. {isManualKeyMode ? 'The room move can be completed here; issue the replacement physical key manually according to property procedure.' : 'Changing the room requires encoding a new physical keycard, so complete the room move from the offline desktop terminal.'}
                </p>
              </div>
              <FrontDeskModalCallout tone="amber" className="text-left max-w-[440px]">
                {isManualKeyMode ? 'No encoder is required for this property.' : 'Open LodgeCore Desktop on the encoder computer to reassign the room and issue the guest&apos;s new keycard together.'}
              </FrontDeskModalCallout>
            </div>
          ) : (
          <>

          <div className="space-y-2">
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Current Room</p>
            <div className="flex items-center gap-2.5 p-3.5 bg-[#14161D] rounded-xl border border-white/[0.08]">
              <MapPin className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-base font-bold text-white">Room {currentRoom?.number || 'Unassigned'}</span>
              <span className="text-xs text-slate-400 font-medium">· {currentRoom?.roomType?.name || 'Unknown'}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex justify-between">
              <span>Available Rooms</span>
              <span className="font-mono text-slate-500">{checkIn} to {checkOut}</span>
            </p>

            <div className="h-64 overflow-y-auto border border-white/[0.08] rounded-xl bg-[#14161D] divide-y divide-white/[0.06] p-1.5">
              {isLoadingRooms ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-400 space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                  <span className="text-sm">Finding available rooms...</span>
                </div>
              ) : availableRooms?.length === 0 ? (
                <div className="flex items-center justify-center h-full text-slate-400 text-sm font-medium">
                  No rooms available for these dates
                </div>
              ) : (
                availableRooms?.map((r: RoomPreview) => {
                  const isSelected = selectedRoomId === r.id;
                  const isCurrent = r.id === currentRoom?.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={isCurrent}
                      onClick={() => setSelectedRoomId(r.id)}
                      className={`w-full flex items-center justify-between p-3 rounded-lg text-left transition-all ${
                        isCurrent
                          ? 'opacity-45 cursor-not-allowed'
                          : isSelected
                            ? 'bg-emerald-500/15 border border-emerald-400/30'
                            : 'hover:bg-white/[0.04] border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                          isSelected ? 'border-emerald-400 bg-emerald-500 text-white' : 'border-slate-500'
                        }`}>
                          {isSelected && <Check className="w-3 h-3" />}
                        </div>
                        <div>
                          <p className={`font-bold text-sm ${isSelected ? 'text-emerald-200' : 'text-white'}`}>Room {r.number}</p>
                          <p className={`text-xs ${isSelected ? 'text-emerald-300/80' : 'text-slate-400'}`}>{r.roomType?.name}</p>
                        </div>
                      </div>
                      <div className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase ${
                        isCurrent
                          ? 'bg-white/[0.06] text-slate-400'
                          : 'bg-emerald-500/15 border border-emerald-400/25 text-emerald-300'
                      }`}>
                        {isCurrent ? 'Current' : 'Available'}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {selectedRoomPreview && upgradeAmount > 0 && (
            <FrontDeskModalCallout tone="amber" title={`Upgrade charge · ${selectedRoomPreview.roomType?.currency || 'NGN'} ${upgradeAmount.toLocaleString()}`}>
              {selectedRoomPreview.roomType?.name} · {nights} remaining night{nights === 1 ? '' : 's'}. No transaction is posted now — Night Audit calculates the eligible difference.
            </FrontDeskModalCallout>
          )}

          {selectedRoomPreview && downgradeCredit > 0 && (
            <FrontDeskModalCallout tone="cyan" title={`Downgrade credit · ${selectedRoomPreview.roomType?.currency || 'NGN'} ${downgradeCredit.toLocaleString()}`}>
              No credit is posted now. Night Audit calculates and posts the remaining eligible night difference.
            </FrontDeskModalCallout>
          )}

          {error && (
            <FrontDeskModalCallout tone="rose">{error}</FrontDeskModalCallout>
          )}
          </>
          )}
        </div>

        <DialogFooter className="bg-[#080e1c] px-6 py-4 border-t border-white/[0.08] shrink-0 gap-2">
          {requiresDesktop ? (
            <Button onClick={() => handleOpenChange(false)} className="w-full h-10 rounded-xl font-bold bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B]">Close</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={reassignMutation.isPending} className="h-10 rounded-xl font-medium border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white">Cancel</Button>
              <Button onClick={handleReassign} disabled={reassignMutation.isPending || !selectedRoomId} className="h-10 rounded-xl font-bold px-6 bg-emerald-600 hover:bg-emerald-500 text-white">
                {reassignMutation.isPending ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Assigning...</>) : ('Reassign Room')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
      </Dialog>
      <FrontDeskReviewDialog
        open={upgradeConfirmationOpen}
        onOpenChange={setUpgradeConfirmationOpen}
        title="Review room reassignment"
        subtitle="Confirm the destination room and any remaining-stay rate impact."
        items={[
          { label: 'Current room', value: `Room ${currentRoom?.number || 'Unassigned'} · ${currentRoom?.roomType?.name || 'Unknown'}` },
          { label: 'New room', value: `Room ${selectedRoomPreview?.number || 'Unassigned'} · ${selectedRoomPreview?.roomType?.name || 'Unknown'}`, tone: 'positive' },
          { label: 'Stay window', value: `${checkIn || '—'} → ${checkOut || '—'}` },
          { label: upgradeAmount > 0 ? 'Estimated upgrade' : downgradeCredit > 0 ? 'Estimated credit' : 'Rate impact', value: upgradeAmount > 0 ? `${selectedRoomPreview?.roomType?.currency || 'NGN'} ${upgradeAmount.toLocaleString()}` : downgradeCredit > 0 ? `-${selectedRoomPreview?.roomType?.currency || 'NGN'} ${downgradeCredit.toLocaleString()}` : 'No change', tone: upgradeAmount > 0 ? 'warning' : 'positive' },
        ]}
        note="No charge or credit is posted during reassignment. Night Audit calculates the eligible remaining-night difference. If checked in, the new room key must also be encoded."
        confirmLabel="Confirm room move"
        tone="warning"
        onConfirm={async () => { await reassignMutation.mutateAsync(); }}
      />
    </>
  );
}
