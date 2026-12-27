'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import '../../../spa-portal.css';

type RoomDetail = {
  room: {
    id: string;
    status: string;
    channel: string;
    scheduledStart: string;
    scheduledEnd: string;
    consultantJoinedAt: string | null;
  };
  appointment: {
    appointmentNumber: string;
    customerName: string;
    serviceName: string;
  };
  consultant: {
    displayName: string;
    specialties: string[];
    consultantBio: string | null;
    consultantPhotoUrl: string | null;
    consultantRatingAvg: number | null;
    consultantRatingCount: number;
  };
};

function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.round((new Date(targetIso).getTime() - nowMs) / 1000);
  if (diffSec <= 0) return 'Session time has arrived';
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  if (h > 0) return `Starts in ${h}h ${m}m`;
  return `Starts in ${m}m ${String(s).padStart(2, '0')}s`;
}

function WaitingRoomInner() {
  const params = useParams<{ slug: string; id: string }>();
  const searchParams = useSearchParams();
  const slug = params.slug;
  const id = params.id;
  const accessToken = searchParams.get('token') || '';

  const [status, setStatus] = useState<'CONNECTING' | 'WAITING' | 'ERROR'>('CONNECTING');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detail, setDetail] = useState<RoomDetail | null>(null);
  const [chatToken, setChatToken] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [avatarError, setAvatarError] = useState(false);

  // Device readiness test
  const [testingMedia, setTestingMedia] = useState(false);
  const [mediaTestMsg, setMediaTestMsg] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const stopMediaTest = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setTestingMedia(false);
    setMicLevel(0);
  }, []);

  useEffect(() => () => stopMediaTest(), [stopMediaTest]);

  const buildAuthQuery = useCallback(
    () => (accessToken ? `?token=${encodeURIComponent(accessToken)}` : ''),
    [accessToken],
  );

  const loadDetail = useCallback(
    async (cToken?: string) => {
      try {
        const headers: Record<string, string> = {};
        if (accessToken) headers['x-consultation-token'] = accessToken;
        if (cToken || chatToken) headers['x-chat-token'] = cToken || chatToken;
        const res = await fetch(
          `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}${buildAuthQuery()}`,
          { headers, cache: 'no-store' },
        );
        if (res.ok) {
          const json = (await res.json()) as RoomDetail;
          setDetail(json);
        }
      } catch {
        // non-fatal during polling
      }
    },
    [slug, id, accessToken, chatToken, buildAuthQuery],
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const headers: Record<string, string> = {};
        if (accessToken) headers['x-consultation-token'] = accessToken;
        const res = await fetch(
          `/api/public/spa/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/join-token${buildAuthQuery()}`,
          { method: 'POST', headers },
        );
        if (!active) return;
        const json = await res.json().catch(() => ({}));
        if (res.ok) {
          const issued = json.token || '';
          setChatToken(issued);
          setStatus('WAITING');
          await loadDetail(issued);
        } else {
          setStatus('ERROR');
          setErrorMsg(json.error || 'Unable to enter this consultation room right now.');
        }
      } catch {
        if (active) {
          setStatus('ERROR');
          setErrorMsg('Connection issue. Please refresh and try again.');
        }
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [slug, id, accessToken, buildAuthQuery, loadDetail]);

  useEffect(() => {
    if (status !== 'WAITING') return;
    const poll = setInterval(() => void loadDetail(), 5000);
    return () => clearInterval(poll);
  }, [status, loadDetail]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const startMediaTest = async () => {
    const wantVideo = detail?.room?.channel === 'VIDEO';
    setMediaTestMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: wantVideo,
      });
      streamRef.current = stream;
      setTestingMedia(true);
      if (wantVideo && previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
      }
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
          setMicLevel(Math.min(100, Math.round(avg * 2)));
          rafRef.current = requestAnimationFrame(loop);
        };
        loop();
      }
      setMediaTestMsg(wantVideo ? 'Camera & microphone look great.' : 'Microphone is active and ready.');
    } catch {
      setMediaTestMsg('Permission denied or device unavailable. You can still use live chat.');
    }
  };

  const channel = detail?.room?.channel || 'CHAT';
  const roomEnded = detail?.room?.status === 'ENDED';
  const specialistReady =
    Boolean(detail?.room?.consultantJoinedAt) || detail?.room?.status === 'ACTIVE';
  const roomHref = `/spa-book/${encodeURIComponent(slug)}/consultations/${encodeURIComponent(id)}/room${
    accessToken ? `?token=${encodeURIComponent(accessToken)}` : ''
  }`;

  return (
    <div className="spa-portal flex min-h-[100dvh] flex-col items-center justify-center p-5">
      <div className="spa-surface spa-rise w-full max-w-lg space-y-5 p-6 sm:p-8">
        <div className="flex flex-col items-center text-center">
          {detail?.consultant?.consultantPhotoUrl && !avatarError ? (
            <img
              src={detail.consultant.consultantPhotoUrl}
              alt={detail.consultant.displayName}
              onError={() => setAvatarError(true)}
              className="h-20 w-20 rounded-full border-2 border-[color:var(--brand-line)] object-cover shadow-md"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
              {status === 'CONNECTING' ? (
                <span className="spa-spin h-7 w-7 rounded-full border-2 border-[color:var(--brand-line)] border-t-[color:var(--brand-deep)]" />
              ) : status === 'ERROR' ? (
                <svg className="h-7 w-7 text-[#9e352e]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v4M12 16h.01" />
                </svg>
              ) : (
                <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}>
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
                </svg>
              )}
            </div>
          )}

          <span className="spa-eyebrow mt-4 justify-center text-[color:var(--champagne)]">
            Private {channel} Consultation
          </span>
          <h1 className="spa-display mt-1 text-3xl font-semibold text-[color:var(--ink)]">
            {status === 'CONNECTING'
              ? 'Preparing your sanctuary'
              : status === 'ERROR'
                ? 'Room unavailable'
                : roomEnded
                  ? 'Consultation completed'
                  : specialistReady
                    ? 'Your specialist is ready'
                    : 'You are checked in'}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)]">
            {status === 'CONNECTING'
              ? 'Securing your private encrypted session…'
              : status === 'ERROR'
                ? errorMsg
                : roomEnded
                  ? 'View your specialist’s summary, tailored recommendations, and leave a rating.'
                  : specialistReady
                    ? `${detail?.consultant?.displayName || 'Your specialist'} has entered the room. Join when you are ready.`
                    : `We’ve notified ${detail?.consultant?.displayName || 'your specialist'} that you have arrived.`}
          </p>
        </div>

        {detail && status === 'WAITING' && (
          <div className="rounded-2xl border border-[color:var(--line)] bg-[#f7f2e9] p-4 space-y-2 text-left">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[color:var(--ink)]">
                {detail.appointment.serviceName}
              </div>
              <span className="spa-badge spa-badge-soft text-[10px]">
                {detail.appointment.appointmentNumber}
              </span>
            </div>
            <div className="text-xs text-[color:var(--muted)]">
              With <strong className="text-[color:var(--ink-2)]">{detail.consultant.displayName}</strong>
              {detail.consultant.consultantRatingCount > 0 && detail.consultant.consultantRatingAvg != null
                ? ` · ★ ${detail.consultant.consultantRatingAvg.toFixed(1)}`
                : ''}
            </div>
            {!roomEnded && (
              <div className="flex items-center justify-between pt-2 border-t border-[color:var(--line)] text-xs">
                <span className="text-[color:var(--muted)]">
                  {new Date(detail.room.scheduledStart).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
                <span
                  className={`font-semibold ${
                    specialistReady ? 'text-emerald-700' : 'text-[color:var(--brand-text)]'
                  }`}
                >
                  {specialistReady ? '● Ready now' : formatCountdown(detail.room.scheduledStart, nowMs)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Camera & Microphone Readiness Test */}
        {status === 'WAITING' && !roomEnded && (channel === 'VIDEO' || channel === 'VOICE') && (
          <div className="rounded-2xl border border-[color:var(--line)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[color:var(--ink)]">
                {channel === 'VIDEO' ? 'Camera & Mic Check' : 'Microphone Check'}
              </span>
              <button
                type="button"
                onClick={testingMedia ? stopMediaTest : () => void startMediaTest()}
                className="text-xs font-semibold text-[color:var(--brand-text)] underline"
              >
                {testingMedia ? 'Stop test' : 'Test devices'}
              </button>
            </div>
            {testingMedia && channel === 'VIDEO' && (
              <video
                ref={previewVideoRef}
                autoPlay
                muted
                playsInline
                className="aspect-video w-full rounded-xl bg-[#101f19] object-cover -scale-x-100"
              />
            )}
            {testingMedia && (
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-[color:var(--muted)]">
                  <span>Microphone input level</span>
                  <span>{micLevel}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e8dfd1]">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
              </div>
            )}
            {mediaTestMsg && <p className="text-[11px] text-[color:var(--muted)]">{mediaTestMsg}</p>}
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          {status !== 'ERROR' && (
            <Link
              href={roomHref}
              onClick={stopMediaTest}
              className={`spa-button w-full ${specialistReady ? 'spa-button-brand' : 'spa-button-ink'}`}
            >
              {roomEnded ? 'View summary & recommendations' : 'Enter consultation room'}
            </Link>
          )}
          <Link
            href={`/spa-book/${encodeURIComponent(slug)}`}
            className="spa-button spa-button-outline spa-button-sm w-full"
          >
            Back to Spa Portal
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function ConsultationWaitingPage() {
  return (
    <Suspense
      fallback={
        <div className="spa-portal flex min-h-[100dvh] items-center justify-center p-6 text-sm text-[color:var(--muted)]">
          Loading waiting room…
        </div>
      }
    >
      <WaitingRoomInner />
    </Suspense>
  );
}