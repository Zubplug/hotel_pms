'use client';

import React, { useEffect, useState } from 'react';
import { MapPin, Wallet, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

type ZoneOption = { id: string; name: string };
type BankInfo = {
  bankCode: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
  verified: boolean;
};

const NIGERIAN_BANKS = [
  { code: '044', name: 'Access Bank' },
  { code: '063', name: 'Access Bank (Diamond)' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank (FCMB)' },
  { code: '058', name: 'Guaranty Trust Bank (GTBank)' },
  { code: '030', name: 'Heritage Bank' },
  { code: '301', name: 'Jaiz Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '50211', name: 'Kuda Bank' },
  { code: '999992', name: 'OPay' },
  { code: '999991', name: 'PalmPay' },
  { code: '076', name: 'Polaris Bank' },
  { code: '101', name: 'Providus Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa (UBA)' },
  { code: '215', name: 'Unity Bank' },
  { code: '035', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];

export function MobilePayoutSettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [availableZones, setAvailableZones] = useState<ZoneOption[]>([]);
  const [assignedZoneIds, setAssignedZoneIds] = useState<string[]>([]);
  const [serviceCountry, setServiceCountry] = useState('Nigeria');
  const [serviceState, setServiceState] = useState('');
  const [payoutSchedule, setPayoutSchedule] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('WEEKLY');
  const [bank, setBank] = useState<BankInfo | null>(null);
  const [bankCode, setBankCode] = useState('058');
  const [accountNumber, setAccountNumber] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/mobile-settings', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      setAvailableZones(json.availableZones ?? []);
      setAssignedZoneIds(json.assignedZoneIds ?? []);
      setServiceCountry(json.serviceCountry || 'Nigeria');
      setServiceState(json.serviceState || '');
      setPayoutSchedule(json.payoutSchedule || 'WEEKLY');
      setBank(json.bank ?? null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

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
    setVerifying(true);
    try {
      const selected = NIGERIAN_BANKS.find((b) => b.code === bankCode);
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
      setAccountNumber('');
      toast.success(`Verified: ${json.bank.bankAccountName}`);
    } finally {
      setVerifying(false);
    }
  }

  if (loading) return null;

  return (
    <section className="space-y-5 rounded-2xl border border-cyan-500/20 bg-[#0b1727] p-5 text-slate-100">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <MapPin className="h-4 w-4 text-cyan-400" />
          Mobile Zones &amp; Commission Payouts
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Choose the service zone(s) you cover, how often you get paid, and your verified bank account.
        </p>
      </div>

      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="text-slate-300">Country</span>
            <input
              value={serviceCountry}
              onChange={(e) => setServiceCountry(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400"
            />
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

      <form onSubmit={verifyBank} className="space-y-3 border-t border-white/10 pt-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
            Linked Payout Bank Account
          </span>
          {bank?.verified && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> Verified
            </span>
          )}
        </div>

        {bank?.verified && (
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-100">
            <strong>{bank.bankAccountName}</strong> · {bank.bankName || bank.bankCode} ({bank.bankAccountNumber})
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <select
            value={bankCode}
            onChange={(e) => setBankCode(e.target.value)}
            className="h-9 rounded-xl border border-white/10 bg-[#07101c] px-2.5 text-xs text-white outline-none focus:border-cyan-400"
          >
            {NIGERIAN_BANKS.map((b) => (
              <option key={b.code} value={b.code}>{b.name}</option>
            ))}
          </select>
          <input
            type="text"
            inputMode="numeric"
            placeholder="10-digit account number"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 16))}
            className="h-9 rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400"
          />
        </div>
        <button
          type="submit"
          disabled={verifying || accountNumber.length < 10}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {verifying ? 'Verifying with Flutterwave…' : bank?.verified ? 'Update & re-verify bank' : 'Verify & link bank account'}
        </button>
      </form>
    </section>
  );
}
