'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MapPin,
  Monitor,
  ShieldCheck,
  Sparkles,
  Store,
} from 'lucide-react';
import { useLodgeCoreProvider as useLodgeCore } from '@/lib/desktop/DataProviderContext';

type Outlet = {
  id: string;
  name: string;
  type: string;
  posType: string;
  desktopTerminalEnabled: boolean;
};

type VerifiedProperty = {
  id: string;
  name: string;
};

function formatTerminalMode(posType: string): 'Front Desk' | 'Spa Reception' | 'Spa POS' | 'POS' {
  if (posType === 'FRONT_DESK') return 'Front Desk';
  if (posType === 'SPA_RECEPTION') return 'Spa Reception';
  if (posType === 'SPA_POS') return 'Spa POS';
  return 'POS';
}

function isSpaOutlet(outlet: Outlet | null | undefined): boolean {
  if (!outlet) return false;
  return outlet.type === 'SPA' || outlet.posType === 'SPA_POS' || outlet.posType === 'SPA_RECEPTION';
}

function suggestTerminalName(outlet: Outlet, spaMode?: 'SPA_RECEPTION' | 'SPA_POS'): string {
  if (outlet.posType === 'FRONT_DESK') return 'FRONT-DESK-01';
  if (isSpaOutlet(outlet)) {
    return spaMode === 'SPA_POS' ? 'SPA-POS-01' : 'SPA-DESK-01';
  }
  const slug = outlet.name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14);
  return slug ? `${slug}-01` : 'MAIN-POS-01';
}

