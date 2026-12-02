'use client';

import React, { useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  AlertTriangle,
  ArrowRight,
  Key,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wind,
} from 'lucide-react';
import { toast } from 'sonner';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import { getAllowedTransitions, RoomStatus } from '@/lib/room-state-machine';
import { formatRoomNumber } from '@/lib/format-room';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  FRONTDESK_DIALOG_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { cn } from '@/lib/utils';

interface FrontDeskRoomStatusDialogProps {
  room: { id: string; number: string; status: string; roomType: { name: string } } | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function FrontDeskRoomStatusDialog({
  room,
  isOpen,
  onClose,
  onSuccess,
}: FrontDeskRoomStatusDialogProps) {
  const [selectedStatus, setSelectedStatus] = useState<RoomStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { provider } = useLodgeCoreProvider();

  if (!room) return null;

  const currentStatus = room.status as RoomStatus;
  const allowedTransitions = getAllowedTransitions(currentStatus).filter(
    (status) => !['CLEANING', 'CLEAN', 'INSPECTED'].includes(status)
  );

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'AVAILABLE':
        return <Key className="h-4 w-4 text-emerald-300" />;
      case 'OCCUPIED':
        return <Key className="h-4 w-4 text-[#E5C17B]" />;
      case 'OUT_OF_ORDER':
        return <AlertTriangle className="h-4 w-4 text-rose-300" />;
      case 'MAINTENANCE':
        return <AlertTriangle className="h-4 w-4 text-amber-300" />;
      case 'CLEAN':
        return <Sparkles className="h-4 w-4 text-emerald-300" />;
      case 'DIRTY':
        return <Wind className="h-4 w-4 text-rose-300" />;
      case 'INSPECTED':
        return <ShieldCheck className="h-4 w-4 text-cyan-300" />;
      default:
        return <Key className="h-4 w-4 text-slate-300" />;
    }
  };

  async function handleConfirm() {
    if (!selectedStatus) return;
    setIsSubmitting(true);
    try {
      const res = await provider.rooms.updateStatus(room!.id, selectedStatus, 'MANUAL');
      if (res?.error) {
        throw new Error(res.error.message || res.error || 'Failed to update status');
      }
      showActionSuccess({
        title: 'Room status updated',
        description: `Room ${formatRoomNumber(room!.number)} is now ${selectedStatus
          .replaceAll('_', ' ')
          .toLowerCase()}.`,
      });
      onSuccess?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsSubmitting(false);
      setSelectedStatus(null);
    }
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          setSelectedStatus(null);
          onClose();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn(FRONTDESK_DIALOG_CLASS, 'flex max-h-[90vh] flex-col sm:max-w-[560px]')}
      >
        <FrontDeskModalHeader
          icon={<Key className="h-5 w-5" />}
          eyebrow="Room State Control"
          title={`Room ${formatRoomNumber(room.number)}`}
          subtitle={room.roomType?.name ?? 'Standard Room'}
          tone="indigo"
          onClose={() => {
            if (!isSubmitting) {
              setSelectedStatus(null);
              onClose();
            }
          }}
        />

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Current Status
              </span>
              <span className="mt-1 flex items-center gap-2 text-sm font-bold text-white">
                {getStatusIcon(currentStatus)}
                {currentStatus.replaceAll('_', ' ')}
              </span>
            </div>
            {selectedStatus && (
              <>
                <ArrowRight className="h-4 w-4 animate-pulse text-[#E5C17B]" />
                <div className="text-right">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E5C17B]">
                    Target Status
                  </span>
                  <span className="mt-1 flex items-center justify-end gap-2 text-sm font-bold text-white">
                    {selectedStatus.replaceAll('_', ' ')}
                    {getStatusIcon(selectedStatus)}
                  </span>
                </div>
              </>
            )}
          </div>

          <FrontDeskModalCallout tone="info">
            Cleaning and housekeeping inspections are coordinated directly on the Housekeeping workspace.
          </FrontDeskModalCallout>

          <div>
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-300">
              Select Target Status
            </p>
            {allowedTransitions.length === 0 ? (
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-8 text-center text-xs text-slate-400">
                No valid operational transitions from this room status.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {allowedTransitions.map((status) => {
                  const isSelected = selectedStatus === status;
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setSelectedStatus(status)}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all',
                        isSelected
                          ? 'border-[#E5C17B]/60 bg-[#E5C17B]/12 text-[#F8F6F0] ring-2 ring-[#E5C17B]/20'
                          : 'border-white/[0.08] bg-white/[0.025] text-slate-300 hover:border-white/[0.2] hover:bg-white/[0.05]'
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.05]">
                        {getStatusIcon(status)}
                      </span>
                      <span className="text-xs font-bold tracking-wide">
                        {status.replaceAll('_', ' ')}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
          <button
            type="button"
            onClick={() => {
              setSelectedStatus(null);
              onClose();
            }}
            disabled={isSubmitting}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!selectedStatus || isSubmitting}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-5 text-xs font-bold text-[#09090B] shadow-[0_8px_22px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8] disabled:opacity-45"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            {isSubmitting ? 'Updating…' : 'Confirm Transition'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
