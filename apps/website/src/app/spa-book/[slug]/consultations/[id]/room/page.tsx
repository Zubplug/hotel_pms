'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Room, RoomEvent, Track } from 'livekit-client';
import '../../../spa-portal.css';

type Msg = { id: string; senderType: string; body: string; createdAt: string };

export default function ConsultationRoomPage() {
  const params = useParams<{ slug: string; id: string }>();
  const slug = params.slug;
  const id = params.id;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [livekitUrl, setLivekitUrl] = useState<string | null>(null);
  const [livekitToken, setLivekitToken] = useState<string | null>(null);
  const [videoConnected, setVideoConnected] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/messages`,
      );
      if (res.ok) {
        const json = await res.json();
        setMessages(json.messages || []);
      }
    } catch {
      // Transient polling errors ignored
    }
  }, [slug, id]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(
          `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/join-token`,
          { method: 'POST' },
        );
        if (res.ok) {
          const json = await res.json();
          setLivekitUrl(json.livekitUrl || null);
          setLivekitToken(json.livekitToken || null);
        }
      } catch {
        // Ignore
      }
    })();
    void load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [slug, id, load]);

  useEffect(() => {
    if (!livekitUrl || !livekitToken) return;
    const room = new Room();
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Video && videoRef.current) {
        track.attach(videoRef.current);
        setVideoConnected(true);
      }
    });
    room.on(RoomEvent.Disconnected, () => setVideoConnected(false));
    room.connect(livekitUrl, livekitToken).catch(() => {});
    return () => {
      void room.disconnect();
    };
  }, [livekitUrl, livekitToken]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const send = async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body: trimmed }),
        },
      );
      if (res.ok) {
        setInput('');
        await load();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="spa-portal flex h-[100dvh] flex-col">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-[color:var(--line)] bg-[var(--surface-glass)] px-4 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-2.5">
          <Link
            href={`/spa-book/${encodeURIComponent(slug)}`}
            aria-label="Back to Spa Portal"
            className="spa-icon-button"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </Link>
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">Private session</span>
            <h1 className="spa-display text-xl font-semibold leading-none text-[color:var(--ink)]">
              Consultation Room
            </h1>
          </div>
        </div>
        <span className="spa-badge spa-badge-success">
          {videoConnected ? 'Live Video' : 'Connected'}
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col overflow-hidden p-4">
        {livekitToken && (
          <div className="mb-3 overflow-hidden rounded-2xl border border-[color:var(--line)] bg-[#101f19] shadow-md">
            <video ref={videoRef} autoPlay playsInline className="aspect-video w-full object-cover" />
          </div>
        )}

        <div className="spa-surface flex-1 space-y-2.5 overflow-y-auto p-4">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-[color:var(--muted)]">
              <p className="font-semibold text-[color:var(--ink-2)]">Welcome to your private consultation</p>
              <p className="mt-1 max-w-xs">Send a message below to begin chatting with your specialist.</p>
            </div>
          ) : (
            messages.map((m) => {
              const isMe = m.senderType === 'CUSTOMER';
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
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
                    {isMe ? 'You' : 'Specialist'} ·{' '}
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
    </div>
  );
}