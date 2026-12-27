'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlarmClock,
  BedDouble,
  Car,
  CheckCircle2,
  Clock,
  Hotel,
  Loader2,
  LogOut,
  MessageSquare,
  Send,
  Shirt,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  GUEST_QR_PRESETS,
  computeRequestSla,
  guestStatusLabel,
  type GuestQrPreset,
  type GuestRequestMessage,
} from '@/lib/guest-request-sla';

interface StaySummary {
  reservationId: string;
  confirmationNumber: string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  propertyName: string;
  propertyPhone?: string | null;
  guestName: string;
  guestFirstName: string;
  roomNumber?: string | null;
  roomType?: string | null;
}

interface PortalTicket {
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

const SESSION_KEY = 'lodgecore:guest-portal-session';

export default function GuestPortalPage() {
  const [token, setToken] = useState<string | null>(null);
  const [stay, setStay] = useState<StaySummary | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Sign-in form
  const [bookingRef, setBookingRef] = useState('');
  const [email, setEmail] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Requests state
  const [selectedPreset, setSelectedPreset] = useState<GuestQrPreset>(GUEST_QR_PRESETS[0]);
  const [note, setNote] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [sending, setSending] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqSuccess, setReqSuccess] = useState<string | null>(null);

  const [tickets, setTickets] = useState<PortalTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { token?: string; stay?: StaySummary };
        if (parsed.token && parsed.stay) {
          setToken(parsed.token);
          setStay(parsed.stay);
        }
      }
    } catch {}
    setHydrated(true);
  }, []);

  const signOut = () => {
    setToken(null);
    setStay(null);
    setTickets([]);
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {}
  };

  const loadTickets = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/v1/guest-portal/requests', {
        headers: { 'x-guest-portal-token': token },
      });
      if (res.status === 401) {
        signOut();
        setAuthError('Your session expired. Please sign in again.');
        return;
      }
      if (!res.ok) return;
      const json = await res.json();
      setTickets(json?.data?.requests ?? []);
    } catch {}
  }, [token]);

  useEffect(() => {
    if (!token) return;
    setLoadingTickets(true);
    loadTickets().finally(() => setLoadingTickets(false));
    const poll = setInterval(loadTickets, 20_000);
    const tick = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [token, loadTickets]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/v1/guest-portal/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingRef: bookingRef.trim(), email: email.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json?.error?.message || 'Unable to verify your booking.');
        return;
      }
      const nextToken = json.data.token as string;
      const nextStay = json.data.stay as StaySummary;
      setToken(nextToken);
      setStay(nextStay);
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: nextToken, stay: nextStay }));
      } catch {}
    } catch {
      setAuthError('Network error — please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setReqError(null);
    setReqSuccess(null);
    const text = note.trim() || selectedPreset.defaultText;
    if (!text) {
      setReqError('Please enter a short message for Front Desk.');
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/v1/guest-portal/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-guest-portal-token': token,
        },
        body: JSON.stringify({
          presetId: selectedPreset.id,
          type: selectedPreset.type,
          description: text,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 401) signOut();
        setReqError(json?.error?.message || 'Could not send request.');
        return;
      }
      setNote('');
      setScheduledFor('');
      setReqSuccess(`Sent to Front Desk! Expected response within ${json?.data?.slaMinutes ?? selectedPreset.slaMinutes} mins.`);
      await loadTickets();
    } catch {
      setReqError('Network error — please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleReply = async (ticketId: string) => {
    const text = (replyDrafts[ticketId] || '').trim();
    if (!text || !token) return;
    setReplyingId(ticketId);
    try {
      const res = await fetch(`/api/v1/guest-portal/requests/${ticketId}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-guest-portal-token': token,
        },
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
        await loadTickets();
      }
    } finally {
      setReplyingId(null);
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin text-[#E5C17B]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#09090B] text-white">
      <div className="mx-auto max-w-[480px] min-h-screen px-5 py-8 space-y-6">
        {/* Brand Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E5C17B]/35 bg-[#E5C17B]/10 text-[#E5C17B]">
              <Hotel className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E5C17B]/80">
                LodgeCore Guest Portal
              </p>
              <h1 className="text-lg font-bold text-white">
                {stay ? stay.propertyName : 'Manage Your Stay'}
              </h1>
            </div>
          </div>
          {stay && (
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-300 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          )}
        </header>

        {!stay ? (
          /* Sign-In Card */
          <form
            onSubmit={handleSignIn}
            className="rounded-2xl border border-white/[0.1] bg-[#111216] p-6 space-y-4 shadow-2xl"
          >
            <div>
              <h2 className="text-base font-bold text-white">Sign in with your booking</h2>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Enter your booking reference and the email used during reservation to message Front Desk or request services.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Booking Reference
                </label>
                <input
                  required
                  value={bookingRef}
                  onChange={(e) => setBookingRef(e.target.value)}
                  placeholder="e.g., LC-2026-00123"
                  className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#E5C17B]/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Email Address
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="guest@example.com"
                  className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#E5C17B]/60 focus:outline-none"
                />
              </div>
            </div>

            {authError && (
              <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#E5C17B] py-3 text-sm font-bold text-[#09090B] hover:bg-[#f0cf8c] disabled:opacity-50"
            >
              {authLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              {authLoading ? 'Verifying…' : 'Access My Stay'}
            </button>
          </form>
        ) : (
          /* Signed-In Stay & Messaging View */
          <div className="space-y-5">
            <div className="rounded-2xl border border-[#E5C17B]/25 bg-[#111216] p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">Welcome, {stay.guestFirstName}</p>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  Ref {stay.confirmationNumber}
                  {stay.roomNumber ? ` · Room ${stay.roomNumber}` : ''}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {new Date(stay.checkInDate).toLocaleDateString()} → {new Date(stay.checkOutDate).toLocaleDateString()}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                {stay.status.replace('_', ' ')}
              </span>
            </div>

            {/* Quick Request Composer */}
            <form onSubmit={handleSendRequest} className="rounded-2xl border border-white/[0.1] bg-[#111216] p-4 space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#E5C17B]">Ask Front Desk</p>
                <p className="text-xs text-slate-400 mt-0.5">Tap a request below and track live updates.</p>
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
                        setReqError(null);
                        setReqSuccess(null);
                      }}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? 'border-[#E5C17B]/60 bg-[#E5C17B]/15 text-[#F3DDA8]'
                          : 'border-white/10 bg-[#09090B] text-slate-300 hover:border-white/20'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[#E5C17B]" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold">{preset.label}</span>
                        <span className="block text-[10px] opacity-65">~{preset.slaMinutes}m target</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedPreset.needsSchedule && (
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Preferred time (optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-xs text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Details / Message
                </label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={selectedPreset.placeholder}
                  className="w-full resize-none rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-xs text-white placeholder:text-slate-500"
                />
              </div>

              {reqError && (
                <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {reqError}
                </p>
              )}
              {reqSuccess && (
                <p className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {reqSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={sending}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#E5C17B] py-3 text-sm font-bold text-[#09090B] hover:bg-[#f0cf8c] disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {sending ? 'Sending…' : `Send ${selectedPreset.label} Request`}
              </button>
            </form>

            {/* Live Ticket Tracker */}
            <div className="space-y-3 pb-10">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Your Requests</h2>
                {loadingTickets && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E5C17B]" />}
              </div>

              {tickets.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-center text-xs text-slate-500">
                  No requests sent yet. Requests you send will update live here.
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
                    <div key={t.id} className="rounded-2xl border border-white/[0.08] bg-[#111216] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">
                            {t.categoryLabel || t.type.replace(/_/g, ' ')}
                          </p>
                          <p className="text-xs text-slate-300 mt-0.5">{t.description}</p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            STATUS_STYLES[t.status] ?? STATUS_STYLES.PENDING
                          }`}
                        >
                          {guestStatusLabel(t.status)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500 border-t border-white/[0.06] pt-2">
                        <span>{new Date(t.requestedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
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

                      {t.messages && t.messages.length > 0 && (
                        <div className="space-y-2 rounded-xl bg-[#09090B] p-2.5 border border-white/[0.06]">
                          {t.messages.map((m) => (
                            <div
                              key={m.id}
                              className={`flex flex-col ${m.sender === 'GUEST' ? 'items-end' : 'items-start'}`}
                            >
                              <div
                                className={`max-w-[85%] rounded-xl px-3 py-1.5 text-xs ${
                                  m.sender === 'GUEST'
                                    ? 'bg-[#E5C17B]/15 text-[#F3DDA8] border border-[#E5C17B]/30'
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

                      {!isClosed && (
                        <div className="flex items-center gap-2">
                          <input
                            value={replyDrafts[t.id] || ''}
                            onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                            placeholder="Add a follow-up note…"
                            className="flex-1 rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                          />
                          <button
                            type="button"
                            disabled={replyingId === t.id || !(replyDrafts[t.id] || '').trim()}
                            onClick={() => void handleReply(t.id)}
                            className="rounded-xl border border-[#E5C17B]/40 bg-[#E5C17B]/15 px-3 py-2 text-xs font-bold text-[#F3DDA8] hover:bg-[#E5C17B]/25 disabled:opacity-40"
                          >
                            {replyingId === t.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Send'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
