'use client';

import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { SpaPayrollConfig } from '@hotel-pms/types';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import {
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
} from '@/components/spa/admin/SpaAdminPrimitives';

export const DEFAULT_SPA_PAYROLL_CONFIG: SpaPayrollConfig = {
  payoutMode: 'MANUAL_RECORD',
  paydayDayOfMonth: 28,
  maxTransferAmount: 500000,
  dailyPayoutCap: 2000000,
  bankChangeCooldownHours: 24,
  commissionApprovalMode: 'AUTO_AFTER_HOLD',
  approvalHoldHours: 48,
  holdFormerStaffForReview: true,
  statutoryEnabled: false,
  taxRegime: 'NTA_2026',
  payeEnabled: true,
  pensionEnabled: true,
  nhfEnabled: false,
  nsitfEnabled: true,
  itfEnabled: false,
  minimumWageFloor: 70000,
};

export const PAYOUT_MODE_LABELS: Record<SpaPayrollConfig['payoutMode'], string> = {
  MANUAL_RECORD: 'Manual Record',
  CLICK_FLUTTERWAVE: 'Flutterwave (Click to Pay)',
  AUTO_FLUTTERWAVE: 'Flutterwave (Auto Payout)',
};

export const APPROVAL_MODE_LABELS: Record<SpaPayrollConfig['commissionApprovalMode'], string> = {
  AUTO_AFTER_HOLD: 'Auto After Hold',
  AUTO_IMMEDIATE: 'Auto Immediate',
  MANUAL: 'Manual Review',
};

