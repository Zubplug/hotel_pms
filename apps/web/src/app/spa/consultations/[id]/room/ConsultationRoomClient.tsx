'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Room, RoomEvent, Track } from 'livekit-client';

type Msg = { id: string; senderType: string; body: string; createdAt: string };

export default function ConsultationRoomClient() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<string>('SCHEDULED');
  const [livekitUrl, setLivekitUrl] = useState<string | null>(null);
  const [livekitToken, setLivekitToken] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  if (id === '__desktop__') {
    return (
      <main className="min-h-screen bg-[#09090B] text-[#F8F6F0] p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-white/[0.08] bg-[#111216] p-6 text-sm text-zinc-400">
          Select a consultation to continue.
        </div>
      </main>
    );
  }

  const load = async () => {
    try {
      const res = await fetch(`/api/v1/spa/consultations/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load');
      setStatus(json.room?.status || 'SCHEDULED');
      const mRes = await fetch(`/api/v1/spa/consultations/${id}/messages`);
      const mJson = await mRes.json();
      if (mRes.ok) setMessages(mJson.messages || []);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to load');
    }
  };

  useEffect(() => {
    (async () => {
      const res = await fetch(`/api/v1/spa/consultations/${id}/join-token`, { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        setLivekitUrl(json.livekitUrl || null);
        setLivekitToken(json.livekitToken || null);
      }
    })();
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [id]);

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
    setSending(true);
    try {
      const res = await fetch(`/api/v1/spa/consultations/${id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: input.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to send');
      setInput('');
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to send');
    } finally {
      setSending(false);
    }
  };

  const start = async () => {
    const res = await fetch(`/api/v1/spa/consultations/${id}/start`, { method: 'POST' });
    const json = await res.json();
    if (!res.ok) toast.error(json.error || 'Failed'); else { toast.success('Started'); load(); }
  };
  const end = async () => {
    const res = await fetch(`/api/v1/spa/consultations/${id}/end`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    const json = await res.json();
    if (!res.ok) toast.error(json.error || 'Failed'); else { toast.success('Ended'); load(); }
  };

  return (
    <div className="p-6 flex flex-col h-[calc(100vh-4rem)]">
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => router.push('/spa/consultations')} className="text-sm underline">← Back</button>
        <div className="flex gap-2 items-center">
          <span className="text-xs px-2 py-1 rounded bg-muted">{status}</span>
          {livekitToken && <span className="text-xs text-green-500">Media connected</span>}
          <button onClick={start} className="px-3 py-1.5 rounded border text-sm">Start</button>
          <button onClick={end} className="px-3 py-1.5 rounded border text-sm">End</button>
        </div>
      </div>
      {livekitToken && (
        <div className="mb-3">
          <video ref={videoRef} autoPlay playsInline className="w-full max-w-md rounded border" />
        </div>
      )}
      <div className="flex-1 overflow-y-auto border rounded p-3 space-y-2">
        {messages.map((m) => (
          <div key={m.id} className={`max-w-[70%] p-2 rounded ${m.senderType === 'CONSULTANT' ? 'ml-auto bg-primary text-primary-foreground' : 'bg-muted'}`}>
            <div className="text-xs opacity-70">{m.senderType}</div>
            <div className="whitespace-pre-wrap">{m.body}</div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div className="mt-3 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} className="flex-1 border rounded px-3 py-2" placeholder="Type a message..." />
        <button onClick={send} disabled={sending} className="px-4 py-2 rounded bg-primary text-primary-foreground">Send</button>
      </div>
    </div>
  );
}