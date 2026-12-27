'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlarmClock,
  Car,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Shirt,
  Wrench,
  BedDouble,
} from 'lucide-react';
import {
  GUEST_QR_PRESETS,
  computeRequestSla,
  guestStatusLabel,
  type GuestQrPreset,
  type GuestRequestMessage,
} from '@/lib/guest-request-sla';

interface GuestTicket {
  id: string;
  type: string;
  status: string;
  description: string | null;
  requestedAt: string;
  scheduledFor?: string | null;
  completedAt?: string | null;
  slaMinutes: number;
  categoryLabel?: string | null;
  messages: GuestRequestMessage[];
}

const PRESET_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  towels: Sparkles,
  pillows: BedDouble,
  taxi: Car,
  wakeup: AlarmClock,
  late_checkout: Clock,
  laundry: Shirt,
  maintenance: Wrench,
  message: MessageSquare,
};

const STATUS_STYLES: Record<string, string> = {
  PENDING: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  ACKNOWLEDGED: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
  IN_PROGRESS: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
  COMPLETED: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  CANCELLED: 'bg-white/10 text-white/40 border-white/10',
};

export function GuestDeskRequestsPanel({
  qrToken,
  isCheckedIn,
  onActiveCountChange,
}: {
  qrToken: string;
  isCheckedIn: boolean;
  onActiveCountChange?: (count: number) => void;
}) {
  const [selectedPreset, setSelectedPreset] = useState<GuestQrPreset>(GUEST_QR_PRESETS[0]);
  const [note, setNote] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [tickets, setTickets] = useState<GuestTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadTickets = useCallback(async () => {
    if (!qrToken || !isCheckedIn) return;
    try {
      const res = await fetch(`/api/v1/room-service/guest-requests?t=${encodeURIComponent(qrToken)}`);
      if (!res.ok) return;
      const json = await res.json();
      const list: GuestTicket[] = json?.data?.requests ?? [];
      setTickets(list);
      const active = list.filter((t) => !['COMPLETED', 'CANCELLED'].includes(t.status)).length;
      onActiveCountChange?.(active);
    } catch {
      // silent poll failure on guest mobile
    }
  }, [qrToken, isCheckedIn, onActiveCountChange]);

  useEffect(() => {
    if (!qrToken || !isCheckedIn) return;
    setLoadingTickets(true);
    loadTickets().finally(() => setLoadingTickets(false));
    const poll = setInterval(loadTickets, 20_000);
    const tick = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [qrToken, isCheckedIn, loadTickets]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!qrToken) {
      setError('Please scan the signed room QR code to send a request.');
      return;
    }
    const text = note.trim() || selectedPreset.defaultText;
    if (!text) {
      setError('Please type a short message for Front Desk.');
      return;
    }

    setSending(true);
    try {
      const res = await fetch('/api/v1/room-service/guest-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: qrToken,
          presetId: selectedPreset.id,
          type: selectedPreset.type,
          description: text,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message || 'Could not send your request.');
        return;
      }
      setNote('');
      setScheduledFor('');
      setSuccessMsg(`Sent to Front Desk! Expected response within ${selectedPreset.slaMinutes} mins.`);
      await loadTickets();
    } catch {
      setError('Network error — please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleGuestReply = async (ticketId: string) => {
    const text = (replyDrafts[ticketId] || '').trim();
    if (!text || !qrToken) return;
    setReplyingId(ticketId);
    try {
      const res = await fetch(`/api/v1/room-service/guest-requests/${ticketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: qrToken, text }),
      });
      if (res.ok) {
        setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
        await loadTickets();
      }
    } finally {
      setReplyingId(null);
    }
  };

  if (!qrToken) {
    return (
      <div className="px-5 py-10 text-center">
        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-5 text-xs text-amber-200/90 leading-relaxed">
          To message Front Desk directly from your room, please scan the latest room QR card on your bedside table.
        </div>
      </div>
    );
  }

  if (!isCheckedIn) {
    return (
      <div className="px-5 py-10 text-center">
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5 space-y-2">
          <MessageSquare className="w-7 h-7 text-amber-400/70 mx-auto" />
          <p className="text-sm font-bold text-white">Room messaging opens after check-in</p>
          <p className="text-xs text-white/45 leading-relaxed">
            Once your stay is checked in at the Front Desk, you can request towels, wake-up calls, taxis, or message our team anytime right here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative z-10 px-5 pb-28 space-y-5">
      {/* Quick Request Builder */}
      <form onSubmit={handleSend} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-amber-400/80">Ask Front Desk</p>
          <p className="text-xs text-white/45 mt-0.5">Skip the phone call — tap a request below and track it live.</p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {GUEST_QR_PRESETS.map((preset) => {
            const Icon = PRESET_ICONS[preset.id] ?? Sparkles;
            const active = selectedPreset.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setSelectedPreset(preset);
                  setError(null);
                  setSuccessMsg(null);
                }}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                  active
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 bg-[#0d0d1a]/70 text-white/70 hover:border-white/20 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0 text-amber-400" />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold">{preset.label}</span>
                  <span className="block text-[10px] opacity-65">~{preset.slaMinutes}m response</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5">
          {selectedPreset.needsSchedule && (
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-white/50 mb-1">
                Preferred time (optional)
              </label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0d0d1a] px-3 py-2.5 text-xs text-white focus:border-amber-400/50 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-white/50 mb-1">
              Details / Message
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={selectedPreset.placeholder}
              className="w-full resize-none rounded-xl border border-white/10 bg-[#0d0d1a] px-3 py-2.5 text-xs text-white placeholder:text-white/30 focus:border-amber-400/50 focus:outline-none"
            />
          </div>

          {selectedPreset.isLateCheckout && (
            <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200/85 leading-relaxed">
              Late check-out requests are reviewed by Front Desk for availability and any applicable policy fee.
            </p>
          )}
        </div>

        {error && (
          <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        )}
        {successMsg && (
          <p className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {successMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={sending}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          {sending ? 'Sending…' : `Send ${selectedPreset.label} Request`}
        </button>
      </form>

      {/* Active Stay Ticket Tracker */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-widest text-white/60">Your Requests</h2>
          {loadingTickets && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
        </div>

        {tickets.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-center text-xs text-white/40">
            No requests sent yet. Requests you send will update live right here.
          </div>
        ) : (
          tickets.map((t) => {
            const sla = computeRequestSla({
              status: t.status,
              requestedAt: t.requestedAt,
              completedAt: t.completedAt,
              slaMinutes: t.slaMinutes,
              nowMs,
            });
            const isClosed = t.status === 'COMPLETED' || t.status === 'CANCELLED';

            return (
              <div key={t.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">
                      {t.categoryLabel || t.type.replace(/_/g, ' ')}
                    </p>
                    <p className="text-xs text-white/60 mt-0.5">{t.description}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      STATUS_STYLES[t.status] ?? STATUS_STYLES.PENDING
                    }`}
                  >
                    {guestStatusLabel(t.status)}
                  </span>
                </div>

                {/* Progress & timer */}
                <div className="flex items-center justify-between text-[11px] text-white/45 border-t border-white/[0.06] pt-2">
                  <span>
                    {new Date(t.requestedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span
                    className={
                      sla.state === 'completed'
                        ? 'text-emerald-300 font-semibold'
                        : sla.state === 'overdue'
                          ? 'text-rose-300 font-semibold'
                          : 'text-amber-300/90'
                    }
                  >
                    {sla.label}
                  </span>
                </div>

                {/* Conversation Thread */}
                {t.messages && t.messages.length > 0 && (
                  <div className="space-y-2 rounded-xl bg-[#0d0d1a]/70 p-2.5 border border-white/[0.06]">
                    {t.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex flex-col ${m.sender === 'GUEST' ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-3 py-1.5 text-xs ${
                            m.sender === 'GUEST'
                              ? 'bg-amber-500/20 text-amber-100 border border-amber-500/30'
                              : 'bg-white/10 text-white border border-white/10'
                          }`}
                        >
                          <p className="text-[10px] font-bold opacity-60 mb-0.5">{m.senderName}</p>
                          <p>{m.text}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Quick follow-up reply */}
                {!isClosed && (
                  <div className="flex items-center gap-2">
                    <input
                      value={replyDrafts[t.id] || ''}
                      onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      placeholder="Add a follow-up note…"
                      className="flex-1 rounded-xl border border-white/10 bg-[#0d0d1a] px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-amber-400/50 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={replyingId === t.id || !(replyDrafts[t.id] || '').trim()}
                      onClick={() => void handleGuestReply(t.id)}
                      className="rounded-xl bg-amber-500/20 border border-amber-500/40 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
                    >
                      {replyingId === t.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Send'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
