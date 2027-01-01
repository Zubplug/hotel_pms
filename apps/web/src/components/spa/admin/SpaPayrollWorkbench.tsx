'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatNaira } from '@/lib/spa/phase2-types';
import type { SpaPayrollAdjustment, SpaPayrollConfig, SpaPayrollPayoutMode } from '@hotel-pms/types';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import {
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaSelectClass,
  spaTableHeadClass,
} from '@/components/spa/admin/SpaAdminPrimitives';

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

const BONUS_CATEGORIES = ['Performance Bonus', 'Target Hit', 'Overtime', 'Transport Allowance', 'Tips / Gratuity', 'Other Bonus'];
const PENALTY_CATEGORIES = ['Lateness', 'Absence', 'Damaged Equipment', 'Cash Shortage', 'Salary Advance', 'Other Penalty'];

const PAYOUT_MODE_LABELS: Record<SpaPayrollPayoutMode, string> = {
  MANUAL_RECORD: 'Manual Record',
  CLICK_FLUTTERWAVE: 'Pay with Flutterwave',
  AUTO_FLUTTERWAVE: 'Auto (Flutterwave)',
};

type PayrollMember = {
  staffId: string | null;
  therapistId: string | null;
  displayName: string;
  roleLabel: string;
  isTherapist: boolean;
  isFormerStaff: boolean;
  baseSalary: number;
  approvedCommissions: number;
  accruedCommissions: number;
  bonusesTotal: number;
  penaltiesTotal: number;
  netPay: number;
  currency: string;
  bank: {
    bankCode: string | null;
    bankName: string | null;
    accountNumber: string | null;
    accountLast4: string | null;
    accountName: string | null;
    verified: boolean;
    verifiedAt: string | null;
  };
  payoutStatus: string;
  payoutProvider: string | null;
  payoutReference: string | null;
  failureReason: string | null;
  paidAt: string | null;
  payslipId: string | null;
};

