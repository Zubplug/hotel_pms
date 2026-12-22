'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Room, RoomEvent, Track } from 'livekit-client';

type Msg = { id: string; senderType: string; body: string; createdAt: string };

export default function ConsultationRoomPage() {
  const params = useParams<{ slug: string; id: string }>();
  const slug = params.slug;
  const id = params.id;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [livekitUrl, setLivekitUrl] = useState<string | null>(null);
  const [livekitToken, setLivekitToken] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/consultations/${id}/messages`);
    if (res.ok) {
      const json = await res.json();
      setMessages(json.messages || []);
    }
  };

  useEffect(() => {
    (async () => {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/consultations/${id}/join-token`, { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        setLivekitUrl(json.livekitUrl || null);
        setLivekitToken(json.livekitToken || null);
      }
    })();
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [slug, id]);

  useEffect(() => {
    if (!livekitUrl || !livekitToken) return;
    const room = new Room();
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Video && videoRef.current) {
        track.attach(videoRef.current);
      }
    });
    room.connect(livekitUrl, livekitToken).catch(() => {});
    return () => { room.disconnect(); };
  }, [livekitUrl, livekitToken]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const send = async () => {
    if (!input.trim()) return;
    await fetch(`/api/public/spa/${encodeURIComponent(slug)}/consultations/${id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: input.trim() }),
    });
    setInput('');
    await load();
  };

  return (
    <div className="min-h-screen flex flex-col p-4">
      <h1 className="text-xl font-semibold mb-3">Consultation</h1>
      {livekitToken && (
        <div className="mb-3">
          <video ref={videoRef} autoPlay playsInline className="w-full max-w-md rounded border" />
        </div>
      )}
      <div className="flex-1 overflow-y-auto border rounded p-3 space-y-2">
        {messages.map((m) => (
          <div key={m.id} className={`max-w-[70%] p-2 rounded ${m.senderType === 'CUSTOMER' ? 'ml-auto bg-primary text-primary-foreground' : 'bg-muted'}`}>
            <div className="text-xs opacity-70">{m.senderType}</div>
            <div className="whitespace-pre-wrap">{m.body}</div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div className="mt-3 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} className="flex-1 border rounded px-3 py-2" placeholder="Type a message..." />
        <button onClick={send} className="px-4 py-2 rounded bg-primary text-primary-foreground">Send</button>
      </div>
    </div>
  );
}