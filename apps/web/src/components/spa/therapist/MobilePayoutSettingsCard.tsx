'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TherapistBankAccountCard } from './TherapistBankAccountCard';
import { AlertTriangle, Building2, MapPin, Wallet, ShieldCheck, CheckCircle2, Info } from 'lucide-react';
import { toast } from 'sonner';
import { detectCurrencyFromCountry } from '@hotel-pms/types';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';

type BankOption = { code: string; name: string };
type ZoneOption = { id: string; name: string };
type PayoutMethod = 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'CRYPTO' | 'CASH' | 'OTHER';
type BankInfo = {
  bankCode: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
  verified: boolean;
};

const PAYOUT_METHOD_OPTIONS: { value: PayoutMethod; label: string; badge: string }[] = [
  { value: 'BANK_TRANSFER', label: 'Bank Transfer', badge: 'Auto-Eligible' },
  { value: 'MOBILE_MONEY', label: 'Mobile Money', badge: 'Manual' },
  { value: 'CRYPTO', label: 'Crypto Wallet', badge: 'Manual' },
  { value: 'CASH', label: 'Cash', badge: 'Manual' },
  { value: 'OTHER', label: 'Other', badge: 'Manual' },
];

export function MobilePayoutSettingsCard() {
  const [loading, setLoading] = useState(true);
  const [isMobileOnly, setIsMobileOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [savingManualMethod, setSavingManualMethod] = useState(false);
  const [availableZones, setAvailableZones] = useState<ZoneOption[]>([]);
  const [assignedZoneIds, setAssignedZoneIds] = useState<string[]>([]);
  const [serviceCountry, setServiceCountry] = useState('Nigeria');
  const [serviceState, setServiceState] = useState('');
  const [payoutSchedule, setPayoutSchedule] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('WEEKLY');
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('BANK_TRANSFER');
  const [autoPayoutEligible, setAutoPayoutEligible] = useState(false);
  const [bank, setBank] = useState<BankInfo | null>(null);
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [verifiedName, setVerifiedName] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [autoVerifying, setAutoVerifying] = useState(false);
  const lastVerifiedKeyRef = useRef<string>('');
  const [providerOrNetwork, setProviderOrNetwork] = useState('');
  const [destination, setDestination] = useState('');
  const [accountLabel, setAccountLabel] = useState('');

  async function load() {
    setLoading(true);
    setLoadingBanks(true);
    try {
      const [res, listRes] = await Promise.all([
        fetch('/api/v1/spa/therapist/mobile-settings', { cache: 'no-store' }),
        fetch('/api/v1/spa/payroll/banks', { cache: 'no-store' }),
      ]);
      if (listRes.ok) {
        const listJson = await listRes.json();
        if (Array.isArray(listJson.banks)) setBanks(listJson.banks);
      }
      if (!res.ok) return;
      const json = await res.json();
      if (!json.isMobileOnly) {
        setIsMobileOnly(false);
        return;
      }
      setIsMobileOnly(true);
      setAvailableZones(json.availableZones ?? []);
      setAssignedZoneIds(json.assignedZoneIds ?? []);
      setServiceCountry(json.serviceCountry || 'Nigeria');
      setServiceState(json.serviceState || '');
      setPayoutSchedule(json.payoutSchedule || 'WEEKLY');
      setPayoutMethod((json.payoutMethod || 'BANK_TRANSFER') as PayoutMethod);
      setAutoPayoutEligible(Boolean(json.autoPayoutEligible));
      setBank(json.bank ?? null);
      if (json.bank?.bankCode) setBankCode(json.bank.bankCode);
      if (json.payoutMethod && json.payoutMethod !== 'BANK_TRANSFER') {
        setProviderOrNetwork(json.bank?.bankName || '');
        setDestination(json.bank?.bankAccountNumber === 'CASH' ? '' : json.bank?.bankAccountNumber || '');
        setAccountLabel(json.bank?.bankAccountName || '');
      }
    } finally {
      setLoading(false);
      setLoadingBanks(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const previewVerifyBank = useCallback(async () => {
    const cleanAcc = accountNumber.trim();
    if (!bankCode || !/^\d{10}$/.test(cleanAcc)) return;
    lastVerifiedKeyRef.current = `${bankCode}:${cleanAcc}`;
    setAutoVerifying(true);
    setVerifyError(null);
    try {
      const selected = banks.find((b) => b.code === bankCode);
      const res = await fetch('/api/v1/spa/therapist/bank-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankCode,
          bankName: selected?.name,
          accountNumber: cleanAcc,
          verifyOnly: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.accountName) {
        setVerifiedName(null);
        setVerifyError(json.error || 'Could not verify bank account with Flutterwave.');
        return;
      }
      setVerifiedName(json.accountName);
      setVerifyError(null);
    } finally {
      setAutoVerifying(false);
    }
  }, [accountNumber, bankCode, banks]);

  useEffect(() => {
    if (!isMobileOnly || payoutMethod !== 'BANK_TRANSFER') return;
    const cleanAcc = accountNumber.trim();
    if (!bankCode || cleanAcc.length !== 10 || !/^\d{10}$/.test(cleanAcc)) return;
    if (lastVerifiedKeyRef.current === `${bankCode}:${cleanAcc}`) return;
    const timer = window.setTimeout(() => {
      void previewVerifyBank();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [isMobileOnly, payoutMethod, bankCode, accountNumber, previewVerifyBank]);

  function toggleZone(id: string) {
    setAssignedZoneIds((prev) =>
      prev.includes(id) ? prev.filter((z) => z !== id) : [...prev, id],
    );
  }

  async function savePreferences() {
    setSaving(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/mobile-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignedZoneIds,
          serviceCountry: serviceCountry.trim() || null,
          serviceState: serviceState.trim() || null,
          payoutSchedule,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not save mobile settings');
        return;
      }
      toast.success('Zones & payout schedule saved');
    } finally {
      setSaving(false);
    }
  }

  async function verifyBank(e: React.FormEvent) {
    e.preventDefault();
    if (!bankCode) {
      toast.error('Please select a bank.');
      return;
    }
    setVerifying(true);
    try {
      const selected = banks.find((b) => b.code === bankCode);
      const res = await fetch('/api/v1/spa/therapist/bank-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankCode,
          bankName: selected?.name,
          accountNumber: accountNumber.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Bank account verification failed');
        return;
      }
      setBank(json.bank);
      setPayoutMethod('BANK_TRANSFER');
      setAutoPayoutEligible(true);
      setAccountNumber('');
      setVerifiedName(null);
      setVerifyError(null);
      lastVerifiedKeyRef.current = '';
      toast.success(`Verified: ${json.bank.bankAccountName}`);
    } finally {
      setVerifying(false);
    }
  }

  async function saveManualPayoutMethod(e: React.FormEvent) {
    e.preventDefault();
    if (payoutMethod === 'BANK_TRANSFER') return;
    if (payoutMethod !== 'CASH' && !destination.trim()) {
      toast.error('Enter your payout destination details.');
      return;
    }
    setSavingManualMethod(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/mobile-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manualPayoutMethod: {
            method: payoutMethod,
            providerOrNetwork: providerOrNetwork.trim() || null,
            destination: payoutMethod === 'CASH' ? 'CASH' : destination.trim(),
            accountLabel: accountLabel.trim() || null,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not save payout method');
        return;
      }
      setBank(json.bank);
      setAutoPayoutEligible(false);
      toast.success('Payout method saved (admin will pay manually)');
    } finally {
      setSavingManualMethod(false);
    }
  }

  if (loading) return null;
  if (!isMobileOnly) return <TherapistBankAccountCard />;

  return (
    <section className="space-y-5 rounded-2xl border border-cyan-500/20 bg-[#0b1727] p-5 text-slate-100">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <MapPin className="h-4 w-4 text-cyan-400" />
          Mobile Zones &amp; Commission Payouts
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Choose the service zone(s) you cover, how often you get paid, and your preferred payout method.
        </p>
      </div>

      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="text-slate-300">Country</span>
            <input
              value={serviceCountry}
              onChange={(e) => setServiceCountry(e.target.value)}
              placeholder="e.g. Nigeria, Ghana, United Kingdom"
              className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400"
            />
            <span className="mt-1 block text-[10px] text-cyan-300/90">
              Payout currency detected from country:{' '}
              <strong>{detectCurrencyFromCountry(serviceCountry, 'NGN')}</strong>
            </span>
          </label>
          <label className="block text-xs">
            <span className="text-slate-300">State / Region</span>
            <input
              value={serviceState}
              onChange={(e) => setServiceState(e.target.value)}
              placeholder="e.g. Lagos, FCT Abuja"
              className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400"
            />
          </label>
        </div>

        {availableZones.length > 0 && (
          <div>
            <span className="mb-1.5 block text-xs text-slate-300">Service zones I cover</span>
            <div className="flex flex-wrap gap-2">
              {availableZones.map((zone) => {
                const active = assignedZoneIds.includes(zone.id);
                return (
                  <button
                    key={zone.id}
                    type="button"
                    onClick={() => toggleZone(zone.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                        : 'border-white/10 bg-[#07101c] text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {zone.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <span className="mb-1.5 block text-xs text-slate-300">Commission payout schedule</span>
          <div className="grid grid-cols-3 gap-2">
            {(['DAILY', 'WEEKLY', 'MONTHLY'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setPayoutSchedule(opt)}
                className={`rounded-xl border py-2 text-xs font-semibold transition ${
                  payoutSchedule === opt
                    ? 'border-teal-400 bg-teal-500/20 text-teal-200'
                    : 'border-white/10 bg-[#07101c] text-slate-300'
                }`}
              >
                {opt[0] + opt.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={savePreferences}
          className="h-9 rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save zones & payout schedule'}
        </button>
      </div>

      {/* Payout Method Selector */}
      <div className="space-y-3 border-t border-white/10 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
            Payout Method
          </span>
          {autoPayoutEligible ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> Verified · Auto Payout Eligible
            </span>
          ) : (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
              Manual Admin Payout
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {PAYOUT_METHOD_OPTIONS.map((opt) => {
            const active = payoutMethod === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPayoutMethod(opt.value)}
                className={`rounded-xl border p-2 text-left transition ${
                  active
                    ? 'border-cyan-400 bg-cyan-500/15 text-white'
                    : 'border-white/10 bg-[#07101c] text-slate-300 hover:border-white/25'
                }`}
              >
                <div className="text-[11px] font-semibold">{opt.label}</div>
                <div className="text-[9px] text-slate-400">{opt.badge}</div>
              </button>
            );
          })}
        </div>

        {payoutMethod === 'BANK_TRANSFER' ? (
          <form onSubmit={verifyBank} className="space-y-3">
            {bank?.verified && (
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-100">
                <strong>{bank.bankAccountName}</strong> · {bank.bankName || bank.bankCode} ({bank.bankAccountNumber})
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <SpaSelect
                value={bankCode}
                disabled={loadingBanks}
                onValueChange={(v) => {
                  setBankCode(v);
                  setVerifiedName(null);
                  setVerifyError(null);
                  lastVerifiedKeyRef.current = '';
                }}
                placeholder={loadingBanks ? 'Loading Flutterwave banks…' : 'Select bank…'}
                searchPlaceholder="Search bank…"
                options={banks.map((b) => ({
                  value: b.code,
                  label: b.name,
                  icon: Building2,
                }))}
              />
              <input
                type="text"
                inputMode="numeric"
                placeholder="10-digit account number"
                value={accountNumber}
                onChange={(e) => {
                  setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 16));
                  setVerifiedName(null);
                  setVerifyError(null);
                  lastVerifiedKeyRef.current = '';
                }}
                className="h-10 rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs font-mono tracking-wider text-white outline-none focus:border-cyan-400"
              />
            </div>
            {autoVerifying && (
              <p className="text-[11px] text-sky-300">Verifying account holder name via Flutterwave…</p>
            )}
            {verifiedName && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Verified Account Name: <strong className="text-white">{verifiedName}</strong>
                </span>
              </div>
            )}
            {verifyError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{verifyError}</span>
              </div>
            )}
            <button
              type="submit"
              disabled={verifying || autoVerifying || accountNumber.length < 10 || !bankCode}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {verifying ? 'Saving…' : bank?.verified ? 'Update & link bank' : 'Verify & link bank account'}
            </button>
            <p className="flex items-start gap-1.5 text-[11px] text-slate-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
              Only Flutterwave-verified bank transfers are eligible for automated payouts. Changing your bank account triggers a short security cooldown before auto transfers resume.
            </p>
          </form>
        ) : (
          <form onSubmit={saveManualPayoutMethod} className="space-y-3">
            <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
              {payoutMethod === 'CRYPTO'
                ? 'Crypto wallets are paid manually by admin (not eligible for Flutterwave auto transfers).'
                : payoutMethod === 'MOBILE_MONEY'
                  ? 'Mobile Money payouts are processed manually by admin unless enabled for your region.'
                  : 'This payout method is processed manually by admin.'}
            </div>
            {payoutMethod !== 'CASH' && (
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  value={providerOrNetwork}
                  onChange={(e) => setProviderOrNetwork(e.target.value)}
                  placeholder={
                    payoutMethod === 'CRYPTO'
                      ? 'Network (e.g. USDT TRC20 / BEP20)'
                      : payoutMethod === 'MOBILE_MONEY'
                        ? 'Provider (e.g. MTN MoMo, M-Pesa)'
                        : 'Provider / Method name'
                  }
                  className="h-9 rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400"
                />
                <input
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder={
                    payoutMethod === 'CRYPTO'
                      ? 'Wallet address'
                      : payoutMethod === 'MOBILE_MONEY'
                        ? 'Mobile money phone number'
                        : 'Account / handle'
                  }
                  className="h-9 rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400"
                />
              </div>
            )}
            <input
              value={accountLabel}
              onChange={(e) => setAccountLabel(e.target.value)}
              placeholder="Account holder name / label (optional)"
              className="h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={savingManualMethod}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {savingManualMethod ? 'Saving…' : 'Save manual payout method'}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
