'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, CheckCircle2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';

const NIGERIAN_BANKS = [
  { code: '044', name: 'Access Bank' },
  { code: '063', name: 'Access Bank (Diamond)' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank (FCMB)' },
  { code: '058', name: 'Guaranty Trust Bank (GTBank)' },
  { code: '030', name: 'Heritage Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '50211', name: 'Kuda Bank' },
  { code: '999992', name: 'OPay' },
  { code: '999991', name: 'PalmPay' },
  { code: '50515', name: 'Moniepoint MFB' },
  { code: '076', name: 'Polaris Bank' },
  { code: '101', name: 'Providus Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa (UBA)' },
  { code: '035', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];

type SavedBank = {
  bankCode?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  verified?: boolean;
};

export function TherapistBankAccountCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flwConfigured, setFlwConfigured] = useState(false);
  const [savedBank, setSavedBank] = useState<SavedBank | null>(null);
  const [bankCode, setBankCode] = useState('058');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/bank-account', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      setFlwConfigured(Boolean(json.flutterwaveConfigured));
      if (json.bank) {
        setSavedBank(json.bank);
        if (json.bank.bankCode) setBankCode(json.bank.bankCode);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{10,16}$/.test(accountNumber.trim())) {
      toast.error('Enter a valid 10-digit bank account number.');
      return;
    }
    setSaving(true);
    try {
      const bank = NIGERIAN_BANKS.find((b) => b.code === bankCode);
      const res = await fetch('/api/v1/spa/therapist/bank-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankCode,
          bankName: bank?.name || 'Bank',
          accountNumber: accountNumber.trim(),
          accountName: accountName.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || 'Could not save bank account');
        return;
      }
      setSavedBank(json.bank);
      setAccountNumber('');
      setAccountName('');
      toast.success(
        json.bank?.verified
          ? `Verified & saved: ${json.bank.bankAccountName}`
          : 'Bank account saved for payroll payouts',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Building2 className="h-4 w-4 text-[#d4a853]" />
            Payout Bank Account
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Add your bank account so salaries and commissions can be paid directly to you.
          </p>
        </div>
        {savedBank?.verified ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-200">
            <CheckCircle2 className="h-3 w-3" /> Verified
          </span>
        ) : savedBank?.bankAccountNumber ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-200">
            Saved (Manual Payout)
          </span>
        ) : null}
      </div>

      {!loading && savedBank?.bankAccountNumber && (
        <div className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 text-xs">
          <p className="font-semibold text-white">{savedBank.bankAccountName || 'Account Holder'}</p>
          <p className="mt-0.5 text-slate-400">
            {savedBank.bankName || 'Bank'} &middot; {savedBank.bankAccountNumber}
          </p>
        </div>
      )}

      <form onSubmit={handleSave} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">Bank</label>
          <SpaSelect
            value={bankCode}
            onValueChange={setBankCode}
            placeholder="Select bank…"
            searchPlaceholder="Search Nigerian bank…"
            options={NIGERIAN_BANKS.map((b) => ({
              value: b.code,
              label: b.name,
              icon: Building2,
            }))}
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">Account Number</label>
          <input
            type="text"
            inputMode="numeric"
            maxLength={16}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
            placeholder="0123456789"
            required
            className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs text-white placeholder:text-slate-500"
          />
        </div>
        {!flwConfigured && (
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-300">Account Holder Name</label>
            <input
              type="text"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Enter full name on bank account"
              required
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs text-white placeholder:text-slate-500"
            />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
          <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            {flwConfigured
              ? 'Account name is verified automatically via Flutterwave.'
              : 'Your Spa Manager can review and process payouts to this account.'}
          </span>
          <button
            type="submit"
            disabled={saving}
            className="h-9 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
          >
            {saving
              ? flwConfigured
                ? 'Verifying…'
                : 'Saving…'
              : flwConfigured
                ? 'Verify & Save Bank'
                : 'Save Bank Account'}
          </button>
        </div>
      </form>
    </section>
  );
}
