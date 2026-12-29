'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';

type ZoneOption = { id: string; name: string };

const SPECIALTY_OPTIONS = [
  'Massage Therapy',
  'Facial & Skincare',
  'Nail Technician',
  'Hair & Barber',
  'Body Treatments',
  'Waxing & Beauty',
  'Aromatherapy',
];

export default function SpecialistApplyPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params?.slug || '');
  const [spaName, setSpaName] = useState('Mobile Spa');
  const [zones, setZones] = useState<ZoneOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Nigeria');
  const [state, setState] = useState('');
  const [selectedZones, setSelectedZones] = useState<string[]>([]);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [payoutSchedule, setPayoutSchedule] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('WEEKLY');
  const [bio, setBio] = useState('');
  const [certificationUrl, setCertificationUrl] = useState('');

  useEffect(() => {
    if (!slug) return;
    fetch(`/api/public/spa/${encodeURIComponent(slug)}/apply`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setUnavailableMessage(
            data.error || 'Specialist applications are only available for Mobile Spa properties.',
          );
          return;
        }
        if (data.spaName) setSpaName(data.spaName);
        if (Array.isArray(data.zones)) setZones(data.zones);
      })
      .catch(() => setUnavailableMessage('Unable to load application form right now.'))
      .finally(() => setLoading(false));
  }, [slug]);

  function toggleItem(list: string[], value: string, setter: (next: string[]) => void) {
    setter(list.includes(value) ? list.filter((i) => i !== value) : [...list, value]);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (specialties.length === 0) {
      setError('Select at least one specialty.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          country,
          state: state.trim() || null,
          requestedZoneIds: selectedZones,
          specialties,
          payoutSchedule,
          bio: bio.trim() || null,
          certificationUrl: certificationUrl.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not submit application.');
        return;
      }
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#07111f] px-4 py-10 text-slate-100">
      <div className="mx-auto max-w-xl rounded-3xl border border-white/10 bg-[#0d192c] p-6 shadow-2xl sm:p-8">
        <Link href={`/spa-book/${encodeURIComponent(slug)}`} className="text-xs font-semibold text-cyan-400 hover:underline">
          ← Back to {spaName}
        </Link>
        <h1 className="mt-3 text-2xl font-bold text-white">Join as a Specialist</h1>
        <p className="mt-1 text-sm text-slate-400">
          Apply to work in your preferred zone(s) with <strong className="text-slate-200">{spaName}</strong> and receive commission payouts straight to your bank account.
        </p>

        {loading ? (
          <p className="mt-6 text-sm text-slate-400">Loading available zones…</p>
        ) : unavailableMessage ? (
          <div className="mt-6 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5 text-sm text-amber-100">
            <div className="font-bold text-white">Applications unavailable</div>
            <p className="mt-1 text-xs text-amber-100/90">{unavailableMessage}</p>
            <Link
              href={`/spa-book/${encodeURIComponent(slug)}`}
              className="mt-4 inline-flex rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              Return to booking page
            </Link>
          </div>
        ) : submitted ? (
          <div className="mt-6 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-5 text-sm text-emerald-200">
            <div className="font-bold text-white">Application submitted</div>
            <p className="mt-1">
              Our team will review your profile and notify you at <strong>{email}</strong> once approved.
            </p>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="text-slate-300">Full name</span>
                <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#08111e] px-3 text-sm text-white outline-none focus:border-cyan-400" />
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">Phone / WhatsApp</span>
                <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#08111e] px-3 text-sm text-white outline-none focus:border-cyan-400" />
              </label>
            </div>
            <label className="block text-xs">
              <span className="text-slate-300">Email address</span>
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#08111e] px-3 text-sm text-white outline-none focus:border-cyan-400" />
            </label>

            <div>
              <span className="mb-1.5 block text-xs text-slate-300">Specialties</span>
              <div className="flex flex-wrap gap-2">
                {SPECIALTY_OPTIONS.map((spec) => {
                  const active = specialties.includes(spec);
                  return (
                    <button
                      key={spec}
                      type="button"
                      onClick={() => toggleItem(specialties, spec, setSpecialties)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                        active ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200' : 'border-white/10 bg-[#08111e] text-slate-300'
                      }`}
                    >
                      {spec}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="text-slate-300">Country</span>
                <input required value={country} onChange={(e) => setCountry(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#08111e] px-3 text-sm text-white outline-none focus:border-cyan-400" />
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">State / Region</span>
                <input value={state} onChange={(e) => setState(e.target.value)} placeholder="e.g. Lagos, FCT Abuja" className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#08111e] px-3 text-sm text-white outline-none focus:border-cyan-400" />
              </label>
            </div>

            {zones.length > 0 && (
              <div>
                <span className="mb-1.5 block text-xs text-slate-300">Preferred service zone(s)</span>
                <div className="flex flex-wrap gap-2">
                  {zones.map((z) => {
                    const active = selectedZones.includes(z.id);
                    return (
                      <button
                        key={z.id}
                        type="button"
                        onClick={() => toggleItem(selectedZones, z.id, setSelectedZones)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                          active ? 'border-teal-400 bg-teal-500/20 text-teal-200' : 'border-white/10 bg-[#08111e] text-slate-300'
                        }`}
                      >
                        {z.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <span className="mb-1.5 block text-xs text-slate-300">Preferred commission payout schedule</span>
              <div className="grid grid-cols-3 gap-2">
                {(['DAILY', 'WEEKLY', 'MONTHLY'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setPayoutSchedule(opt)}
                    className={`rounded-xl border py-2 text-xs font-semibold transition ${
                      payoutSchedule === opt ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200' : 'border-white/10 bg-[#08111e] text-slate-300'
                    }`}
                  >
                    {opt[0] + opt.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-xs">
              <span className="text-slate-300">Short bio / experience (optional)</span>
              <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#08111e] p-3 text-sm text-white outline-none focus:border-cyan-400" />
            </label>

            <label className="block text-xs">
              <span className="text-slate-300">Certification / portfolio URL (optional)</span>
              <input type="url" value={certificationUrl} onChange={(e) => setCertificationUrl(e.target.value)} placeholder="https://..." className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#08111e] px-3 text-sm text-white outline-none focus:border-cyan-400" />
            </label>

            {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="h-11 w-full rounded-xl bg-cyan-500 text-sm font-bold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
            >
              {submitting ? 'Submitting…' : 'Submit application →'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