export default function ProvisionTerminalPage() {
  const router = useRouter();
  const { provider } = useLodgeCore();

  const [enrollmentKey, setEnrollmentKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [property, setProperty] = useState<VerifiedProperty | null>(null);
  const [subscriptionExpiresAt, setSubscriptionExpiresAt] = useState<string | null>(null);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [outletId, setOutletId] = useState('');
  const [spaTerminalType, setSpaTerminalType] = useState<'SPA_RECEPTION' | 'SPA_POS'>('SPA_RECEPTION');
  const [outletQuery, setOutletQuery] = useState('');
  const [terminalName, setTerminalName] = useState('MAIN-POS-01');
  const [hasCustomName, setHasCustomName] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [error, setError] = useState('');

  function resetKeyState(value: string) {
    setEnrollmentKey(value);
    setProperty(null);
    setSubscriptionExpiresAt(null);
    setOutlets([]);
    setOutletId('');
    setOutletQuery('');
    setError('');
  }

  async function pasteEnrollmentKey() {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        resetKeyState(clip.trim());
      } else {
        setError('Clipboard is empty. Copy an enrollment key from the LodgeCore portal first.');
      }
    } catch {
      setError('Clipboard access was denied. Paste the enrollment key directly with Ctrl+V.');
    }
  }

  async function checkKey() {
    const trimmed = enrollmentKey.trim();
    if (!trimmed) {
      setError('Enter the property enrollment key first.');
      return;
    }
    setIsChecking(true);
    setError('');
    setProperty(null);
    setSubscriptionExpiresAt(null);
    setOutlets([]);
    setOutletId('');
    try {
      const result = await provider.system?.getTerminalActivationOptions?.({
        enrollmentKey: trimmed,
      });
      if (!result || result.success === false || !result.data) {
        throw new Error(result?.error || 'The enrollment key could not be verified.');
      }
      if (!result.data.outlets?.length) {
        throw new Error('This property has no active eligible outlets for a desktop terminal.');
      }
      const verifiedProperty = result.data.property;
      const verifiedPropertyName = verifiedProperty?.name ?? verifiedProperty?.propertyName;
      if (!verifiedProperty?.id || !verifiedPropertyName) {
        throw new Error('The activation service returned an incomplete property identity. Please try again.');
      }
      const nextOutlets = result.data.outlets as Outlet[];
      setProperty({ id: verifiedProperty.id, name: verifiedPropertyName });
      setSubscriptionExpiresAt(result.data.subscriptionExpiresAt ?? null);
      setOutlets(nextOutlets);
      setOutletId(nextOutlets[0].id);
      const defaultSpaMode = nextOutlets[0].posType === 'SPA_POS' ? 'SPA_POS' : 'SPA_RECEPTION';
      setSpaTerminalType(defaultSpaMode);
      if (!hasCustomName) {
        setTerminalName(suggestTerminalName(nextOutlets[0], defaultSpaMode));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to verify the enrollment key.');
    } finally {
      setIsChecking(false);
    }
  }

  function handleSelectOutlet(outlet: Outlet) {
    setOutletId(outlet.id);
    setError('');
    const defaultSpaMode = outlet.posType === 'SPA_POS' ? 'SPA_POS' : 'SPA_RECEPTION';
    setSpaTerminalType(defaultSpaMode);
    if (!hasCustomName) {
      setTerminalName(suggestTerminalName(outlet, defaultSpaMode));
    }
  }

  async function handleProvision(e: React.FormEvent) {
    e.preventDefault();
    if (!property || !outletId) {
      setError('Verify the enrollment key and choose an outlet before activating.');
      return;
    }
    if (!terminalName.trim()) {
      setError('Enter a terminal name to identify this workstation.');
      return;
    }
    setIsProvisioning(true);
    setError('');
    try {
      const result = await provider.system?.activateTerminal?.({
        enrollmentKey: enrollmentKey.trim(),
        outletId,
        terminalName: terminalName.trim(),
        ...(isSpaOutlet(selectedOutlet) ? { terminalType: spaTerminalType } : {}),
      });
      if (result?.success === false) {
        throw new Error(result.error || 'Activation failed.');
      }
      router.push('/desktop/setup-sync');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Activation failed. Please try again.');
    } finally {
      setIsProvisioning(false);
    }
  }

  const selectedOutlet = useMemo(
    () => outlets.find((outlet) => outlet.id === outletId) ?? null,
    [outlets, outletId]
  );

  const filteredOutlets = useMemo(() => {
    const q = outletQuery.trim().toLowerCase();
    if (!q) return outlets;
    return outlets.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        o.posType.toLowerCase().includes(q) ||
        o.type.toLowerCase().includes(q)
    );
  }, [outlets, outletQuery]);

  const currentStep = !property ? 1 : !selectedOutlet || !terminalName.trim() ? 2 : 3;

  const quickNameSuggestions = useMemo(() => {
    if (!selectedOutlet) return ['FRONT-DESK-01', 'MAIN-POS-01', 'SPA-DESK-01'];
    const base = suggestTerminalName(selectedOutlet, spaTerminalType);
    if (selectedOutlet.posType === 'FRONT_DESK') {
      return [base, 'RECEPTION-01', 'CONCIERGE-01'];
    }
    if (isSpaOutlet(selectedOutlet)) {
      return [base, 'SPA-DESK-01', 'SPA-POS-01'].filter((v, i, arr) => arr.indexOf(v) === i);
    }
    return [base, `${base.replace(/-01$/, '')}-02`, 'BAR-TILL-01'].filter(
      (v, i, arr) => arr.indexOf(v) === i
    );
  }, [selectedOutlet, spaTerminalType]);

  const formattedExpiry = useMemo(() => {
    if (!subscriptionExpiresAt) return null;
    const d = new Date(subscriptionExpiresAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }, [subscriptionExpiresAt]);

  return (
    <main className="relative h-full w-full overflow-y-auto bg-[#070d18] text-slate-100">
      {/* Ambient Background Mesh */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute -right-32 -top-32 h-[540px] w-[540px] rounded-full opacity-20 blur-3xl"
          style={{ background: 'radial-gradient(circle, #00d4e8 0%, transparent 65%)' }}
        />
        <div
          className="absolute -bottom-32 -left-24 h-[460px] w-[460px] rounded-full opacity-15 blur-3xl"
          style={{ background: 'radial-gradient(circle, #2563eb 0%, transparent 65%)' }}
        />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
      </div>

      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-5xl flex-col justify-center px-4 py-8 sm:px-6 lg:px-8">
        {/* Top Navigation Pill */}
        <div className="mb-5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => router.push('/desktop')}
            disabled={isProvisioning}
            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to terminal status
          </button>

          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-cyan-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            LodgeCore Desktop · Setup
          </div>
        </div>

        {/* Main Split Container */}
        <section className="grid overflow-hidden rounded-3xl border border-white/10 bg-[#0b1424]/90 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl lg:grid-cols-[0.88fr_1.12fr]">
          {/* ── LEFT RAIL: STEPPER & LIVE TERMINAL PREVIEW ───────────────────── */}
          <aside className="flex flex-col justify-between border-b border-white/10 bg-gradient-to-b from-[#0e1a2e] to-[#08101d] p-7 lg:border-b-0 lg:border-r lg:p-8">
            <div>
              {/* Brand Mark */}
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-cyan-400/30 bg-cyan-400/10 text-cyan-300 shadow-[0_0_24px_rgba(0,212,232,0.18)]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold tracking-tight text-white">
                    Lodge<span className="text-cyan-400">Core</span> Terminal
                  </div>
                  <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-slate-400">
                    Hardware provisioning
                  </div>
                </div>
              </div>

              <h1 className="mt-7 text-2xl font-bold tracking-tight text-white sm:text-[1.75rem]">
                Activate workstation
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
                Pair this Windows terminal with a subscribed property. The enrollment key verifies your license and issues a hardware-bound credential.
              </p>

              {/* 3-Step Interactive Progress */}
              <ol className="mt-7 space-y-4">
                {[
                  {
                    step: 1,
                    title: 'Verify enrollment key',
                    desc: property ? `Verified · ${property.name}` : 'Paste LC-PROP key from portal',
                  },
                  {
                    step: 2,
                    title: 'Assign outlet & terminal ID',
                    desc: selectedOutlet
                      ? `${selectedOutlet.name} · ${formatTerminalMode(selectedOutlet.posType)}`
                      : 'Select Front Desk or POS outlet',
                  },
                  {
                    step: 3,
                    title: 'Issue credential & sync',
                    desc: isProvisioning
                      ? 'Issuing device credential…'
                      : 'Hydrate offline SQLite database',
                  },
                ].map((item) => {
                  const done =
                    (item.step === 1 && Boolean(property)) ||
                    (item.step === 2 && Boolean(property && selectedOutlet && terminalName.trim())) ||
                    (item.step === 3 && isProvisioning);
                  const active = currentStep === item.step && !done;
                  return (
                    <li key={item.step} className="flex items-start gap-3.5">
                      <div
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-mono font-bold transition ${
                          done
                            ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-300'
                            : active
                            ? 'border-cyan-400/50 bg-cyan-400/15 text-cyan-300 shadow-[0_0_16px_rgba(0,212,232,0.2)]'
                            : 'border-white/10 bg-white/[0.03] text-slate-500'
                        }`}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : `0${item.step}`}
                      </div>
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-semibold ${
                            done || active ? 'text-white' : 'text-slate-400'
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="truncate text-xs text-slate-400">{item.desc}</div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Live Workstation Identity Preview */}
            <div className="mt-8 rounded-2xl border border-white/10 bg-[#060c16]/80 p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-slate-400">
                  Device identity preview
                </span>
                {selectedOutlet ? (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider ${
                      selectedOutlet.posType === 'FRONT_DESK'
                        ? 'border border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                        : 'border border-cyan-400/30 bg-cyan-400/10 text-cyan-300'
                    }`}
                  >
                    {formatTerminalMode(isSpaOutlet(selectedOutlet) ? spaTerminalType : selectedOutlet.posType)}
                  </span>
                ) : (
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    Unbound
                  </span>
                )}
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Property</span>
                  <span className="truncate font-semibold text-slate-200">
                    {property ? property.name : 'Awaiting key verification'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Outlet</span>
                  <span className="truncate font-semibold text-slate-200">
                    {selectedOutlet ? selectedOutlet.name : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Terminal name</span>
                  <span className="truncate font-mono text-cyan-300">
                    {terminalName.trim() || '—'}
                  </span>
                </div>
                {formattedExpiry && (
                  <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2">
                    <span className="text-slate-500">License valid until</span>
                    <span className="font-mono text-emerald-300">{formattedExpiry}</span>
                  </div>
                )}
              </div>
            </div>
          </aside>

          {/* ── RIGHT PANEL: INTERACTIVE PROVISIONING FORM ───────────────────── */}
          <form onSubmit={handleProvision} className="flex flex-col justify-between p-7 lg:p-8">
            <div className="space-y-6">
              {/* Step 1: Enrollment Key */}
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="enrollment-key"
                    className="text-xs font-mono font-bold uppercase tracking-[0.14em] text-slate-300"
                  >
                    1. Property enrollment key
                  </label>
                  <button
                    type="button"
                    onClick={pasteEnrollmentKey}
                    disabled={isChecking || isProvisioning}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-cyan-300 transition hover:border-cyan-400/40 hover:bg-cyan-400/10 disabled:opacity-40"
                  >
                    <ClipboardPaste className="h-3 w-3" />
                    Paste key
                  </button>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="enrollment-key"
                      type={showKey ? 'text' : 'password'}
                      value={enrollmentKey}
                      onChange={(e) => resetKeyState(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !property) {
                          e.preventDefault();
                          void checkKey();
                        }
                      }}
                      placeholder="LC-PROP-..."
                      autoComplete="off"
                      spellCheck={false}
                      disabled={isProvisioning}
                      className="h-11 w-full rounded-xl border border-white/15 bg-[#060c16] pl-10 pr-10 font-mono text-sm text-white placeholder:text-slate-500 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-400/15 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? 'Hide enrollment key' : 'Reveal enrollment key'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-200"
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={checkKey}
                    disabled={isChecking || isProvisioning || !enrollmentKey.trim()}
                    className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/15 px-5 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-400/25 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isChecking ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Verifying…
                      </>
                    ) : property ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                        Re-verify
                      </>
                    ) : (
                      'Verify key'
                    )}
                  </button>
                </div>

                <p className="mt-2 text-xs text-slate-400">
                  Issue keys in the customer portal under <span className="text-slate-300">Desktop enrollment</span>. The key is never stored on disk.
                </p>

                {property && (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-300" />
                      <div className="min-w-0">
                        <div className="text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-emerald-300">
                          Property verified
                        </div>
                        <div className="truncate text-sm font-semibold text-white">
                          {property.name}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-emerald-400/30 bg-emerald-400/15 px-2.5 py-0.5 text-[11px] font-mono text-emerald-200">
                      {outlets.length} {outlets.length === 1 ? 'outlet' : 'outlets'}
                    </span>
                  </div>
                )}
              </div>

              {/* Step 2: Outlet Selection */}
              <div className={!property ? 'opacity-50 pointer-events-none select-none' : ''}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="text-xs font-mono font-bold uppercase tracking-[0.14em] text-slate-300">
                    2. Assign workstation outlet
                  </label>
                  {outlets.length > 4 && (
                    <input
                      type="search"
                      value={outletQuery}
                      onChange={(e) => setOutletQuery(e.target.value)}
                      placeholder="Filter outlets…"
                      className="h-7 w-40 rounded-lg border border-white/10 bg-[#060c16] px-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                    />
                  )}
                </div>

                {!property ? (
                  <div className="flex items-center gap-3 rounded-xl border border-dashed border-white/15 bg-[#060c16]/60 px-4 py-4 text-xs text-slate-400">
                    <MapPin className="h-4 w-4 shrink-0 text-slate-500" />
                    Verify your enrollment key above to load eligible Front Desk and POS outlets.
                  </div>
                ) : (
                  <div className="grid max-h-48 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {filteredOutlets.map((outlet) => {
                      const active = outlet.id === outletId;
                      const isFrontDesk = outlet.posType === 'FRONT_DESK';
                      return (
                        <button
                          key={outlet.id}
                          type="button"
                          onClick={() => handleSelectOutlet(outlet)}
                          disabled={isProvisioning}
                          className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition ${
                            active
                              ? 'border-cyan-400/60 bg-cyan-400/10 shadow-[0_0_20px_rgba(0,212,232,0.1)]'
                              : 'border-white/10 bg-[#060c16]/70 hover:border-white/25 hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                isFrontDesk
                                  ? 'bg-emerald-400/15 text-emerald-300'
                                  : 'bg-cyan-400/15 text-cyan-300'
                              }`}
                            >
                              {isFrontDesk ? (
                                <Building2 className="h-4 w-4" />
                              ) : (
                                <Store className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-white">
                                {outlet.name}
                              </div>
                              <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                                {formatTerminalMode(outlet.posType)}
                              </div>
                            </div>
                          </div>
                          <div
                            className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              active
                                ? 'border-cyan-400 bg-cyan-400 text-slate-950'
                                : 'border-white/20'
                            }`}
                          >
                            {active && <Check className="h-3 w-3 stroke-[3]" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Spa Terminal Mode Picker (only for SPA outlets) */}
              {isSpaOutlet(selectedOutlet) && (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label className="text-xs font-mono font-bold uppercase tracking-[0.14em] text-slate-300">
                      Spa workstation mode
                    </label>
                    <span className="text-[11px] text-slate-400">Shares the same Spa outlet &amp; stock</span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSpaTerminalType('SPA_RECEPTION');
                        if (!hasCustomName && selectedOutlet) {
                          setTerminalName(suggestTerminalName(selectedOutlet, 'SPA_RECEPTION'));
                        }
                      }}
                      className={`rounded-xl border p-3 text-left transition ${
                        spaTerminalType === 'SPA_RECEPTION'
                          ? 'border-cyan-400/60 bg-cyan-400/10'
                          : 'border-white/10 bg-[#060c16]/70 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">Spa Reception &amp; Desk</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Calendar, walk-ins, room/therapist assignment &amp; combined checkout
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSpaTerminalType('SPA_POS');
                        if (!hasCustomName && selectedOutlet) {
                          setTerminalName(suggestTerminalName(selectedOutlet, 'SPA_POS'));
                        }
                      }}
                      className={`rounded-xl border p-3 text-left transition ${
                        spaTerminalType === 'SPA_POS'
                          ? 'border-cyan-400/60 bg-cyan-400/10'
                          : 'border-white/10 bg-[#060c16]/70 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">Dedicated Spa POS</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Fast cashier checkout, retail barcodes, shifts &amp; receipts
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* Step 3: Terminal Name */}
              <div className={!property ? 'opacity-50 pointer-events-none select-none' : ''}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="terminal-name"
                    className="text-xs font-mono font-bold uppercase tracking-[0.14em] text-slate-300"
                  >
                    3. Terminal identifier
                  </label>
                  <span className="text-[11px] text-slate-400">Unique per outlet</span>
                </div>

                <div className="relative">
                  <Monitor className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="terminal-name"
                    type="text"
                    value={terminalName}
                    onChange={(e) => {
                      setHasCustomName(true);
                      setTerminalName(e.target.value);
                    }}
                    placeholder="FRONT-DESK-01"
                    required
                    disabled={!property || isProvisioning}
                    className="h-11 w-full rounded-xl border border-white/15 bg-[#060c16] pl-10 pr-4 font-mono text-sm text-white placeholder:text-slate-500 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-400/15 disabled:opacity-50"
                  />
                </div>

                {property && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 mr-1">
                      <Sparkles className="h-3 w-3 text-cyan-400" />
                      Suggestions:
                    </span>
                    {quickNameSuggestions.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setHasCustomName(true);
                          setTerminalName(preset);
                        }}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-mono transition ${
                          terminalName === preset
                            ? 'border-cyan-400/50 bg-cyan-400/15 text-cyan-200'
                            : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Error Alert */}
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
                >
                  {error}
                </div>
              )}
            </div>

            {/* Footer Action */}
            <div className="mt-7 border-t border-white/10 pt-5">
              <button
                type="submit"
                disabled={isProvisioning || isChecking || !property || !outletId || !terminalName.trim()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-teal-300 px-6 text-sm font-bold text-slate-950 shadow-[0_10px_30px_rgba(0,212,232,0.24)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isProvisioning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Activating &amp; storing device credential…
                  </>
                ) : (
                  <>
                    Activate terminal &amp; begin sync
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
