'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Room, RoomEvent, Track } from 'livekit-client';
import '../../../spa-portal.css';

type Msg = { id: string; senderType: string; body: string; createdAt: string };
type FollowUpItem = {
  id: string;
  type: 'TREATMENT' | 'PRODUCT' | 'NOTE';
  referenceId: string | null;
  note: string;
  treatment: { id: string; name: string; price: number; durationMinutes: number } | null;
  product: { id: string; name: string; price: number; inStock: boolean } | null;
};

type RoomDetail = {
  room: {
    id: string;
    status: string;
    channel: 'CHAT' | 'VOICE' | 'VIDEO';
    scheduledStart: string;
    scheduledEnd: string;
    durationSeconds: number | null;
    professionalSummary: string | null;
  };
  appointment: {
    appointmentNumber: string;
    customerName: string;
    serviceName: string;
  };
  consultant: {
    displayName: string;
    consultantPhotoUrl: string | null;
    consultantRatingAvg: number | null;
    consultantRatingCount: number;
  };
  rating: { id: string; rating: number; review: string | null } | null;
  followUps: FollowUpItem[];
};

function ConsultationRoomInner() {
  const params = useParams<{ slug: string; id: string }>();
  const searchParams = useSearchParams();
  const slug = params.slug;
  const id = params.id;
  const accessToken = searchParams.get('token') || '';

  const [detail, setDetail] = useState<RoomDetail | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatToken, setChatToken] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [livekitUrl, setLivekitUrl] = useState<string | null>(null);
  const [livekitToken, setLivekitToken] = useState<string | null>(null);
  const [channel, setChannel] = useState<'CHAT' | 'VOICE' | 'VIDEO'>('CHAT');
  const [mediaConnected, setMediaConnected] = useState(false);
  const [remoteVideoActive, setRemoteVideoActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);

  // Rating form state
  const [selectedStars, setSelectedStars] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  const lkRoomRef = useRef<Room | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const authHeaders = useCallback(
    (overrideChatToken?: string): Record<string, string> => {
      const h: Record<string, string> = {};
      if (accessToken) h['x-consultation-token'] = accessToken;
      const ct = overrideChatToken ?? chatToken;
      if (ct) h['x-chat-token'] = ct;
      return h;
    },
    [accessToken, chatToken],
  );

  const authQuery = accessToken ? `?token=${encodeURIComponent(accessToken)}` : '';

  const loadMessages = useCallback(
    async (overrideChatToken?: string) => {
      try {
        const res = await fetch(
          `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/messages${authQuery}`,
          { headers: authHeaders(overrideChatToken), cache: 'no-store' },
        );
        if (res.ok) {
          const json = await res.json();
          setMessages(json.messages || []);
        }
      } catch {
        // transient polling error ignored
      }
    },
    [slug, id, authQuery, authHeaders],
  );

  const loadDetail = useCallback(
    async (overrideChatToken?: string) => {
      try {
        const res = await fetch(
          `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}${authQuery}`,
          { headers: authHeaders(overrideChatToken), cache: 'no-store' },
        );
        if (res.ok) {
          const json = (await res.json()) as RoomDetail;
          setDetail(json);
          setChannel(json.room.channel);
          setAuthError(null);
        } else if (res.status === 401 || res.status === 403) {
          const json = await res.json().catch(() => ({}));
          setAuthError(json.error || 'Please open this room from your booking confirmation or sign in.');
        }
      } catch {
        // non-fatal
      }
    },
    [slug, id, authQuery, authHeaders],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/join-token${authQuery}`,
          { method: 'POST', headers: authHeaders() },
        );
        if (!active) return;
        const json = await res.json().catch(() => ({}));
        if (res.ok) {
          const ct = json.token || '';
          setChatToken(ct);
          if (json.channel) setChannel(json.channel);
          setLivekitUrl(json.livekitUrl || null);
          setLivekitToken(json.livekitToken || null);
          await Promise.all([loadDetail(ct), loadMessages(ct)]);
        } else {
          // Still try loading room details in case the session is already ENDED
          await Promise.all([loadDetail(), loadMessages()]);
        }
      } catch {
        await Promise.all([loadDetail(), loadMessages()]);
      }
    })();

    const t = setInterval(() => {
      void loadMessages();
      void loadDetail();
    }, 4000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [slug, id, authQuery, authHeaders, loadDetail, loadMessages]);

  const isEnded = detail?.room?.status === 'ENDED';

  useEffect(() => {
    if (!livekitUrl || !livekitToken || isEnded || (channel !== 'VOICE' && channel !== 'VIDEO')) return;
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
      if (track.kind === Track.Kind.Video) setRemoteVideoActive(false);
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
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          setMicMuted(false);
        } catch {
          setMicMuted(true);
        }
        if (channel === 'VIDEO') {
          try {
            await room.localParticipant.setCameraEnabled(true);
            setCamOff(false);
            attachLocalCam();
          } catch {
            setCamOff(true);
          }
        }
      })
      .catch(() => {
        if (active) setMediaConnected(false);
      });

    return () => {
      active = false;
      lkRoomRef.current = null;
      void room.disconnect();
    };
  }, [livekitUrl, livekitToken, isEnded, channel, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const toggleMic = async () => {
    const room = lkRoomRef.current;
    if (!room) return;
    const next = !micMuted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!next);
      setMicMuted(next);
    } catch {
      // ignore
    }
  };

  const toggleCam = async () => {
    const room = lkRoomRef.current;
    if (!room) return;
    const next = !camOff;
    try {
      await room.localParticipant.setCameraEnabled(!next);
      setCamOff(next);
      if (!next) {
        const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (pub?.track && localVideoRef.current) pub.track.attach(localVideoRef.current);
      }
    } catch {
      // ignore
    }
  };

  const send = async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/messages${authQuery}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders() },
          body: JSON.stringify({ body: trimmed }),
        },
      );
      if (res.ok) {
        setInput('');
        try {
          if (lkRoomRef.current && mediaConnected) {
            const payload = new TextEncoder().encode(JSON.stringify({ type: 'NEW_MESSAGE', at: Date.now() }));
            await lkRoomRef.current.localParticipant.publishData(payload, { reliable: true });
          }
        } catch {
          // polling fallback handles delivery
        }
        await loadMessages();
      }
    } finally {
      setSending(false);
    }
  };

  const submitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setRatingBusy(true);
    setRatingError(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/rating${authQuery}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders() },
          body: JSON.stringify({ rating: selectedStars, review: reviewText.trim() || null }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not submit rating');
      await loadDetail();
    } catch (err) {
      setRatingError(err instanceof Error ? err.message : 'Unable to submit rating');
    } finally {
      setRatingBusy(false);
    }
  };

  if (authError && !detail) {
    return (
      <div className="spa-portal flex min-h-[100dvh] items-center justify-center p-5">
        <div className="spa-surface w-full max-w-md space-y-4 p-7 text-center">
          <h1 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
            Access verification needed
          </h1>
          <p className="text-xs leading-relaxed text-[color:var(--muted)]">{authError}</p>
          <Link href={`/spa-book/${encodeURIComponent(slug)}/my-bookings`} className="spa-button spa-button-ink w-full">
            Go to My Bookings
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="spa-portal flex min-h-[100dvh] flex-col">
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-[color:var(--line)] bg-[var(--surface-glass)] px-4 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href={`/spa-book/${encodeURIComponent(slug)}`}
            aria-label="Back to Spa Portal"
            className="spa-icon-button shrink-0"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}>
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </Link>
          <div className="min-w-0">
            <span className="spa-eyebrow text-[color:var(--champagne)]">
              {detail?.consultant?.displayName || 'Private session'}
            </span>
            <h1 className="spa-display truncate text-xl font-semibold leading-none text-[color:var(--ink)]">
              {detail?.appointment?.serviceName || 'Consultation Room'}
            </h1>
          </div>
        </div>
        <span className={`spa-badge shrink-0 ${isEnded ? 'spa-badge-soft' : 'spa-badge-success'}`}>
          {isEnded ? 'Completed' : remoteVideoActive ? 'Live Video' : mediaConnected ? 'Audio Live' : 'Connected'}
        </span>
      </header>

      {/* Post-Session Summary & Recommendations View */}
      {isEnded && detail ? (
        <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 p-4 pb-12">
          <section className="spa-ink-panel p-6 text-center space-y-2">
            <span className="spa-eyebrow justify-center text-[#e5cfa4]">Session Complete</span>
            <h2 className="spa-display text-3xl font-semibold text-white">
              Thank you for consulting with {detail.consultant.displayName}
            </h2>
            <p className="text-xs text-white/75">
              {detail.appointment.appointmentNumber}
              {detail.room.durationSeconds ? ` · ${Math.max(1, Math.round(detail.room.durationSeconds / 60))} min` : ''}
            </p>
          </section>

          {detail.room.professionalSummary && (
            <section className="spa-surface p-5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--champagne)]">
                Your Personalized Summary
              </h3>
              <p className="text-sm leading-relaxed text-[color:var(--ink-2)] whitespace-pre-wrap">
                {detail.room.professionalSummary}
              </p>
            </section>
          )}

          {detail.followUps.length > 0 && (
            <section className="spa-surface p-5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--champagne)]">
                Recommended For You
              </h3>
              <div className="space-y-3">
                {detail.followUps.map((f) => (
                  <div
                    key={f.id}
                    className="flex flex-col gap-3 rounded-2xl border border-[color:var(--line)] bg-[#f9f5ee] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <span className="spa-badge spa-badge-soft text-[10px]">{f.type}</span>
                      <div className="text-sm font-semibold text-[color:var(--ink)]">
                        {f.treatment?.name || f.product?.name || 'Care Guidance'}
                      </div>
                      {f.note && <p className="text-xs text-[color:var(--muted)]">{f.note}</p>}
                      {f.treatment && (
                        <p className="text-xs font-medium text-[color:var(--ink-2)]">
                          {f.treatment.durationMinutes} min · ₦{f.treatment.price.toLocaleString()}
                        </p>
                      )}
                      {f.product && (
                        <p className="text-xs font-medium text-[color:var(--ink-2)]">
                          ₦{f.product.price.toLocaleString()}
                          {!f.product.inStock ? ' · Currently out of stock' : ''}
                        </p>
                      )}
                    </div>
                    {f.treatment && (
                      <Link
                        href={`/spa-book/${encodeURIComponent(slug)}/book?serviceId=${encodeURIComponent(f.treatment.id)}`}
                        className="spa-button spa-button-ink spa-button-sm shrink-0"
                      >
                        Book treatment
                      </Link>
                    )}
                    {f.product && f.product.inStock && (
                      <Link
                        href={`/spa-book/${encodeURIComponent(slug)}/products/${encodeURIComponent(f.product.id)}`}
                        className="spa-button spa-button-brand spa-button-sm shrink-0"
                      >
                        View product
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Rating & Review */}
          <section className="spa-surface p-5 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--champagne)]">
              Rate Your Consultation
            </h3>
            {detail.rating ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1 text-lg text-[#c59a45]">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <span key={n}>{n <= detail.rating!.rating ? '★' : '☆'}</span>
                  ))}
                  <span className="ml-2 text-xs font-medium text-[color:var(--ink-2)]">
                    Thank you for your feedback!
                  </span>
                </div>
                {detail.rating.review && (
                  <p className="text-xs italic text-[color:var(--muted)]">“{detail.rating.review}”</p>
                )}
              </div>
            ) : (
              <form onSubmit={submitRating} className="space-y-3">
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSelectedStars(n)}
                      aria-label={`Rate ${n} stars`}
                      className={`text-2xl transition ${
                        n <= selectedStars ? 'text-[#c59a45] scale-110' : 'text-[#d4cbbd]'
                      }`}
                    >
                      ★
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  placeholder="Share how your specialist helped you (optional)…"
                  className="spa-field w-full"
                />
                {ratingError && <p className="text-xs text-[#9e352e]">{ratingError}</p>}
                <button type="submit" disabled={ratingBusy} className="spa-button spa-button-ink w-full sm:w-auto">
                  {ratingBusy ? 'Submitting…' : 'Submit review'}
                </button>
              </form>
            )}
          </section>

          {messages.length > 0 && (
            <section className="spa-surface p-4">
              <button
                type="button"
                onClick={() => setShowTranscript((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-semibold text-[color:var(--ink)]"
              >
                <span>Session transcript ({messages.length} messages)</span>
                <span>{showTranscript ? 'Hide' : 'Show'}</span>
              </button>
              {showTranscript && (
                <div className="mt-3 max-h-72 space-y-2 overflow-y-auto border-t border-[color:var(--line)] pt-3">
                  {messages.map((m) => (
                    <div key={m.id} className="text-xs">
                      <span className="font-semibold text-[color:var(--ink)]">
                        {m.senderType === 'CUSTOMER' ? 'You' : detail.consultant.displayName}:
                      </span>{' '}
                      <span className="text-[color:var(--ink-2)] whitespace-pre-wrap">{m.body}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <div className="flex flex-wrap justify-center gap-2.5">
            <Link href={`/spa-book/${encodeURIComponent(slug)}/consultations`} className="spa-button spa-button-outline">
              Book another consultation
            </Link>
            <Link href={`/spa-book/${encodeURIComponent(slug)}`} className="spa-button spa-button-ink">
              Back to Spa Portal
            </Link>
          </div>
        </main>
      ) : (
        /* Live Session View */
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col overflow-hidden p-4 h-[calc(100dvh-64px)]">
          {(channel === 'VIDEO' || channel === 'VOICE') && (
            <div className="mb-3 overflow-hidden rounded-2xl border border-[color:var(--line)] bg-[#101f19] shadow-md shrink-0">
              {channel === 'VIDEO' ? (
                <div className="relative aspect-video w-full flex items-center justify-center">
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className={`h-full w-full object-cover ${remoteVideoActive ? 'block' : 'hidden'}`}
                  />
                  {!remoteVideoActive && (
                    <div className="px-4 text-center text-xs text-white/75">
                      {mediaConnected
                        ? `Waiting for ${detail?.consultant?.displayName || 'your specialist'}’s video…`
                        : 'Connecting live video… chat is available below.'}
                    </div>
                  )}
                  <div className="absolute bottom-2.5 right-2.5 h-20 w-28 overflow-hidden rounded-xl border border-white/25 bg-black/50 shadow-lg">
                    <video
                      ref={localVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`h-full w-full object-cover -scale-x-100 ${camOff ? 'hidden' : 'block'}`}
                    />
                    {camOff && (
                      <div className="flex h-full w-full items-center justify-center text-[10px] text-white/70">
                        Cam off
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="px-4 py-4 text-center text-xs text-white/85">
                  {mediaConnected
                    ? `Live voice connected with ${detail?.consultant?.displayName || 'your specialist'}`
                    : 'Connecting voice audio… chat is ready below.'}
                </div>
              )}

              <div className="flex items-center justify-center gap-2 border-t border-white/10 bg-[#0b1612] px-3 py-2">
                <button
                  type="button"
                  disabled={!mediaConnected}
                  onClick={() => void toggleMic()}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                    micMuted ? 'bg-rose-600 text-white' : 'bg-white/15 text-white'
                  }`}
                >
                  {micMuted ? 'Unmute Mic' : 'Mute Mic'}
                </button>
                {channel === 'VIDEO' && (
                  <button
                    type="button"
                    disabled={!mediaConnected}
                    onClick={() => void toggleCam()}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                      camOff ? 'bg-rose-600 text-white' : 'bg-white/15 text-white'
                    }`}
                  >
                    {camOff ? 'Start Camera' : 'Stop Camera'}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="spa-surface flex-1 space-y-2.5 overflow-y-auto p-4 min-h-[200px]">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-xs text-[color:var(--muted)]">
                <p className="font-semibold text-[color:var(--ink-2)]">Welcome to your private consultation</p>
                <p className="mt-1 max-w-xs">Send a message below to begin chatting with your specialist.</p>
              </div>
            ) : (
              messages.map((m) => {
                const isMe = m.senderType === 'CUSTOMER';
                return (
                  <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                        isMe
                          ? 'rounded-br-sm bg-[color:var(--ink)] text-[#fffdf9]'
                          : 'rounded-bl-sm bg-[#f2ece1] text-[color:var(--ink)]'
                      }`}
                    >
                      <div className="whitespace-pre-wrap">{m.body}</div>
                    </div>
                    <span className="mt-0.5 px-1 text-[10px] text-[color:var(--muted)]">
                      {isMe ? 'You' : detail?.consultant?.displayName || 'Specialist'} ·{' '}
                      {new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          <div className="mt-3 flex items-center gap-2 pb-[env(safe-area-inset-bottom)]">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              className="spa-field flex-1"
              placeholder="Write a message..."
              aria-label="Consultation message"
            />
            <button
              type="button"
              disabled={sending || !input.trim()}
              onClick={() => void send()}
              className="spa-button spa-button-ink shrink-0 px-5"
            >
              Send
            </button>
          </div>
        </main>
      )}
    </div>
  );
}

export default function ConsultationRoomPage() {
  return (
    <Suspense
      fallback={
        <div className="spa-portal flex min-h-[100dvh] items-center justify-center p-6 text-sm text-[color:var(--muted)]">
          Loading consultation room…
        </div>
      }
    >
      <ConsultationRoomInner />
    </Suspense>
  );
}