function currentPeriodKey() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function SpaPayrollWorkbench({
  canManage,
  onDataChanged,
}: {
  canManage: boolean;
  onDataChanged?: () => void;
}) {
  const [periodKey, setPeriodKey] = useState(currentPeriodKey);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [config, setConfig] = useState<SpaPayrollConfig>({
    payoutMode: 'MANUAL_RECORD',
    paydayDayOfMonth: 28,
    maxTransferAmount: 500000,
    dailyPayoutCap: 2000000,
    bankChangeCooldownHours: 24,
    commissionApprovalMode: 'AUTO_AFTER_HOLD',
    approvalHoldHours: 48,
    holdFormerStaffForReview: true,
  });
  const [flwConfigured, setFlwConfigured] = useState(false);
  const [periodLabel, setPeriodLabel] = useState('');
  const [members, setMembers] = useState<PayrollMember[]>([]);
  const [adjustments, setAdjustments] = useState<SpaPayrollAdjustment[]>([]);
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<SpaPayrollConfig>(config);

  const [bankMember, setBankMember] = useState<PayrollMember | null>(null);
  const [bankCode, setBankCode] = useState('058');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [verifyingBank, setVerifyingBank] = useState(false);

  const [adjOpen, setAdjOpen] = useState(false);
  const [adjTargetKey, setAdjTargetKey] = useState('');
  const [adjType, setAdjType] = useState<'BONUS' | 'PENALTY'>('BONUS');
  const [adjCategory, setAdjCategory] = useState(BONUS_CATEGORIES[0]);
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const [manualPayOpen, setManualPayOpen] = useState(false);
  const [manualMethod, setManualMethod] = useState<'BANK_TRANSFER' | 'CASH' | 'MOBILE_MONEY' | 'CHEQUE' | 'OTHER'>('BANK_TRANSFER');
  const [manualRef, setManualRef] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  const loadPayroll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/spa/payroll?periodKey=${encodeURIComponent(periodKey)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Failed to load payroll');
        setLoading(false);
        return;
      }
      setConfig(data.config);
      setSettingsDraft(data.config);
      setFlwConfigured(Boolean(data.flutterwaveConfigured));
      setPeriodLabel(data.periodLabel || periodKey);
      setMembers(data.members ?? []);
      setAdjustments(data.adjustments ?? []);
      setSelectedStaffIds([]);
    } catch {
      setError('Unable to reach payroll API');
    } finally {
      setLoading(false);
    }
  }, [periodKey]);

  useEffect(() => {
    void loadPayroll();
  }, [loadPayroll]);

  const totals = useMemo(() => {
    const netDue = members
      .filter((m) => m.payoutStatus !== 'PAID')
      .reduce((s, m) => s + Number(m.netPay || 0), 0);
    const totalBonuses = members.reduce((s, m) => s + Number(m.bonusesTotal || 0), 0);
    const totalPenalties = members.reduce((s, m) => s + Number(m.penaltiesTotal || 0), 0);
    const verifiedBanks = members.filter((m) => m.bank.verified).length;
    return { netDue, totalBonuses, totalPenalties, verifiedBanks };
  }, [members]);

  const eligibleStaffIds = useMemo(
    () =>
      members
        .filter((m) => m.staffId && m.netPay > 0 && m.payoutStatus !== 'PAID')
        .map((m) => m.staffId as string),
    [members],
  );

  const toggleStaff = (staffId: string) => {
    setSelectedStaffIds((prev) =>
      prev.includes(staffId) ? prev.filter((id) => id !== staffId) : [...prev, staffId],
    );
  };

  const openBankModal = (m: PayrollMember) => {
    setBankMember(m);
    setBankCode(m.bank.bankCode || '058');
    setBankAccountNumber(m.bank.accountNumber || '');
    setBankAccountName(m.bank.accountName || '');
  };

  const openAdjModal = (m?: PayrollMember, defaultType: 'BONUS' | 'PENALTY' = 'BONUS') => {
    setAdjType(defaultType);
    setAdjCategory(defaultType === 'BONUS' ? BONUS_CATEGORIES[0] : PENALTY_CATEGORIES[0]);
    setAdjAmount('');
    setAdjReason('');
    if (m) {
      setAdjTargetKey(m.therapistId ? `TH:${m.therapistId}` : `ST:${m.staffId}`);
    } else if (members[0]) {
      setAdjTargetKey(
        members[0].therapistId ? `TH:${members[0].therapistId}` : `ST:${members[0].staffId}`,
      );
    }
    setAdjOpen(true);
  };

  const handleVerifyBank = async () => {
    if (!bankAccountNumber.trim()) {
      toast.error('Enter the 10-digit account number first');
      return;
    }
    setVerifyingBank(true);
    try {
      const bankObj = NIGERIAN_BANKS.find((b) => b.code === bankCode);
      const res = await fetch('/api/v1/spa/payroll/bank-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankCode,
          bankName: bankObj?.name || 'Bank',
          accountNumber: bankAccountNumber.trim(),
          verifyOnly: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.accountName) {
        toast.error(data.error || 'Could not verify bank account');
        return;
      }
      setBankAccountName(data.accountName);
      toast.success(`Verified: ${data.accountName}`);
    } finally {
      setVerifyingBank(false);
    }
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankMember) return;
    setBusy(true);
    try {
      const bankObj = NIGERIAN_BANKS.find((b) => b.code === bankCode);
      const res = await fetch('/api/v1/spa/payroll/bank-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          therapistId: bankMember.therapistId,
          staffId: bankMember.staffId,
          bankCode,
          bankName: bankObj?.name || 'Bank',
          accountNumber: bankAccountNumber.trim(),
          accountName: bankAccountName.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to save bank account');
        return;
      }
      toast.success(
        data.bank?.verified
          ? `Bank verified & saved: ${data.bank.accountName}`
          : 'Bank details saved (manual payout ready)',
      );
      setBankMember(null);
      await loadPayroll();
    } finally {
      setBusy(false);
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(adjAmount);
    if (!adjTargetKey || !Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error('Select a team member and enter a valid amount');
      return;
    }
    const isTh = adjTargetKey.startsWith('TH:');
    const id = adjTargetKey.slice(3);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/spa/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_ADJUSTMENT',
          periodKey,
          therapistId: isTh ? id : null,
          staffId: isTh ? null : id,
          type: adjType,
          category: adjCategory,
          amount: amountNum,
          reason: adjReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to save adjustment');
        return;
      }
      toast.success(`${adjType === 'BONUS' ? 'Bonus' : 'Penalty'} added to ${periodLabel}`);
      setAdjOpen(false);
      await loadPayroll();
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveAdjustment = async (adjustmentId: string) => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/spa/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REMOVE_ADJUSTMENT', adjustmentId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Unable to remove adjustment');
        return;
      }
      toast.success('Adjustment removed');
      await loadPayroll();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/v1/spa/payroll', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsDraft),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to save payout settings');
        return;
      }
      setConfig(data.config);
      toast.success('Payroll payout mode updated');
      setSettingsOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleManualPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStaffIds.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/spa/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PAY_MANUAL',
          periodKey,
          staffIds: selectedStaffIds,
          paymentMethod: manualMethod,
          reference: manualRef.trim() || null,
          notes: manualNotes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to record manual payment');
        return;
      }
      const emailed = (data.results ?? []).filter((r: any) => r.emailSent).length;
      toast.success(
        `Recorded manual payment for ${data.results?.length ?? selectedStaffIds.length} staff${
          emailed > 0 ? ` · ${emailed} payslip email(s) sent` : ''
        }`,
      );
      setManualPayOpen(false);
      setManualRef('');
      setManualNotes('');
      await loadPayroll();
      onDataChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const handleFlutterwavePay = async (staffIds: string[]) => {
    if (staffIds.length === 0) return;
    const ok = window.confirm(
      `Initiate live Flutterwave bank transfer(s) for ${staffIds.length} team member(s) for ${periodLabel}?`,
    );
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/spa/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PAY_FLUTTERWAVE',
          periodKey,
          staffIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Flutterwave payout failed');
        return;
      }
      const paid = (data.results ?? []).filter((r: any) => r.status === 'PAID' || r.status === 'PROCESSING').length;
      const emailed = (data.results ?? []).filter((r: any) => r.emailSent).length;
      const failed = (data.results ?? []).filter((r: any) => r.status === 'FAILED' || r.status === 'SKIPPED');
      if (paid > 0) {
        toast.success(
          `Initiated ${paid} Flutterwave transfer(s)${emailed > 0 ? ` · ${emailed} payslip email(s) sent` : ''}`,
        );
      }
      if (failed.length > 0) {
        toast.error(`${failed.length} skipped/failed: ${failed[0].name} — ${failed[0].error}`);
      }
      await loadPayroll();
      onDataChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/spa/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RECONCILE' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Reconciliation failed');
        return;
      }
      toast.success(`Checked ${data.checked}: ${data.paidCount} paid, ${data.failedCount} failed`);
      await loadPayroll();
      onDataChanged?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 p-4 sm:p-5">
      {/* Top Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={periodKey}
            onChange={(e) => setPeriodKey(e.target.value)}
            className={`${spaInputClass} w-40`}
          />
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold ${
              config.payoutMode === 'MANUAL_RECORD'
                ? 'border-white/[0.12] bg-white/[0.04] text-slate-200'
                : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            <Banknote className="h-3.5 w-3.5" />
            {PAYOUT_MODE_LABELS[config.payoutMode]}
          </span>
          {!flwConfigured && config.payoutMode !== 'MANUAL_RECORD' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-200">
              <AlertTriangle className="h-3 w-3" />
              Flutterwave key not set
            </span>
          )}
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openAdjModal(undefined, 'BONUS')}
              className={spaSecondaryBtnClass}
            >
              <Plus className="h-3.5 w-3.5" />
              Bonus / Penalty
            </button>
            {flwConfigured && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReconcile()}
                className={spaSecondaryBtnClass}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reconcile
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSettingsDraft(config);
                setSettingsOpen(true);
              }}
              className={spaSecondaryBtnClass}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Payout Mode
            </button>
          </div>
        )}
      </div>

      {/* Mini Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Net Due ({periodLabel || periodKey})</p>
          <p className="mt-1 text-lg font-bold text-white tabular-nums">{formatNaira(totals.netDue)}</p>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Verified Banks</p>
          <p className="mt-1 text-lg font-bold text-teal-300 tabular-nums">
            {totals.verifiedBanks}/{members.length}
          </p>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Bonuses Added</p>
          <p className="mt-1 text-lg font-bold text-emerald-300 tabular-nums">+{formatNaira(totals.totalBonuses)}</p>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Penalties / Deductions</p>
          <p className="mt-1 text-lg font-bold text-rose-300 tabular-nums">-{formatNaira(totals.totalPenalties)}</p>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {canManage && selectedStaffIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/10 px-4 py-2.5">
          <span className="text-xs font-semibold text-white">
            {selectedStaffIds.length} team member(s) selected
          </span>
          <div className="flex flex-wrap gap-2">
            {flwConfigured && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleFlutterwavePay(selectedStaffIds)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-[#041410] hover:bg-emerald-400 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Pay via Flutterwave
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => setManualPayOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-[#06111c] hover:bg-sky-400 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Record Manual Payment
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Payroll Roster Table */}
      <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
        <table className="w-full min-w-[920px] text-xs">
          <thead className={spaTableHeadClass}>
            <tr>
              {canManage && (
                <th className="w-10 px-3 py-3 text-left">
                  <input
                    type="checkbox"
                    checked={eligibleStaffIds.length > 0 && selectedStaffIds.length === eligibleStaffIds.length}
                    onChange={() =>
                      setSelectedStaffIds(
                        selectedStaffIds.length === eligibleStaffIds.length ? [] : eligibleStaffIds,
                      )
                    }
                    className="rounded border-white/20 bg-[#08111e] accent-[#d894a3]"
                  />
                </th>
              )}
              <th className="px-3 py-3 text-left">Team Member</th>
              <th className="px-3 py-3 text-right">Base Salary</th>
              <th className="px-3 py-3 text-right">Approved Comm.</th>
              <th className="px-3 py-3 text-right">Bonuses</th>
              <th className="px-3 py-3 text-right">Penalties</th>
              <th className="px-3 py-3 text-right">Net Pay</th>
              <th className="px-3 py-3 text-left">Bank Account</th>
              <th className="px-3 py-3 text-left">Status</th>
              {canManage && <th className="px-3 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05] bg-[#0c1624]">
            {loading ? (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                  Loading payroll roster…
                </td>
              </tr>
            ) : members.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                  No staff or therapists found for this location.
                </td>
              </tr>
            ) : (
              members.map((m) => {
                const key = m.therapistId || m.staffId || m.displayName;
                const canSelect = Boolean(m.staffId && m.netPay > 0 && m.payoutStatus !== 'PAID');
                return (
                  <tr key={key} className="transition hover:bg-white/[0.025]">
                    {canManage && (
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          disabled={!canSelect}
                          checked={Boolean(m.staffId && selectedStaffIds.includes(m.staffId))}
                          onChange={() => m.staffId && toggleStaff(m.staffId)}
                          className="rounded border-white/20 bg-[#08111e] accent-[#d894a3] disabled:opacity-30"
                        />
                      </td>
                    )}
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                        <span>{m.displayName}</span>
                        {m.isFormerStaff && (
                          <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
                            Former Staff
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {m.roleLabel}
                        {!m.staffId && ' · Unlinked HR Staff'}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-right text-slate-300 tabular-nums">
                      {formatNaira(m.baseSalary)}
                    </td>
                    <td className="px-3 py-3 text-right text-sky-300 tabular-nums">
                      {formatNaira(m.approvedCommissions)}
                      {m.accruedCommissions > 0 && (
                        <p className="text-[10px] text-amber-300">+{formatNaira(m.accruedCommissions)} pending</p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right text-emerald-300 tabular-nums">
                      {m.bonusesTotal > 0 ? `+${formatNaira(m.bonusesTotal)}` : '—'}
                    </td>
                    <td className="px-3 py-3 text-right text-rose-300 tabular-nums">
                      {m.penaltiesTotal > 0 ? `-${formatNaira(m.penaltiesTotal)}` : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-bold text-white tabular-nums">
                      {formatNaira(m.netPay)}
                    </td>
                    <td className="px-3 py-3">
                      {m.bank.accountLast4 ? (
                        <div>
                          <div className="flex items-center gap-1 text-slate-200">
                            <span>{m.bank.bankName || 'Bank'} ••••{m.bank.accountLast4}</span>
                            {m.bank.verified && (
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                          </div>
                          <p className="max-w-[160px] truncate text-[10px] text-slate-400">
                            {m.bank.accountName || (m.bank.verified ? 'Verified' : 'Unverified')}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[11px] text-amber-300">Not added</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          m.payoutStatus === 'PAID'
                            ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                            : m.payoutStatus === 'PROCESSING'
                              ? 'border-sky-400/30 bg-sky-500/15 text-sky-200'
                              : m.payoutStatus === 'FAILED'
                                ? 'border-rose-400/30 bg-rose-500/15 text-rose-200'
                                : 'border-white/[0.1] bg-white/[0.04] text-slate-300'
                        }`}
                      >
                        {m.payoutStatus}
                      </span>
                      {m.failureReason && (
                        <p className="mt-0.5 max-w-[160px] truncate text-[10px] text-rose-300" title={m.failureReason}>
                          {m.failureReason}
                        </p>
                      )}
                    </td>
                    {canManage && (
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openBankModal(m)}
                            title="Add / Verify Bank Account"
                            className="rounded-lg border border-white/[0.1] bg-white/[0.04] p-1.5 text-slate-200 hover:bg-white/[0.09]"
                          >
                            <Building2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openAdjModal(m, 'BONUS')}
                            title="Add Bonus or Penalty"
                            className="rounded-lg border border-white/[0.1] bg-white/[0.04] p-1.5 text-emerald-300 hover:bg-white/[0.09]"
                          >
                            <TrendingUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openAdjModal(m, 'PENALTY')}
                            title="Add Penalty / Deduction"
                            className="rounded-lg border border-white/[0.1] bg-white/[0.04] p-1.5 text-rose-300 hover:bg-white/[0.09]"
                          >
                            <TrendingDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Period Adjustments Log */}
      {adjustments.length > 0 && (
        <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Bonuses &amp; Penalties — {periodLabel || periodKey} ({adjustments.length})
          </h4>
          <div className="divide-y divide-white/[0.06]">
            {adjustments.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <div className="min-w-0">
                  <span
                    className={`mr-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      a.type === 'BONUS'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {a.type}
                  </span>
                  <span className="font-semibold text-white">{a.recipientName}</span>
                  <span className="ml-2 text-slate-400">
                    {a.category}
                    {a.reason ? ` — ${a.reason}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`font-bold tabular-nums ${a.type === 'BONUS' ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {a.type === 'BONUS' ? '+' : '-'}{formatNaira(a.amount)}
                  </span>
                  {canManage && !a.appliedPayslipId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveAdjustment(a.id)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                      title="Remove adjustment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Bank Account Setup */}
      <SpaModal
        open={Boolean(bankMember)}
        onOpenChange={(open) => !open && setBankMember(null)}
        eyebrow="Payroll Bank Details"
        title={bankMember ? bankMember.displayName : 'Bank Account'}
        subtitle="Verify account holder name automatically with Flutterwave before saving."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveBank} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Bank</label>
            <select
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              className={`${spaSelectClass} w-full`}
            >
              {NIGERIAN_BANKS.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Account Number</label>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={16}
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value.replace(/\D/g, ''))}
                placeholder="0123456789"
                className={`${spaInputClass} flex-1`}
                required
              />
              {flwConfigured && (
                <button
                  type="button"
                  disabled={verifyingBank}
                  onClick={() => void handleVerifyBank()}
                  className={spaSecondaryBtnClass}
                >
                  {verifyingBank ? 'Checking…' : 'Verify'}
                </button>
              )}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Account Holder Name</label>
            <input
              type="text"
              value={bankAccountName}
              onChange={(e) => setBankAccountName(e.target.value)}
              placeholder={flwConfigured ? 'Auto-filled on verify' : 'Enter account holder name'}
              className={`${spaInputClass} w-full`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBankMember(null)} className={spaSecondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={spaPrimaryBtnClass}>
              {busy ? 'Saving…' : 'Save Bank Account'}
            </button>
          </div>
        </form>
      </SpaModal>

      {/* Modal: Add Bonus / Penalty */}
      <SpaModal
        open={adjOpen}
        onOpenChange={setAdjOpen}
        eyebrow={`Payroll Adjustment · ${periodLabel || periodKey}`}
        title={adjType === 'BONUS' ? 'Add Bonus / Allowance' : 'Add Penalty / Deduction'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAddAdjustment} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setAdjType('BONUS');
                setAdjCategory(BONUS_CATEGORIES[0]);
              }}
              className={`rounded-xl border py-2 text-xs font-semibold transition ${
                adjType === 'BONUS'
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/[0.1] bg-white/[0.03] text-slate-400'
              }`}
            >
              + Bonus
            </button>
            <button
              type="button"
              onClick={() => {
                setAdjType('PENALTY');
                setAdjCategory(PENALTY_CATEGORIES[0]);
              }}
              className={`rounded-xl border py-2 text-xs font-semibold transition ${
                adjType === 'PENALTY'
                  ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                  : 'border-white/[0.1] bg-white/[0.03] text-slate-400'
              }`}
            >
              − Penalty
            </button>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Team Member</label>
            <select
              value={adjTargetKey}
              onChange={(e) => setAdjTargetKey(e.target.value)}
              className={`${spaSelectClass} w-full`}
              required
            >
              {members.map((m) => {
                const val = m.therapistId ? `TH:${m.therapistId}` : `ST:${m.staffId}`;
                return (
                  <option key={val} value={val}>
                    {m.displayName} ({m.roleLabel})
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Category</label>
            <select
              value={adjCategory}
              onChange={(e) => setAdjCategory(e.target.value)}
              className={`${spaSelectClass} w-full`}
            >
              {(adjType === 'BONUS' ? BONUS_CATEGORIES : PENALTY_CATEGORIES).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Amount (₦)</label>
            <input
              type="number"
              min="1"
              step="any"
              value={adjAmount}
              onChange={(e) => setAdjAmount(e.target.value)}
              placeholder="e.g. 5000"
              className={`${spaInputClass} w-full`}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Reason / Note (optional)</label>
            <input
              type="text"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Shown on payslip breakdown"
              className={`${spaInputClass} w-full`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjOpen(false)} className={spaSecondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={spaPrimaryBtnClass}>
              {busy ? 'Saving…' : adjType === 'BONUS' ? 'Add Bonus' : 'Add Penalty'}
            </button>
          </div>
        </form>
      </SpaModal>

      {/* Modal: Record Manual Payment */}
      <SpaModal
        open={manualPayOpen}
        onOpenChange={setManualPayOpen}
        eyebrow="Manual Payroll Settlement"
        title={`Record Payment (${selectedStaffIds.length})`}
        subtitle="Marks payslips and linked approved commissions as PAID."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleManualPay} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Payment Method</label>
            <select
              value={manualMethod}
              onChange={(e) => setManualMethod(e.target.value as any)}
              className={`${spaSelectClass} w-full`}
            >
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CASH">Cash</option>
              <option value="MOBILE_MONEY">Mobile Money</option>
              <option value="CHEQUE">Cheque</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Reference / Receipt # (optional)</label>
            <input
              type="text"
              value={manualRef}
              onChange={(e) => setManualRef(e.target.value)}
              placeholder="e.g. GTB-NIP-992817"
              className={`${spaInputClass} w-full`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Notes (optional)</label>
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="e.g. Paid via corporate banking app"
              className={`${spaInputClass} w-full`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setManualPayOpen(false)} className={spaSecondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={spaPrimaryBtnClass}>
              {busy ? 'Recording…' : 'Confirm Paid'}
            </button>
          </div>
        </form>
      </SpaModal>

      {/* Modal: Payout Mode Settings */}
      <SpaModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        eyebrow="Standalone Spa Payroll"
        title="Payroll Payout Mode & Safety Caps"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveSettings} className="space-y-3">
          <div className="space-y-2">
            {(
              [
                {
                  id: 'MANUAL_RECORD',
                  title: 'Manual Record',
                  desc: 'Pay staff from your bank app, then click Record Manual Payment to mark paid.',
                },
                {
                  id: 'CLICK_FLUTTERWAVE',
                  title: 'Pay with Flutterwave (Admin Click)',
                  desc: 'Review net pay, then click Pay via Flutterwave to disburse instantly using your property keys.',
                },
                {
                  id: 'AUTO_FLUTTERWAVE',
                  title: 'Auto Payout (Flutterwave)',
                  desc: 'Automatically disburse verified accounts on payday within your safety caps.',
                },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs transition ${
                  settingsDraft.payoutMode === opt.id
                    ? 'border-[#d894a3]/45 bg-[#d894a3]/10 text-white'
                    : 'border-white/[0.08] bg-[#08111e] text-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="payoutMode"
                  checked={settingsDraft.payoutMode === opt.id}
                  onChange={() => setSettingsDraft((s) => ({ ...s, payoutMode: opt.id }))}
                  className="mt-0.5 accent-[#d894a3]"
                />
                <span>
                  <span className="block font-semibold">{opt.title}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-400">{opt.desc}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Payday (Day 1–28)</label>
              <input
                type="number"
                min="1"
                max="28"
                value={settingsDraft.paydayDayOfMonth}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, paydayDayOfMonth: Number(e.target.value) || 28 }))}
                className={`${spaInputClass} w-full`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Bank Change Cooldown (hrs)</label>
              <input
                type="number"
                min="0"
                max="168"
                value={settingsDraft.bankChangeCooldownHours}
                onChange={(e) =>
                  setSettingsDraft((s) => ({ ...s, bankChangeCooldownHours: Number(e.target.value) || 0 }))
                }
                className={`${spaInputClass} w-full`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Max Per-Transfer (₦)</label>
              <input
                type="number"
                min="0"
                value={settingsDraft.maxTransferAmount}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, maxTransferAmount: Number(e.target.value) || 0 }))}
                className={`${spaInputClass} w-full`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Daily Payout Cap (₦)</label>
              <input
                type="number"
                min="0"
                value={settingsDraft.dailyPayoutCap}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, dailyPayoutCap: Number(e.target.value) || 0 }))}
                className={`${spaInputClass} w-full`}
              />
            </div>
          </div>

          <div className="space-y-2.5 border-t border-white/[0.07] pt-3">
            <p className="text-xs font-semibold text-white">Commission Auto-Approval Policy</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  { id: 'AUTO_AFTER_HOLD', label: 'Auto After Hold', hint: 'Recommended' },
                  { id: 'AUTO_IMMEDIATE', label: 'Auto Immediate', hint: 'Zero click' },
                  { id: 'MANUAL', label: 'Manual Review', hint: 'Strict control' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSettingsDraft((s) => ({ ...s, commissionApprovalMode: m.id }))}
                  className={`rounded-xl border p-2.5 text-left text-xs transition ${
                    settingsDraft.commissionApprovalMode === m.id
                      ? 'border-emerald-400/45 bg-emerald-500/10 text-white'
                      : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="block font-semibold">{m.label}</span>
                  <span className="block text-[10px] text-slate-400">{m.hint}</span>
                </button>
              ))}
            </div>
            {settingsDraft.commissionApprovalMode === 'AUTO_AFTER_HOLD' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Hold Window (hours before auto-approve)</label>
                <input
                  type="number"
                  min="1"
                  max="720"
                  value={settingsDraft.approvalHoldHours}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, approvalHoldHours: Number(e.target.value) || 48 }))
                  }
                  className={`${spaInputClass} w-full`}
                />
              </div>
            )}
            {settingsDraft.commissionApprovalMode !== 'MANUAL' && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={settingsDraft.holdFormerStaffForReview}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, holdFormerStaffForReview: e.target.checked }))
                  }
                  className="rounded border-white/20 bg-[#08111e] accent-[#d894a3]"
                />
                <span>Hold former / sacked staff commissions for manual final review</span>
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSettingsOpen(false)} className={spaSecondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={spaPrimaryBtnClass}>
              {busy ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        </form>
      </SpaModal>
    </div>
  );
}
