'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Calendar, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { formatRoomNumber } from '@/lib/format-room';

interface FrontDeskRoomBlockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId: string;
  room: { id: string; number: string } | null;
}

export function FrontDeskRoomBlockDialog({
  open,
  onOpenChange,
  propertyId,
  room,
}: FrontDeskRoomBlockDialogProps) {
  const { provider } = useLodgeCoreProvider();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);

  const [type, setType] = useState('OUT_OF_ORDER');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const { data: blocks = [], isLoading } = useQuery({
    queryKey: ['frontdesk', 'room-blocks', propertyId, room?.id],
    enabled: open && !!room?.id && !!provider.roomBlocks,
    queryFn: async () => {
      const res = await provider.roomBlocks!.list(propertyId, room!.id);
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res?.data?.data) ? res.data.data : [];
      return list.filter((b: any) => b.status === 'ACTIVE');
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !provider.roomBlocks) return;
    if (!reason.trim()) {
      toast.error('Please provide a reason for blocking this room.');
      return;
    }
    setSaving(true);
    try {
      const res = await provider.roomBlocks.create({
        propertyId,
        roomId: room.id,
        type,
        startDate,
        endDate,
        reason: reason.trim(),
        notes: notes.trim() || undefined,
      });
      if (res?.error) throw new Error(res.error);
      toast.success(`Room ${formatRoomNumber(room.number)} blocked (${type.replace(/_/g, ' ')})`);
      setReason('');
      setNotes('');
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'room-blocks', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'rooms', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
    } catch (e: any) {
      toast.error(e?.message || 'Could not block room');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (blockId: string) => {
    if (!room || !provider.roomBlocks) return;
    setCancellingId(blockId);
    try {
      const res = await provider.roomBlocks.cancel(room.id, blockId);
      if (res?.error) throw new Error(res.error);
      toast.success('Room block removed');
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'room-blocks', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'rooms', propertyId] });
    } catch (e: any) {
      toast.error(e?.message || 'Could not cancel block');
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#111115] border border-white/10 text-white max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Ban className="h-4 w-4 text-rose-400" />
            Room Blocks · Room {room ? formatRoomNumber(room.number) : ''}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 mt-2">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Active Blocks</p>
            {isLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading blocks…
              </div>
            ) : blocks.length === 0 ? (
              <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-xs text-slate-500">
                No active blocks for this room.
              </p>
            ) : (
              blocks.map((b: any) => (
                <div key={b.id} className="flex items-start justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-rose-200">{String(b.type).replace(/_/g, ' ')}</p>
                    <p className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-1">
                      <Calendar className="h-3 w-3" /> {String(b.startDate).slice(0, 10)} → {String(b.endDate).slice(0, 10)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{b.reason}</p>
                  </div>
                  <button
                    type="button"
                    disabled={cancellingId === b.id}
                    onClick={() => handleCancel(b.id)}
                    className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:text-rose-300 hover:border-rose-500/30 disabled:opacity-50"
                    title="Remove block"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleCreate} className="space-y-3 border-t border-white/[0.08] pt-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Create New Block</p>
            <Select value={type} onValueChange={(v) => { if (v) setType(v); }}>
              <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                <SelectValue placeholder="Block type" />
              </SelectTrigger>
              <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                <SelectItem value="OUT_OF_ORDER">Out of Order (OOO)</SelectItem>
                <SelectItem value="OUT_OF_SERVICE">Out of Service (OOS)</SelectItem>
                <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
              </SelectContent>
            </Select>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-slate-400">Start Date</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">End Date</label>
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <input
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (e.g., AC repair, plumbing leak)"
              className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
            />
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional internal notes"
              className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300">
                Close
              </button>
              <button type="submit" disabled={saving} className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50">
                {saving ? 'Blocking…' : 'Block Room'}
              </button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
