'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';

type BankOption = { code: string; name: string };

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
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [bankSource, setBankSource] = useState<'flutterwave' | 'fallback'>('fallback');
  const [loadingBanks, setLoadingBanks] = useState(true);
  const [savedBank, setSavedBank] = useState<SavedBank | null>(null);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [verifiedName, setVerifiedName] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const lastVerifiedKeyRef = useRef<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadingBanks(true);
    try {
      const [bankRes, listRes] = await Promise.all([
        fetch('/api/v1/spa/therapist/bank-account', { cache: 'no-store' }),
        fetch('/api/v1/spa/payroll/banks', { cache: 'no-store' }),
      ]);
      if (bankRes.ok) {
        const json = await bankRes.json();
        setFlwConfigured(Boolean(json.flutterwaveConfigured));
        if (json.bank) {
          setSavedBank(json.bank);
          if (json.bank.bankCode) setBankCode(json.bank.bankCode);
        }
      }
      if (listRes.ok) {
        const listJson = await listRes.json();
        if (Array.isArray(listJson.banks)) {
          setBanks(listJson.banks);
          setBankSource(listJson.source === 'flutterwave' ? 'flutterwave' : 'fallback');
          if (typeof listJson.flutterwaveConfigured === 'boolean') {
            setFlwConfigured(listJson.flutterwaveConfigured);
          }
        }
      }
    } finally {
      setLoading(false);
      setLoadingBanks(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const verifyAccount = useCallback(async () => {
    const cleanAcc = accountNumber.trim();
    if (!bankCode || !/^\d{10}$/.test(cleanAcc)) return;
    const key = `${bankCode}:${cleanAcc}`;
    lastVerifiedKeyRef.current = key;
    setVerifying(true);
    setVerifyError(null);
    try {
      const bank = banks.find((b) => b.code === bankCode);
      const res = await fetch('/api/v1/spa/therapist/bank-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankCode,
          bankName: bank?.name || 'Bank',
          accountNumber: cleanAcc,
          verifyOnly: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.accountName) {
        setVerifiedName(null);
        setVerifyError(json.error || 'Could not verify bank account with Flutterwave.');
        return;
      }
      setVerifiedName(json.accountName);
      setAccountName(json.accountName);
      setVerifyError(null);
    } finally {
      setVerifying(false);
    }
  }, [accountNumber, bankCode, banks]);

  useEffect(() => {
    if (!flwConfigured) return;
    const cleanAcc = accountNumber.trim();
    if (!bankCode || cleanAcc.length !== 10 || !/^\d{10}$/.test(cleanAcc)) return;
    if (lastVerifiedKeyRef.current === `${bankCode}:${cleanAcc}`) return;
    const timer = window.setTimeout(() => {
      void verifyAccount();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [flwConfigured, bankCode, accountNumber, verifyAccount]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!bankCode) {
      toast.error('Please select a bank.');
      return;
    }
    if (!/^\d{10,16}$/.test(accountNumber.trim())) {
      toast.error('Enter a valid 10-digit bank account number.');
      return;
    }
    setSaving(true);
    try {
      const bank = banks.find((b) => b.code === bankCode);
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
      setVerifiedName(null);
      setVerifyError(null);
      lastVerifiedKeyRef.current = '';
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
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="text-[11px] font-medium text-slate-300">Bank</label>
            <span className="text-[10px] text-slate-500">
              {loadingBanks
                ? 'Loading…'
                : bankSource === 'flutterwave'
                  ? `${banks.length} live banks`
                  : 'Default list'}
            </span>
          </div>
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
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">Account Number</label>
          <input
            type="text"
            inputMode="numeric"
            maxLength={16}
            value={accountNumber}
            onChange={(e) => {
              setAccountNumber(e.target.value.replace(/\D/g, ''));
              setVerifiedName(null);
              setVerifyError(null);
              lastVerifiedKeyRef.current = '';
            }}
            placeholder="0123456789"
            required
            className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs font-mono tracking-wider text-white placeholder:text-slate-500"
          />
        </div>

        {flwConfigured && verifying && (
          <div className="text-[11px] text-sky-300 sm:col-span-2">
            Verifying account holder name via Flutterwave…
          </div>
        )}
        {verifiedName && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 sm:col-span-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Verified Account Name: <strong className="text-white">{verifiedName}</strong>
            </span>
          </div>
        )}
        {verifyError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 sm:col-span-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{verifyError}</span>
          </div>
        )}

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
              ? 'Verifies automatically via Flutterwave when you type 10 digits.'
              : 'Your Spa Manager can review and process payouts to this account.'}
          </span>
          <button
            type="submit"
            disabled={saving || verifying}
            className="h-9 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Bank Account'}
          </button>
        </div>
      </form>
    </section>
  );
}
