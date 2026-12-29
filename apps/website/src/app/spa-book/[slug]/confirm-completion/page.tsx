'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';

type ConfirmationData = {
  id: string;
  status: string;
  serviceName: string;
  therapistName: string;
  earnedAt: string;
  autoReleaseAt: string | null;
  clientConfirmedAt: string | null;
  disputedAt: string | null;
};

export default function ConfirmCompletionPage() {
  const params = useParams<{ slug: string }>();
  const searchParams = useSearchParams();
  const slug = String(params?.slug || '');
  const token = searchParams.get('token') || '';

  const [spaName, setSpaName] = useState('Mobile Spa');
  const [data, setData] = useState<ConfirmationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showIssue, setShowIssue] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!slug || !token) {
      setError('Missing confirmation token.');
      setLoading(false);
      return;
    }
    fetch(`/api/public/spa/${encodeURIComponent(slug)}/confirm-completion?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Confirmation link is invalid.');
        setSpaName(json.spaName || 'Mobile Spa');
        setData(json.confirmation);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load confirmation.'))
      .finally(() => setLoading(false));
  }, [slug, token]);

  async function submitAction(action: 'CONFIRM' | 'REPORT_ISSUE') {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/confirm-completion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          action,
          ...(action === 'REPORT_ISSUE' ? { reason } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Could not update confirmation.');
        return;
      }
      setData((prev) => (prev ? { ...prev, status: json.confirmation.status } : prev));
      setDoneMessage(
        action === 'CONFIRM'
          ? 'Thank you! Your appointment is confirmed and the specialist commission has been released.'
          : 'Issue reported. Commission payout is on hold while our team reviews your appointment.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#07111f] px-4 py-10 text-slate-100">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0d192c] p-6 shadow-2xl sm:p-8">
        <div className="text-xs font-semibold uppercase tracking-widest text-cyan-400">{spaName}</div>
        <h1 className="mt-2 text-2xl font-bold text-white">Confirm Appointment</h1>

        {loading ? (
          <p className="mt-5 text-sm text-slate-400">Loading details…</p>
        ) : doneMessage ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
              {doneMessage}
            </div>
            <Link href={`/spa-book/${encodeURIComponent(slug)}`} className="block text-center text-xs font-semibold text-cyan-400 hover:underline">
              Back to {spaName}
            </Link>
          </div>
        ) : error && !data ? (
          <div className="mt-5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</div>
        ) : data ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-white/10 bg-[#08111e] p-4 text-sm">
              <div className="font-semibold text-white">{data.serviceName}</div>
              <div className="mt-1 text-xs text-slate-400">Specialist: {data.therapistName}</div>
              <div className="mt-1 text-xs text-slate-400">
                Completed: {new Date(data.earnedAt).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}
              </div>
              <div className="mt-2 inline-block rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-cyan-200">
                {data.status.replace(/_/g, ' ')}
              </div>
            </div>

            {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>}

            {!['PAID', 'REVERSED', 'RELEASED'].includes(data.status) && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitAction('CONFIRM')}
                  className="h-11 w-full rounded-xl bg-emerald-500 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {busy ? 'Processing…' : 'Confirm Completed ✓'}
                </button>
                {!showIssue ? (
                  <button
                    type="button"
                    onClick={() => setShowIssue(true)}
                    className="h-10 w-full rounded-xl border border-white/10 text-xs font-semibold text-slate-300 hover:bg-white/5"
                  >
                    Report an issue
                  </button>
                ) : (
                  <div className="space-y-2 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3">
                    <textarea
                      rows={3}
                      placeholder="Briefly describe what happened…"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-[#08111e] p-2.5 text-xs text-white outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      disabled={busy || reason.trim().length < 5}
                      onClick={() => submitAction('REPORT_ISSUE')}
                      className="h-10 w-full rounded-xl bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      Submit Issue &amp; Hold Payout
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}
