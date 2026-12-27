'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import {
  FrontDeskEmptyState,
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
} from '@/components/frontdesk/frontdesk-ui';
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
import { cn } from '@/lib/utils';

const CATEGORIES = ['GENERAL', 'ARRIVAL', 'DEPARTURE', 'VIP', 'HOUSEKEEPING', 'MAINTENANCE', 'BILLING', 'INCIDENT'] as const;
const FILTERS = ['ALL', 'PINNED', 'UNACKNOWLEDGED', 'OPEN', 'RESOLVED'] as const;

export default function FrontDeskLogbookPage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<string>('ALL');
  const [category, setCategory] = useState<string>('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    category: 'GENERAL',
    priority: 'NORMAL',
    isPinned: false,
    roomNumber: '',
    message: '',
  });

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['frontdesk', 'shift-logs', propertyId, filter, category],
    enabled: !!propertyId && !!provider.shiftLogs,
    queryFn: async () => {
      const res = await provider.shiftLogs!.list(propertyId!, { filter, category });
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res?.data?.data) ? res.data.data : [];
      return list;
    },
  });

  const stats = useMemo(() => {
    const list = Array.isArray(logs) ? logs : [];
    return {
      total: list.length,
      pinned: list.filter((l: any) => l.isPinned && !l.resolvedAt).length,
      unacked: list.filter((l: any) => !l.acknowledgedAt && !l.resolvedAt).length,
      resolved: list.filter((l: any) => !!l.resolvedAt).length,
    };
  }, [logs]);

  const handleAction = async (id: string, action: 'ACKNOWLEDGE' | 'RESOLVE' | 'REOPEN' | 'TOGGLE_PIN') => {
    if (!provider.shiftLogs) return;
    setBusyId(id);
    try {
      const res = await provider.shiftLogs.update(id, action);
      if (res?.error) throw new Error(res.error);
      toast.success(
        action === 'ACKNOWLEDGE'
          ? 'Marked read & acknowledged'
          : action === 'RESOLVE'
          ? 'Handover note resolved'
          : action === 'REOPEN'
          ? 'Note reopened'
          : 'Pin updated',
      );
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'shift-logs', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
    } catch (e: any) {
      toast.error(e?.message || 'Failed to update note');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propertyId || !provider.shiftLogs) return;
    if (!form.message.trim()) {
      toast.error('Please write a handover note.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await provider.shiftLogs.create({
        propertyId,
        category: form.category,
        priority: form.priority,
        isPinned: form.isPinned || form.priority === 'URGENT',
        message: form.message.trim(),
        roomNumber: form.roomNumber.trim() || null,
      });
      if (res?.error) throw new Error(res.error);
      toast.success('Handover note saved to shift logbook');
      setCreateOpen(false);
      setForm({ category: 'GENERAL', priority: 'NORMAL', isPinned: false, roomNumber: '', message: '' });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'shift-logs', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save shift log note');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-white px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => goBack(router, '/frontdesk')}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Desk
        </button>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#f0cf8c] transition"
        >
          <Plus className="h-4 w-4" /> Write Handover Note
        </button>
      </div>

      <FrontDeskHeroHeader
        eyebrow="Operations Handover · Offline Ready"
        title="Front Desk Shift Logbook"
        description="Pass pinned alerts, VIP reminders, and unresolved room issues cleanly between reception shifts."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <FrontDeskMetricTile label="Notes Shown" value={String(stats.total)} icon={<ClipboardList className="h-5 w-5" />} />
        <FrontDeskMetricTile label="Pinned Active" value={String(stats.pinned)} icon={<Pin className="h-5 w-5" />} tone={stats.pinned > 0 ? 'amber' : 'gold'} />
        <FrontDeskMetricTile label="Awaiting Ack" value={String(stats.unacked)} icon={<CheckCheck className="h-5 w-5" />} tone={stats.unacked > 0 ? 'amber' : 'gold'} />
        <FrontDeskMetricTile label="Resolved" value={String(stats.resolved)} icon={<CheckCircle2 className="h-5 w-5" />} tone="emerald" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition border',
                filter === f
                  ? 'border-[#E5C17B] bg-[#E5C17B]/15 text-[#E5C17B]'
                  : 'border-white/10 bg-white/[0.02] text-slate-400 hover:text-white',
              )}
            >
              {f}
            </button>
          ))}
        </div>
        <Select value={category} onValueChange={(v) => setCategory(v ?? 'ALL')}>
          <SelectTrigger className={cn(FRONTDESK_SELECT_TRIGGER_CLASS, 'h-9 w-44 text-xs')}>
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
            <SelectItem value="ALL">All Categories</SelectItem>
            {CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16 text-slate-400 text-sm gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading shift logbook…
        </div>
      ) : logs.length === 0 ? (
        <FrontDeskEmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No handover notes yet"
          description="Leave a clear note for the incoming receptionist shift so nothing falls through the cracks."
        />
      ) : (
        <div className="grid gap-3">
          {logs.map((log: any) => {
            const isResolved = !!log.resolvedAt;
            const isUrgent = log.priority === 'URGENT';
            const isHigh = log.priority === 'HIGH';
            return (
              <div
                key={log.id}
                className={cn(
                  'rounded-2xl border p-4 space-y-3',
                  log.isPinned && !isResolved
                    ? 'border-[#E5C17B]/40 bg-[#E5C17B]/[0.05]'
                    : isUrgent && !isResolved
                    ? 'border-rose-500/40 bg-rose-500/[0.05]'
                    : 'border-white/[0.08] bg-[#111115]',
                  isResolved && 'opacity-70',
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {log.isPinned && <Pin className="h-3.5 w-3.5 text-[#E5C17B]" />}
                    <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-200">
                      {log.category}
                    </span>
                    <span className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase border',
                      isUrgent
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                        : isHigh
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-white/10 bg-white/[0.04] text-slate-400',
                    )}>
                      {log.priority}
                    </span>
                    {log.roomNumber && (
                      <span className="rounded-md border border-white/10 bg-black/30 px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                        Room {log.roomNumber}
                      </span>
                    )}
                    {isResolved && (
                      <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        RESOLVED
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!isResolved && !log.acknowledgedAt && (
                      <button
                        type="button"
                        disabled={busyId === log.id}
                        onClick={() => handleAction(log.id, 'ACKNOWLEDGE')}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Read & Ack
                      </button>
                    )}
                    {!isResolved ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId === log.id}
                          onClick={() => handleAction(log.id, 'TOGGLE_PIN')}
                          className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-slate-300 hover:text-[#E5C17B] disabled:opacity-50"
                          title={log.isPinned ? 'Unpin' : 'Pin to top'}
                        >
                          {log.isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === log.id}
                          onClick={() => handleAction(log.id, 'RESOLVE')}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === log.id}
                        onClick={() => handleAction(log.id, 'REOPEN')}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" /> Reopen
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">{log.message}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                  <span>By <strong className="text-slate-300">{log.authorName}</strong> · {format(new Date(log.createdAt), 'EEE d MMM, HH:mm')}</span>
                  {log.acknowledgedAt && (
                    <span className="text-sky-300/80">
                      Ack by {log.acknowledgedByName || 'Staff'} · {format(new Date(log.acknowledgedAt), 'HH:mm')}
                    </span>
                  )}
                  {log.resolvedAt && (
                    <span className="text-emerald-300/80">
                      Resolved by {log.resolvedByName || 'Staff'} · {format(new Date(log.resolvedAt), 'HH:mm')}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-[#111115] border border-white/10 text-white max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white">Write Shift Handover Note</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4 mt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Category</label>
                <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v ?? 'GENERAL' }))}>
                  <SelectTrigger className={cn(FRONTDESK_SELECT_TRIGGER_CLASS, 'mt-1 h-9 text-xs')}>
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Priority</label>
                <Select value={form.priority} onValueChange={(v) => setForm((f) => ({ ...f, priority: v ?? 'NORMAL' }))}>
                  <SelectTrigger className={cn(FRONTDESK_SELECT_TRIGGER_CLASS, 'mt-1 h-9 text-xs')}>
                    <SelectValue placeholder="Priority" />
                  </SelectTrigger>
                  <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                    <SelectItem value="NORMAL">Normal</SelectItem>
                    <SelectItem value="HIGH">High</SelectItem>
                    <SelectItem value="URGENT">Urgent (auto-pins)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Room # (optional)</label>
                <input
                  value={form.roomNumber}
                  onChange={(e) => setForm((f) => ({ ...f, roomNumber: e.target.value }))}
                  placeholder="e.g. 305"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 pb-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isPinned || form.priority === 'URGENT'}
                  onChange={(e) => setForm((f) => ({ ...f, isPinned: e.target.checked }))}
                  className="rounded border-white/20"
                />
                Pin for next shift
              </label>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Handover Message</label>
              <textarea
                required
                rows={4}
                value={form.message}
                onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                placeholder="e.g., Room 305 owes ₦40,000 balance — collect before checkout."
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] disabled:opacity-50">
                {submitting ? 'Saving…' : 'Post to Logbook'}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
