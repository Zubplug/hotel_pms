'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { Room, RoomEvent, Track } from 'livekit-client';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  MessageSquare,
  Mic,
  MicOff,
  PhoneCall,
  Play,
  Plus,
  Send,
  Sparkles,
  Square,
  Star,
  Trash2,
  User,
  Video,
  VideoOff,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

type Msg = { id: string; senderType: string; body: string; createdAt: string };
type EventRow = { id: string; eventType: string; actorType?: string | null; createdAt: string; metadata?: any };
type FollowUp = { id?: string; type: 'TREATMENT' | 'PRODUCT' | 'NOTE'; referenceId?: string | null; note: string };
type CatalogService = { id: string; name: string; price: number; durationMinutes: number; department?: string | null };
type CatalogProduct = { id: string; name: string; brand?: string | null; price: number };

const EVENT_LABELS: Record<string, string> = {
  CUSTOMER_JOINED: 'Client entered waiting room',
  CONSULTANT_JOINED: 'Specialist joined room',
  SESSION_STARTED: 'Session started',
  SESSION_ENDED: 'Session completed',
  NO_SHOW: 'Marked as no-show',
  ROOM_CANCELLED: 'Cancelled by client',
};

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function ConsultationRoomClient() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();

  const [roomData, setRoomData] = useState<any>(null);
  const [appointment, setAppointment] = useState<any>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [rating, setRating] = useState<any>(null);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [catalogServices, setCatalogServices] = useState<CatalogService[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<string>('SCHEDULED');
  const [channel, setChannel] = useState<'CHAT' | 'VOICE' | 'VIDEO'>('CHAT');

  const [livekitUrl, setLivekitUrl] = useState<string | null>(null);
  const [livekitToken, setLivekitToken] = useState<string | null>(null);
  const [mediaConnected, setMediaConnected] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [remoteVideoActive, setRemoteVideoActive] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Wrap-up modal state
  const [wrapUpOpen, setWrapUpOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [internalNotes, setInternalNotes] = useState('');
  const [professionalSummary, setProfessionalSummary] = useState('');
  const [draftFollowUps, setDraftFollowUps] = useState<FollowUp[]>([]);

  const lkRoomRef = useRef<Room | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async () => {
    if (!id || id === '__desktop__') return;
    try {
      const mRes = await fetch(`/api/v1/spa/consultations/${id}/messages`, { cache: 'no-store' });
      const mJson = await mRes.json().catch(() => ({}));
      if (mRes.ok) setMessages(mJson.messages || []);
    } catch {
      // ignore transient polling error
    }
  }, [id]);

  const load = useCallback(async () => {
    if (!id || id === '__desktop__') return;
    try {
      const res = await fetch(`/api/v1/spa/consultations/${id}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to load consultation');
      setRoomData(json.room || null);
      setAppointment(json.appointment || null);
      setStatus(json.room?.status || 'SCHEDULED');
      setChannel((json.room?.channel || 'CHAT') as 'CHAT' | 'VOICE' | 'VIDEO');
      setEvents(json.events || []);
      setRating(json.rating || null);
      setFollowUps(json.followUps || []);
      setMessages(json.messages || []);
      if (json.catalogOptions?.services) setCatalogServices(json.catalogOptions.services);
      if (json.catalogOptions?.products) setCatalogProducts(json.catalogOptions.products);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to load consultation');
    }
  }, [id]);

  useEffect(() => {
    if (!id || id === '__desktop__') return;
    (async () => {
      try {
        const res = await fetch(`/api/v1/spa/consultations/${id}/join-token`, { method: 'POST' });
        if (res.ok) {
          const json = await res.json();
          if (json.channel) setChannel(json.channel);
          setLivekitUrl(json.livekitUrl || null);
          setLivekitToken(json.livekitToken || null);
        }
      } catch {
        // non-fatal, chat still works
      }
    })();
    void load();
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [id, load]);

  useEffect(() => {
    if (!livekitUrl || !livekitToken || (channel !== 'VOICE' && channel !== 'VIDEO')) return;
    if (['ENDED', 'NO_SHOW', 'CANCELLED'].includes(status)) return;

    const room = new Room({ adaptiveStream: true, dynacast: true });
    lkRoomRef.current = room;
    let active = true;

    const attachLocalCam = () => {
      const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      if (pub?.track && localVideoRef.current) {
        pub.track.attach(localVideoRef.current);
      }
    };

    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
        track.attach(remoteVideoRef.current);
        setRemoteVideoActive(true);
      } else if (track.kind === Track.Kind.Audio && remoteAudioRef.current) {
        track.attach(remoteAudioRef.current);
      }
    });

    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach();
      if (track.kind === Track.Kind.Video) {
        setRemoteVideoActive(false);
      }
    });

    room.on(RoomEvent.LocalTrackPublished, (pub) => {
      if (pub.kind === Track.Kind.Video) attachLocalCam();
    });

    room.on(RoomEvent.DataReceived, () => {
      void loadMessages();
    });

    room.on(RoomEvent.Disconnected, () => {
      if (active) {
        setMediaConnected(false);
        setRemoteVideoActive(false);
      }
    });

    room
      .connect(livekitUrl, livekitToken)
      .then(async () => {
        if (!active) return;
        setMediaConnected(true);
        setMediaError(null);
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          setMicMuted(false);
        } catch {
          setMicMuted(true);
          setMediaError('Microphone unavailable — continuing in listen/chat mode.');
        }
        if (channel === 'VIDEO') {
          try {
            await room.localParticipant.setCameraEnabled(true);
            setCamOff(false);
            attachLocalCam();
          } catch {
            setCamOff(true);
            setMediaError('Camera unavailable — continuing with voice & chat.');
          }
        }
      })
      .catch(() => {
        if (active) {
          setMediaConnected(false);
          setMediaError('Live media unavailable — chat remains active.');
        }
      });

    return () => {
      active = false;
      lkRoomRef.current = null;
      room.disconnect();
    };
  }, [livekitUrl, livekitToken, channel, status, loadMessages]);

  // Live session timer
  useEffect(() => {
    if (status === 'ENDED' && roomData?.durationSeconds != null) {
      setElapsedSec(Number(roomData.durationSeconds));
      return;
    }
    const anchor = roomData?.startedAt;
    if (!anchor || status !== 'ACTIVE') {
      setElapsedSec(0);
      return;
    }
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - new Date(anchor).getTime()) / 1000)));
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [roomData?.startedAt, roomData?.durationSeconds, status]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  if (id === '__desktop__') {
    return (
      <main className="min-h-screen bg-[#08101c] text-[#F8F6F0] p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-white/[0.08] bg-[#0e192b] p-6 text-sm text-zinc-400">
          Select a consultation to continue.
        </div>
      </main>
    );
  }

  const toggleMic = async () => {
    const room = lkRoomRef.current;
    if (!room) return;
    try {
      const next = !micMuted;
      await room.localParticipant.setMicrophoneEnabled(!next);
      setMicMuted(next);
    } catch {
      toast.error('Unable to toggle microphone');
    }
  };

  const toggleCam = async () => {
    const room = lkRoomRef.current;
    if (!room) return;
    try {
      const next = !camOff;
      await room.localParticipant.setCameraEnabled(!next);
      setCamOff(next);
      if (!next) {
        const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (pub?.track && localVideoRef.current) pub.track.attach(localVideoRef.current);
      }
    } catch {
      toast.error('Unable to toggle camera');
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text) return;
    setSending(true);
    try {
      const res = await fetch(`/api/v1/spa/consultations/${id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: text }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to send');
      setInput('');
      // Instant refresh ping over LiveKit data channel
      try {
        if (lkRoomRef.current && mediaConnected) {
          const payload = new TextEncoder().encode(JSON.stringify({ type: 'NEW_MESSAGE', at: Date.now() }));
          await lkRoomRef.current.localParticipant.publishData(payload, { reliable: true });
        }
      } catch {
        // polling fallback handles delivery
      }
      await loadMessages();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to send');
    } finally {
      setSending(false);
    }
  };

  const startSession = async () => {
    try {
      const res = await fetch(`/api/v1/spa/consultations/${id}/start`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to start session');
      toast.success('Consultation started');
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to start');
    }
  };

  const addDraftFollowUp = (type: FollowUp['type']) => {
    setDraftFollowUps((prev) => [...prev, { type, referenceId: null, note: '' }]);
  };

  const submitEndSession = async () => {
    setEnding(true);
    try {
      const cleanFollowUps = draftFollowUps
        .map((f) => ({
          type: f.type,
          referenceId: f.type === 'NOTE' ? null : f.referenceId || null,
          note: f.note.trim(),
        }))
        .filter((f) => f.note.length > 0 || f.referenceId);

      const res = await fetch(`/api/v1/spa/consultations/${id}/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: internalNotes.trim() || null,
          professionalSummary: professionalSummary.trim() || null,
          followUps: cleanFollowUps,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to end consultation');
      toast.success('Consultation completed & summary saved');
      setWrapUpOpen(false);
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to end session');
    } finally {
      setEnding(false);
    }
  };

  const isEnded = ['ENDED', 'NO_SHOW', 'CANCELLED'].includes(status);
  const serviceName =
    appointment?.items?.[0]?.serviceNameSnapshot ||
    appointment?.items?.[0]?.service?.name ||
    'Virtual Consultation';
  const guestPrefs = (appointment?.guest?.preferences || {}) as Record<string, any>;
  const intakes = (appointment?.intakes || []) as Array<{ id: string; labelSnapshot?: string; fieldKey: string; value?: string | null }>;

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#08101c] text-slate-100">
      {/* Hidden remote audio element for Voice & Video */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0e192b] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => router.push('/spa/consultations')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/10 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Console
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm md:text-base font-semibold text-white truncate">
                {appointment?.customerName || 'Client Consultation'}
              </h1>
              {appointment?.guest?.isVip && (
                <span className="rounded-full bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                  VIP
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              {serviceName} · {channel}
              {appointment?.appointmentNumber ? ` · ${appointment.appointmentNumber}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(status === 'ACTIVE' || status === 'ENDED') && elapsedSec > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#08101c] px-2.5 py-1 text-xs font-mono text-amber-200">
              <Clock className="h-3 w-3" /> {formatDuration(elapsedSec)}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              status === 'ACTIVE'
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                : status === 'WAITING'
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200 animate-pulse'
                  : 'border-white/15 bg-white/5 text-slate-300'
            }`}
          >
            {status.replace('_', ' ')}
          </span>
          {(channel === 'VOICE' || channel === 'VIDEO') && !isEnded && (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] ${
                mediaConnected
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/10 bg-white/5 text-slate-400'
              }`}
            >
              {mediaConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {mediaConnected ? 'Media live' : 'Chat fallback'}
            </span>
          )}
          {!isEnded && status !== 'ACTIVE' && (
            <button
              onClick={startSession}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Play className="h-3.5 w-3.5" /> Start Session
            </button>
          )}
          {!isEnded && (
            <button
              onClick={() => setWrapUpOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 transition"
            >
              <Square className="h-3 w-3 fill-white" /> End & Wrap Up
            </button>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left: Media Stage + Chat */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 p-4 gap-3">
          {(channel === 'VIDEO' || channel === 'VOICE') && !isEnded && (
            <div className="relative rounded-2xl border border-white/[0.08] bg-[#040811] overflow-hidden shrink-0">
              {channel === 'VIDEO' ? (
                <div className="relative h-56 md:h-72 lg:h-80 w-full flex items-center justify-center">
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className={`h-full w-full object-cover ${remoteVideoActive ? 'block' : 'hidden'}`}
                  />
                  {!remoteVideoActive && (
                    <div className="text-center px-4">
                      <Video className="mx-auto h-10 w-10 text-slate-600" />
                      <p className="mt-2 text-sm text-slate-300">
                        {mediaConnected ? 'Waiting for client camera stream…' : 'Connecting video suite…'}
                      </p>
                      {mediaError && <p className="mt-1 text-xs text-amber-300">{mediaError}</p>}
                    </div>
                  )}
                  {/* Local PiP preview */}
                  <div className="absolute bottom-3 right-3 h-24 w-36 rounded-xl border border-white/20 bg-[#0e192b] overflow-hidden shadow-xl">
                    <video
                      ref={localVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`h-full w-full object-cover -scale-x-100 ${camOff ? 'hidden' : 'block'}`}
                    />
                    {camOff && (
                      <div className="h-full w-full flex items-center justify-center text-[10px] text-slate-400">
                        Camera off
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="px-5 py-6 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className={`h-12 w-12 rounded-full flex items-center justify-center border ${mediaConnected ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-white/5 text-slate-400'}`}>
                      <PhoneCall className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">Voice Consultation</div>
                      <div className="text-xs text-slate-400">
                        {mediaError || (mediaConnected ? 'Two-way audio connected' : 'Connecting voice channel…')}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Media Controls */}
              <div className="flex items-center justify-center gap-2 border-t border-white/[0.08] bg-[#0e192b]/90 px-4 py-2.5">
                <button
                  onClick={toggleMic}
                  disabled={!mediaConnected}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium border transition disabled:opacity-40 ${
                    micMuted
                      ? 'border-rose-400/40 bg-rose-500/20 text-rose-200'
                      : 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                  }`}
                >
                  {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {micMuted ? 'Unmute' : 'Mute'}
                </button>
                {channel === 'VIDEO' && (
                  <button
                    onClick={toggleCam}
                    disabled={!mediaConnected}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium border transition disabled:opacity-40 ${
                      camOff
                        ? 'border-rose-400/40 bg-rose-500/20 text-rose-200'
                        : 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                    }`}
                  >
                    {camOff ? <VideoOff className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                    {camOff ? 'Start Camera' : 'Stop Camera'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Chat Transcript */}
          <div className="flex-1 min-h-[260px] flex flex-col rounded-2xl border border-white/[0.08] bg-[#0e192b] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200">
                <MessageSquare className="h-3.5 w-3.5 text-teal-300" />
                Live Conversation
              </div>
              <span className="text-[11px] text-slate-500">{messages.length} messages</span>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  No messages yet. Welcome your client to begin.
                </div>
              ) : (
                messages.map((m) => {
                  const mine = m.senderType === 'CONSULTANT';
                  return (
                    <div
                      key={m.id}
                      className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm ${
                        mine
                          ? 'ml-auto bg-teal-500/20 border border-teal-400/30 text-teal-50'
                          : 'bg-[#08101c] border border-white/[0.08] text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-[10px] text-slate-400 mb-0.5">
                        <span className="font-medium">{mine ? 'You (Specialist)' : 'Client'}</span>
                        <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed">{m.body}</div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {!isEnded && (
              <div className="border-t border-white/[0.08] p-3 flex gap-2 bg-[#08101c]/50">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  placeholder="Write a message or care note…"
                  className="flex-1 rounded-xl border border-white/10 bg-[#0e192b] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
                />
                <button
                  onClick={send}
                  disabled={sending || !input.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50 transition"
                >
                  <Send className="h-3.5 w-3.5" /> Send
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Client Profile, Intake, Follow-Ups & Event Timeline */}
        <aside className="w-full lg:w-96 border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#0b1525] overflow-y-auto p-4 space-y-4">
          {/* Client Info */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200 uppercase tracking-wider">
              <User className="h-3.5 w-3.5" /> Client Profile
            </div>
            <div className="text-sm font-semibold text-white">{appointment?.customerName || 'Client'}</div>
            <div className="text-xs text-slate-400 space-y-0.5">
              {appointment?.customerPhone && <div>Phone: {appointment.customerPhone}</div>}
              {appointment?.customerEmail && <div>Email: {appointment.customerEmail}</div>}
              <div>Tier: {roomData?.consultationTier || 'STANDARD'}</div>
              <div>Scheduled: {roomData?.scheduledStart ? new Date(roomData.scheduledStart).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</div>
            </div>
            {(guestPrefs.allergies || guestPrefs.massagePressure || guestPrefs.favoriteScent || appointment?.guest?.notes) && (
              <div className="mt-2 pt-2 border-t border-white/[0.08] text-xs space-y-1">
                {guestPrefs.allergies && (
                  <div className="text-rose-300 font-medium">Allergies: {String(guestPrefs.allergies)}</div>
                )}
                {guestPrefs.massagePressure && (
                  <div className="text-slate-300">Pressure preference: {String(guestPrefs.massagePressure)}</div>
                )}
                {guestPrefs.favoriteScent && (
                  <div className="text-slate-300">Favorite scent: {String(guestPrefs.favoriteScent)}</div>
                )}
                {appointment?.guest?.notes && (
                  <div className="text-slate-400">Guest notes: {appointment.guest.notes}</div>
                )}
              </div>
            )}
          </section>

          {/* Summary & Recommendations (after wrap-up) */}
          {(roomData?.professionalSummary || followUps.length > 0 || rating) && (
            <section className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300 uppercase tracking-wider">
                <Sparkles className="h-3.5 w-3.5" /> Wrap-Up & Outcome
              </div>
              {roomData?.professionalSummary && (
                <p className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {roomData.professionalSummary}
                </p>
              )}
              {followUps.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Recommendations</div>
                  {followUps.map((f, idx) => (
                    <div key={f.id || idx} className="rounded-lg border border-white/[0.08] bg-[#08101c]/70 px-2.5 py-2 text-xs">
                      <span className="text-[10px] font-semibold text-teal-300">{f.type}</span>
                      <div className="text-slate-200 mt-0.5">{f.note}</div>
                    </div>
                  ))}
                </div>
              )}
              {rating && (
                <div className="pt-2 border-t border-white/[0.08] space-y-1">
                  <div className="flex items-center gap-1 text-amber-300 text-xs font-semibold">
                    <Star className="h-3.5 w-3.5 fill-amber-300" /> Client rated {rating.rating}/5
                  </div>
                  {rating.review && <p className="text-xs text-slate-300 italic">“{rating.review}”</p>}
                </div>
              )}
            </section>
          )}

          {/* Intake Responses */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-200 uppercase tracking-wider">
              <ClipboardList className="h-3.5 w-3.5" /> Intake Responses
            </div>
            {intakes.length === 0 ? (
              <p className="text-xs text-slate-500">No intake responses submitted.</p>
            ) : (
              <div className="space-y-2">
                {intakes.map((item) => (
                  <div key={item.id} className="text-xs border-b border-white/[0.05] pb-1.5 last:border-0">
                    <div className="text-slate-400">{item.labelSnapshot || item.fieldKey}</div>
                    <div className="text-slate-100 mt-0.5 whitespace-pre-wrap">{item.value || '—'}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Event Timeline */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase tracking-wider">
              <Clock className="h-3.5 w-3.5" /> Session Timeline
            </div>
            {events.length === 0 ? (
              <p className="text-xs text-slate-500">No events recorded yet.</p>
            ) : (
              <ol className="space-y-2">
                {events.map((ev) => (
                  <li key={ev.id} className="flex items-start justify-between gap-2 text-xs">
                    <span className="text-slate-200">{EVENT_LABELS[ev.eventType] || ev.eventType}</span>
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {new Date(ev.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>

      {/* End Consultation Wrap-Up Modal */}
      {wrapUpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#0e192b] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold text-white">Complete Consultation & Wrap Up</h2>
                <p className="text-xs text-slate-400">
                  Save internal notes, a client-facing care summary, and recommended treatments or products.
                </p>
              </div>
              <button onClick={() => setWrapUpOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Client-Facing Summary & Care Plan
                </label>
                <textarea
                  rows={4}
                  value={professionalSummary}
                  onChange={(e) => setProfessionalSummary(e.target.value)}
                  placeholder="Share personalized skincare, wellness, or treatment advice visible to the client after this session…"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] p-3 text-sm text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Internal Specialist Notes (Staff Only)
                </label>
                <textarea
                  rows={2}
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  placeholder="Observations, sensitivities, or follow-up notes for therapists…"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] p-3 text-sm text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
                />
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300">Recommendations & Follow-Ups</label>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => addDraftFollowUp('TREATMENT')}
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-medium text-teal-200 hover:bg-teal-500/20"
                    >
                      <Plus className="h-3 w-3" /> Treatment
                    </button>
                    <button
                      type="button"
                      onClick={() => addDraftFollowUp('PRODUCT')}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
                    >
                      <Plus className="h-3 w-3" /> Product
                    </button>
                    <button
                      type="button"
                      onClick={() => addDraftFollowUp('NOTE')}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/10"
                    >
                      <Plus className="h-3 w-3" /> Care Note
                    </button>
                  </div>
                </div>

                {draftFollowUps.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/10 p-3 text-xs text-slate-500 text-center">
                    Add treatments or products so the client gets 1-tap booking & shopping buttons.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {draftFollowUps.map((f, idx) => (
                      <div key={idx} className="rounded-xl border border-white/[0.08] bg-[#08101c] p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-teal-300">{f.type}</span>
                          <button
                            type="button"
                            onClick={() => setDraftFollowUps((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-500 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {f.type === 'TREATMENT' && (
                          <SpaSelect
                            size="sm"
                            value={f.referenceId || ''}
                            onValueChange={(v) => {
                              const picked = catalogServices.find((s) => s.id === v);
                              setDraftFollowUps((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        referenceId: v || null,
                                        note: item.note || (picked ? `Recommended: ${picked.name}` : ''),
                                      }
                                    : item,
                                ),
                              );
                            }}
                            placeholder="Select a spa treatment…"
                            searchPlaceholder="Search treatments…"
                            aria-label="Select a spa treatment"
                            options={[
                              { value: '', label: 'Select a spa treatment…' },
                              ...catalogServices.map((s) => ({
                                value: s.id,
                                label: s.name,
                                description: `${s.durationMinutes} min · ₦${s.price.toLocaleString()}`,
                              })),
                            ]}
                          />
                        )}

                        {f.type === 'PRODUCT' && (
                          <SpaSelect
                            size="sm"
                            value={f.referenceId || ''}
                            onValueChange={(v) => {
                              const picked = catalogProducts.find((p) => p.id === v);
                              setDraftFollowUps((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        referenceId: v || null,
                                        note: item.note || (picked ? `Recommended: ${picked.name}` : ''),
                                      }
                                    : item,
                                ),
                              );
                            }}
                            placeholder="Select a retail product…"
                            searchPlaceholder="Search products…"
                            aria-label="Select a retail product"
                            options={[
                              { value: '', label: 'Select a retail product…' },
                              ...catalogProducts.map((p) => ({
                                value: p.id,
                                label: p.name,
                                description: `₦${p.price.toLocaleString()}`,
                              })),
                            ]}
                          />
                        )}

                        <input
                          value={f.note}
                          onChange={(e) =>
                            setDraftFollowUps((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, note: e.target.value } : item)),
                            )
                          }
                          placeholder="Dosage, reason, or care guidance…"
                          className="w-full rounded-lg border border-white/10 bg-[#0e192b] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] px-5 py-4">
              <button
                onClick={() => setWrapUpOpen(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                onClick={submitEndSession}
                disabled={ending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {ending ? 'Saving…' : 'Complete & Send Summary'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}