export function SpaPayrollPolicyModal({
  open,
  onOpenChange,
  initialConfig,
  spaLocationId,
  flwConfigured,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialConfig: SpaPayrollConfig;
  spaLocationId?: string | null;
  flwConfigured?: boolean;
  onSaved: (nextConfig: SpaPayrollConfig) => void;
}) {
  const [draft, setDraft] = useState<SpaPayrollConfig>(initialConfig);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initialConfig);
    }
  }, [open, initialConfig]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/v1/spa/payroll', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          ...(spaLocationId ? { spaLocationId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to save payroll & commission policy');
        return;
      }
      toast.success('Payroll & commission policy saved');
      onSaved(data.config);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save payroll policy');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SpaModal
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      eyebrow="Location Payroll Policy"
      title="Payout Mode & Auto-Approval"
      subtitle="Configure how salaries and commissions are approved, protected, and disbursed."
      maxWidth="max-w-lg"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenChange(false)}
            className={`${spaSecondaryBtnClass} w-full sm:w-auto`}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="spa-payroll-policy-form"
            disabled={busy}
            className={`${spaPrimaryBtnClass} w-full sm:w-auto`}
          >
            {busy ? 'Saving…' : 'Save Policy'}
          </button>
        </div>
      }
    >
      <form id="spa-payroll-policy-form" onSubmit={handleSubmit} className="space-y-4">
        {flwConfigured === false && draft.payoutMode !== 'MANUAL_RECORD' && (
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            Flutterwave keys are not configured yet. Set up your payment gateway under{' '}
            <strong>Online Payments</strong> before running live Flutterwave payouts.
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-semibold text-white">Salary &amp; Commission Payout Method</p>
          {(
            [
              {
                id: 'MANUAL_RECORD',
                title: 'Manual Record',
                desc: 'Pay staff from your bank app, then click Record Manual Payment to mark paid & email PDF receipts.',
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
                draft.payoutMode === opt.id
                  ? 'border-[#d894a3]/45 bg-[#d894a3]/10 text-white'
                  : 'border-white/[0.08] bg-[#08111e] text-slate-300 hover:border-white/[0.15]'
              }`}
            >
              <input
                type="radio"
                name="payoutMode"
                checked={draft.payoutMode === opt.id}
                onChange={() => setDraft((s) => ({ ...s, payoutMode: opt.id }))}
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
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Payday (1–28)</label>
            <input
              type="number"
              min="1"
              max="28"
              value={draft.paydayDayOfMonth}
              onChange={(e) => setDraft((s) => ({ ...s, paydayDayOfMonth: Number(e.target.value) || 28 }))}
              className={`${spaInputClass} w-full`}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Bank Cooldown (hrs)</label>
            <input
              type="number"
              min="0"
              max="168"
              value={draft.bankChangeCooldownHours}
              onChange={(e) =>
                setDraft((s) => ({ ...s, bankChangeCooldownHours: Number(e.target.value) || 0 }))
              }
              className={`${spaInputClass} w-full`}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Max Per-Transfer (₦)</label>
            <input
              type="number"
              min="0"
              value={draft.maxTransferAmount}
              onChange={(e) => setDraft((s) => ({ ...s, maxTransferAmount: Number(e.target.value) || 0 }))}
              className={`${spaInputClass} w-full`}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Daily Payout Cap (₦)</label>
            <input
              type="number"
              min="0"
              value={draft.dailyPayoutCap}
              onChange={(e) => setDraft((s) => ({ ...s, dailyPayoutCap: Number(e.target.value) || 0 }))}
              className={`${spaInputClass} w-full`}
            />
          </div>
        </div>

        <div className="space-y-2.5 border-t border-white/[0.07] pt-3.5">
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
                onClick={() => setDraft((s) => ({ ...s, commissionApprovalMode: m.id }))}
                className={`rounded-xl border p-2.5 text-left text-xs transition ${
                  draft.commissionApprovalMode === m.id
                    ? 'border-emerald-400/45 bg-emerald-500/10 text-white'
                    : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="block font-semibold">{m.label}</span>
                <span className="block text-[10px] text-slate-400">{m.hint}</span>
              </button>
            ))}
          </div>
          {draft.commissionApprovalMode === 'AUTO_AFTER_HOLD' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Hold Window (hours before auto-approve)
              </label>
              <input
                type="number"
                min="1"
                max="720"
                value={draft.approvalHoldHours}
                onChange={(e) =>
                  setDraft((s) => ({ ...s, approvalHoldHours: Number(e.target.value) || 48 }))
                }
                className={`${spaInputClass} w-full`}
              />
            </div>
          )}
          {draft.commissionApprovalMode !== 'MANUAL' && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={draft.holdFormerStaffForReview}
                onChange={(e) =>
                  setDraft((s) => ({ ...s, holdFormerStaffForReview: e.target.checked }))
                }
                className="h-4 w-4 rounded border-white/20 bg-[#08111e] accent-[#d894a3]"
              />
              <span>Hold former / sacked staff commissions for manual final review</span>
            </label>
          )}
        </div>

        {/* Nigerian Statutory Deductions (Opt-In) */}
        <div className="space-y-2.5 border-t border-white/[0.07] pt-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-white">Statutory Deductions (Nigeria)</p>
              <p className="text-[11px] text-slate-400">
                PAYE tax, Pension, NHF &amp; employer obligations. Off by default.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/[0.1] bg-[#08111e] px-3 py-1.5 text-[11px] font-semibold">
              <input
                type="checkbox"
                checked={Boolean(draft.statutoryEnabled)}
                onChange={(e) =>
                  setDraft((s) => ({ ...s, statutoryEnabled: e.target.checked }))
                }
                className="h-3.5 w-3.5 accent-[#d894a3]"
              />
              <span className={draft.statutoryEnabled ? 'text-emerald-300' : 'text-slate-400'}>
                {draft.statutoryEnabled ? 'Enabled' : 'Off'}
              </span>
            </label>
          </div>

          {draft.statutoryEnabled && (
            <div className="space-y-2.5 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.04] p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-[11px] font-medium text-slate-300">Tax Regime</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'NTA_2026', label: 'NTA 2026' },
                        { id: 'PITA_2011', label: 'PITA 2011' },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setDraft((s) => ({ ...s, taxRegime: r.id }))}
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                          draft.taxRegime === r.id
                            ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                            : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-300">
                    Min. Wage Exempt (₦/mo)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={draft.minimumWageFloor}
                    onChange={(e) =>
                      setDraft((s) => ({ ...s, minimumWageFloor: Number(e.target.value) || 0 }))
                    }
                    className={`${spaInputClass} w-full py-1.5 text-xs`}
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-1 text-[11px] text-slate-300">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.payeEnabled)}
                    onChange={(e) => setDraft((s) => ({ ...s, payeEnabled: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-[#d894a3]"
                  />
                  <span>
                    <strong className="text-white">PAYE Income Tax</strong> — Progressive bands (auto-exempt at or below minimum wage)
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.pensionEnabled)}
                    onChange={(e) => setDraft((s) => ({ ...s, pensionEnabled: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-[#d894a3]"
                  />
                  <span>
                    <strong className="text-white">Pension (8% Emp / 10% Er)</strong> — On Basic + Housing + Transport
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.nhfEnabled)}
                    onChange={(e) => setDraft((s) => ({ ...s, nhfEnabled: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-[#d894a3]"
                  />
                  <span>
                    <strong className="text-white">NHF (2.5% of Basic)</strong> — Optional employee housing contribution
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.nsitfEnabled)}
                    onChange={(e) => setDraft((s) => ({ ...s, nsitfEnabled: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-[#d894a3]"
                  />
                  <span>
                    <strong className="text-white">NSITF (1% Employer)</strong> — Company obligation only, never reduces net pay
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.itfEnabled)}
                    onChange={(e) => setDraft((s) => ({ ...s, itfEnabled: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-[#d894a3]"
                  />
                  <span>
                    <strong className="text-white">ITF (1% Employer)</strong> — Company obligation only (≥5 staff or ₦50M turnover)
                  </span>
                </label>
              </div>
              <p className="text-[10px] text-slate-400">
                Changes apply only to new/unpaid payroll runs. Historical paid payslips remain immutable.
              </p>
            </div>
          )}
        </div>
      </form>
    </SpaModal>
  );
}
