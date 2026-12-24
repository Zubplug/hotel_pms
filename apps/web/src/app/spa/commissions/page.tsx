'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Coins,
  Layers,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  spaCardClass,
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaSelectClass,
  spaTableHeadClass,
} from '@/components/spa/admin/SpaAdminPrimitives';

type CommissionRow = {
  id: string;
  therapistId: string;
  sessionId: string;
  eligibleRevenue: string | number;
  commissionAmount: string | number;
  status: 'ACCRUED' | 'APPROVED' | 'PAID' | 'VOIDED' | string;
  earnedAt: string;
  approvedAt?: string | null;
  paidAt?: string | null;
  notes?: string | null;
  therapist?: { id: string; displayName: string; staffId?: string | null } | null;
  service?: { id: string; name: string } | null;
  rule?: { id: string; name: string; ruleType: string; rate: string | number } | null;
  serviceNameSnapshot?: string | null;
  departmentSnapshot?: string | null;
  variantNameSnapshot?: string | null;
  ruleNameSnapshot?: string | null;
  ruleRateSnapshot?: string | number | null;
  ruleTypeSnapshot?: string | null;
};

type CommissionRuleRow = {
  id: string;
  name: string;
  therapistId?: string | null;
  spaServiceId?: string | null;
  ruleType: 'PERCENTAGE' | 'FIXED_AMOUNT' | string;
  rate: string | number;
  eligibleBasis: 'NET_SERVICE_ONLY' | 'GROSS_SERVICE' | string;
  isActive: boolean;
  therapist?: { id: string; displayName: string } | null;
  service?: { id: string; name: string } | null;
  variant?: { id: string; name: string } | null;
  variantId?: string | null;
  department?: string | null;
  serviceType?: string | null;
};

type SimpleOption = { id: string; name?: string; displayName?: string; price?: string | number; staffId?: string | null };

type PayrollSummaryRow = {
  therapistId: string;
  displayName: string;
  compensationType: string;
  monthlySalary: number;
  defaultCommissionPercent: number | null;
  accruedCommission: number;
  approvedCommission: number;
  totalEstimatedPayout: number;
};

const STATUS_BADGE: Record<string, string> = {
  ACCRUED: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
  APPROVED: 'border-sky-400/30 bg-sky-500/15 text-sky-200',
  PAID: 'border-teal-400/30 bg-teal-500/15 text-teal-200',
  VOIDED: 'border-[#d894a3]/30 bg-[#d894a3]/15 text-[#f0c0ca]',
};

export default function SpaCommissionsPage() {
  const { provider } = useLodgeCoreProvider();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [locationName, setLocationName] = useState('Main Spa');

  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [rules, setRules] = useState<CommissionRuleRow[]>([]);
  const [therapists, setTherapists] = useState<SimpleOption[]>([]);
  const [services, setServices] = useState<SimpleOption[]>([]);
  const [payrollSummary, setPayrollSummary] = useState<PayrollSummaryRow[]>([]);

  const [tab, setTab] = useState<'LEDGER' | 'RULES' | 'PAYROLL'>('LEDGER');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACCRUED' | 'APPROVED' | 'PAID'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [ruleModalOpen, setRuleModalOpen] = useState(false);

  const [ruleForm, setRuleForm] = useState({
    name: '',
    therapistId: '',
    spaServiceId: '',
    variantId: '',
    department: '',
    serviceType: '',
    ruleType: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED_AMOUNT',
    rate: '20',
    eligibleBasis: 'NET_SERVICE_ONLY' as 'NET_SERVICE_ONLY' | 'GROSS_SERVICE',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setOfflineError(null);
    const res = await provider.spa.getCommissions();
    if (res.error) {
      setOfflineError(res.error);
      setLoading(false);
      return;
    }
    const payload = res.data || {};
    setLocationName(payload.location?.name || 'Main Spa');
    setCanManage(Boolean(payload.canManage));
    setCommissions(payload.commissions ?? []);
    setRules(payload.rules ?? []);
    setTherapists(payload.therapists ?? []);
    setServices(payload.services ?? []);
    setPayrollSummary(payload.payrollSummary ?? []);
    setSelectedIds([]);
    setLoading(false);
  }, [provider]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    let accrued = 0;
    let approved = 0;
    let paid = 0;
    for (const c of commissions) {
      const amt = Number(c.commissionAmount ?? 0);
      if (c.status === 'ACCRUED') accrued += amt;
      else if (c.status === 'APPROVED') approved += amt;
      else if (c.status === 'PAID') paid += amt;
    }
    return {
      accrued,
      approved,
      paid,
      total: accrued + approved + paid,
      accruedCount: commissions.filter((c) => c.status === 'ACCRUED').length,
    };
  }, [commissions]);

  const filteredCommissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return commissions.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (c.therapist?.displayName || '').toLowerCase().includes(q) ||
        (c.service?.name || '').toLowerCase().includes(q) ||
        (c.rule?.name || '').toLowerCase().includes(q)
      );
    });
  }, [commissions, statusFilter, search]);

  const selectableAccruedIds = useMemo(
    () => filteredCommissions.filter((c) => c.status === 'ACCRUED').map((c) => c.id),
    [filteredCommissions],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllAccrued = () => {
    if (selectedIds.length === selectableAccruedIds.length && selectableAccruedIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableAccruedIds);
    }
  };

  const handleApproveSelected = async () => {
    if (selectedIds.length === 0) return;
    setSaving(true);
    const res = await provider.spa.approveCommissions({ ids: selectedIds });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Approved ${res.data?.approvedCount ?? selectedIds.length} commission(s) for HR Payroll`);
    await loadData();
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const rateNum = Number(ruleForm.rate);
    if (!ruleForm.name.trim() || !Number.isFinite(rateNum) || rateNum <= 0) {
      toast.error('Provide a valid rule name and positive rate');
      return;
    }
    setSaving(true);
    const res = await provider.spa.createCommissionRule({
      name: ruleForm.name.trim(),
      therapistId: ruleForm.therapistId || null,
      spaServiceId: ruleForm.spaServiceId || null,
      variantId: ruleForm.variantId || null,
      department: ruleForm.department || null,
      serviceType: ruleForm.serviceType || null,
      ruleType: ruleForm.ruleType,
      rate: rateNum,
      eligibleBasis: ruleForm.eligibleBasis,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Commission rule saved');
    setRuleModalOpen(false);
    setRuleForm({
      name: '',
      therapistId: '',
      spaServiceId: '',
      variantId: '',
      department: '',
      serviceType: '',
      ruleType: 'PERCENTAGE',
      rate: '20',
      eligibleBasis: 'NET_SERVICE_ONLY',
    });
    await loadData();
  };

  const getRuleScopeLabel = (r: CommissionRuleRow) => {
    const parts: string[] = [];
    if (r.therapist) parts.push(`Therapist: ${r.therapist.displayName}`);
    if (r.service) parts.push(`Service: ${r.service.name}`);
    if (r.variant) parts.push(`Variant: ${r.variant.name}`);
    if (r.department) parts.push(`Dept: ${r.department}`);
    if (r.serviceType) parts.push(`Type: ${r.serviceType}`);
    return parts.length ? parts.join(' • ') : 'All Therapists & Services (Default)';
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow={`${locationName} • GL 6150 / 2155 → HR Payroll`}
        title={canManage ? 'Therapist Commissions & Payout Rules' : 'My Therapist Commissions'}
        description="Automatically accrued from eligible service revenue upon session completion and bridged into Nigerian Payroll."
        actions={
          <>
            <button onClick={loadData} disabled={loading} className={spaSecondaryBtnClass}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {canManage && (
              <button onClick={() => setRuleModalOpen(true)} className={spaPrimaryBtnClass}>
                <Plus className="h-3.5 w-3.5" />
                New Commission Rule
              </button>
            )}
          </>
        }
      />

      {offlineError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 sm:text-sm">
          <span>{offlineError}</span>
          <button onClick={loadData} className="font-semibold underline hover:text-amber-100">
            Retry
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Accrued (Pending Approval)"
          value={formatNaira(metrics.accrued)}
          sublabel={`${metrics.accruedCount} session(s) awaiting approval`}
          icon={Coins}
          tone="amber"
        />
        <SpaKpiCard
          label="Approved for Next Payroll"
          value={formatNaira(metrics.approved)}
          sublabel="Claimed on next HR payroll run"
          icon={BadgeCheck}
          tone="sky"
        />
        <SpaKpiCard
          label="Paid via Payslips"
          value={formatNaira(metrics.paid)}
          sublabel="Settled on generated payslips"
          icon={CheckCircle2}
          tone="teal"
        />
        <SpaKpiCard
          label="Total Recent Commissions"
          value={formatNaira(metrics.total)}
          sublabel={`${rules.filter((r) => r.isActive).length} active rule(s)`}
          icon={Sparkles}
          tone="rose"
        />
      </div>

      {/* Tabs + Controls */}
      <div className={`${spaCardClass} overflow-hidden`}>
        <div className="flex flex-col gap-3 border-b border-white/[0.07] px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.06] bg-[#08111e] p-1">
            <button
              onClick={() => setTab('LEDGER')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'LEDGER'
                  ? 'bg-[#d894a3]/15 text-[#f0c0ca] ring-1 ring-[#d894a3]/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Ledger ({commissions.length})
            </button>
            {canManage && (
              <button
                onClick={() => setTab('RULES')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === 'RULES'
                    ? 'bg-[#d894a3]/15 text-[#f0c0ca] ring-1 ring-[#d894a3]/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Rules ({rules.length})
              </button>
            )}
            <button
              onClick={() => setTab('PAYROLL')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'PAYROLL'
                  ? 'bg-[#d894a3]/15 text-[#f0c0ca] ring-1 ring-[#d894a3]/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Salary &amp; Payroll ({payrollSummary.length})
            </button>
          </div>

          {tab === 'LEDGER' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Therapist, service, rule..."
                  className={`${spaInputClass} pl-8 sm:w-56`}
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className={spaSelectClass}
              >
                <option value="ALL">All Statuses</option>
                <option value="ACCRUED">Accrued</option>
                <option value="APPROVED">Approved</option>
                <option value="PAID">Paid</option>
              </select>
              {canManage && selectedIds.length > 0 && (
                <button
                  onClick={handleApproveSelected}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-[#06111c] transition hover:bg-sky-400 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Approve {selectedIds.length} for Payroll
                </button>
              )}
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400 sm:text-sm">Loading commission records...</div>
        ) : tab === 'PAYROLL' ? (
          payrollSummary.length === 0 ? (
            <div className="p-6">
              <SpaEmptyState
                icon={UserCheck}
                title="No active practitioners"
                description="No active practitioners found for this Spa location."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-xs sm:text-sm">
                <thead className={spaTableHeadClass}>
                  <tr>
                    <th className="px-4 py-3 text-left">Practitioner</th>
                    <th className="px-4 py-3 text-left">Compensation Model</th>
                    <th className="px-4 py-3 text-right">Monthly Salary</th>
                    <th className="px-4 py-3 text-right">Accrued Comm.</th>
                    <th className="px-4 py-3 text-right">Approved / Paid</th>
                    <th className="px-4 py-3 text-right">Est. Payout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {payrollSummary.map((row) => (
                    <tr key={row.therapistId} className="transition hover:bg-white/[0.025]">
                      <td className="px-4 py-3 font-semibold text-white">{row.displayName}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                          {row.compensationType === 'SALARY_ONLY'
                            ? 'Salary Only'
                            : row.compensationType === 'SALARY_PLUS_COMMISSION'
                              ? `Salary + Commission${row.defaultCommissionPercent != null ? ` (${row.defaultCommissionPercent}%)` : ''}`
                              : `Commission Only${row.defaultCommissionPercent != null ? ` (${row.defaultCommissionPercent}%)` : ''}`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-300 tabular-nums">
                        {formatNaira(row.monthlySalary)}
                      </td>
                      <td className="px-4 py-3 text-right text-amber-300 tabular-nums">
                        {formatNaira(row.accruedCommission)}
                      </td>
                      <td className="px-4 py-3 text-right text-teal-300 tabular-nums">
                        {formatNaira(row.approvedCommission)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-white tabular-nums">
                        {formatNaira(row.totalEstimatedPayout)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'LEDGER' ? (
          filteredCommissions.length === 0 ? (
            <div className="p-6">
              <SpaEmptyState
                icon={Coins}
                title="No therapist commissions found"
                description="Complete treatment sessions with an active commission rule to accrue payouts."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-xs sm:text-sm">
                <thead className={spaTableHeadClass}>
                  <tr>
                    {canManage && (
                      <th className="w-10 px-4 py-3 text-left">
                        <input
                          type="checkbox"
                          checked={selectableAccruedIds.length > 0 && selectedIds.length === selectableAccruedIds.length}
                          onChange={toggleSelectAllAccrued}
                          aria-label="Select all accrued commissions"
                          className="rounded border-white/20 bg-[#08111e] accent-[#d894a3]"
                        />
                      </th>
                    )}
                    <th className="px-4 py-3 text-left">Earned</th>
                    <th className="px-4 py-3 text-left">Therapist</th>
                    <th className="px-4 py-3 text-left">Treatment</th>
                    <th className="px-4 py-3 text-left">Rule Applied</th>
                    <th className="px-4 py-3 text-right">Eligible Rev</th>
                    <th className="px-4 py-3 text-right">Commission</th>
                    <th className="px-4 py-3 text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filteredCommissions.map((c) => (
                    <tr key={c.id} className="transition hover:bg-white/[0.025]">
                      {canManage && (
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            disabled={c.status !== 'ACCRUED'}
                            checked={selectedIds.includes(c.id)}
                            onChange={() => toggleSelect(c.id)}
                            className="rounded border-white/20 bg-[#08111e] accent-[#d894a3] disabled:opacity-30"
                          />
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-3 text-slate-400">
                        {new Date(c.earnedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 font-medium text-white">
                        <div className="flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-teal-400" />
                          <span>{c.therapist?.displayName || 'Therapist'}</span>
                        </div>
                        {!c.therapist?.staffId && (
                          <span className="text-[11px] text-amber-300">Unlinked from HR Staff</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{c.service?.name || 'Spa Service'}</td>
                      <td className="px-4 py-3 text-slate-400">
                        {c.rule
                          ? `${c.rule.name} (${c.rule.ruleType === 'PERCENTAGE' ? `${Number(c.rule.rate)}%` : formatNaira(c.rule.rate)})`
                          : 'Custom'}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-300 tabular-nums">
                        {formatNaira(c.eligibleRevenue)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-white tabular-nums">
                        {formatNaira(c.commissionAmount)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            STATUS_BADGE[c.status] || 'border-white/[0.1] bg-white/[0.04] text-slate-300'
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : rules.length === 0 ? (
          <div className="p-6">
            <SpaEmptyState
              icon={Layers}
              title="No commission rules configured"
              description="Create a default or therapist/service rule to begin accruing commissions."
              action={
                canManage ? (
                  <button onClick={() => setRuleModalOpen(true)} className={spaPrimaryBtnClass}>
                    <Plus className="h-3.5 w-3.5" />
                    New Commission Rule
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {rules.map((r) => (
              <div
                key={r.id}
                className="flex flex-col justify-between gap-3 p-4 transition hover:bg-white/[0.02] sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Layers className="h-4 w-4 text-[#d894a3]" />
                    <span className="font-semibold text-white">{r.name}</span>
                    <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-slate-300">
                      {r.eligibleBasis === 'NET_SERVICE_ONLY' ? 'Net of VAT' : 'Gross Service'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{getRuleScopeLabel(r)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-base font-semibold text-[#e5c177] tabular-nums">
                    {r.ruleType === 'PERCENTAGE' ? `${Number(r.rate)}%` : formatNaira(r.rate)}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      r.isActive
                        ? 'border-teal-400/30 bg-teal-500/15 text-teal-200'
                        : 'border-white/[0.08] bg-white/[0.04] text-slate-400'
                    }`}
                  >
                    {r.isActive ? 'Active' : 'Inactive'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Rule Modal */}
      {ruleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#0c1624] p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white sm:text-lg">New Spa Commission Rule</h2>
              <button
                onClick={() => setRuleModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Specificity order: Therapist + Treatment &gt; Therapist Override &gt; Treatment Override &gt; Location Default.
            </p>
            <form onSubmit={handleCreateRule} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Rule Name</label>
                <input
                  required
                  value={ruleForm.name}
                  onChange={(e) => setRuleForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Standard Therapist 20% or Hot Stone Bonus"
                  className={spaInputClass}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Therapist (Optional)</label>
                  <select
                    value={ruleForm.therapistId}
                    onChange={(e) => setRuleForm((f) => ({ ...f, therapistId: e.target.value }))}
                    className={`${spaSelectClass} w-full`}
                  >
                    <option value="">All Therapists</option>
                    {therapists.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.displayName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Treatment (Optional)</label>
                  <select
                    value={ruleForm.spaServiceId}
                    onChange={(e) => setRuleForm((f) => ({ ...f, spaServiceId: e.target.value }))}
                    className={`${spaSelectClass} w-full`}
                  >
                    <option value="">All Treatments</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Variant (Optional)</label>
                  <select
                    value={ruleForm.variantId}
                    onChange={(e) => setRuleForm((f) => ({ ...f, variantId: e.target.value }))}
                    className={`${spaSelectClass} w-full`}
                  >
                    <option value="">All Variants</option>
                    {services.flatMap((s: any) =>
                      (s.variants ?? []).map((v: any) => (
                        <option key={v.id} value={v.id}>
                          {s.name} • {v.name}
                        </option>
                      )),
                    )}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Department (Optional)</label>
                  <input
                    value={ruleForm.department}
                    onChange={(e) => setRuleForm((f) => ({ ...f, department: e.target.value }))}
                    placeholder="e.g. HAIR, NAILS"
                    className={spaInputClass}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Service Type (Optional)</label>
                  <input
                    value={ruleForm.serviceType}
                    onChange={(e) => setRuleForm((f) => ({ ...f, serviceType: e.target.value }))}
                    placeholder="e.g. HAIR_COLOR, MANICURE"
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Rule Type</label>
                  <select
                    value={ruleForm.ruleType}
                    onChange={(e) => setRuleForm((f) => ({ ...f, ruleType: e.target.value as any }))}
                    className={`${spaSelectClass} w-full`}
                  >
                    <option value="PERCENTAGE">Percentage (%)</option>
                    <option value="FIXED_AMOUNT">Fixed Amount (₦)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    {ruleForm.ruleType === 'PERCENTAGE' ? 'Rate (%)' : 'Flat Payout (₦)'}
                  </label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={ruleForm.rate}
                    onChange={(e) => setRuleForm((f) => ({ ...f, rate: e.target.value }))}
                    className={spaInputClass}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Eligible Revenue Basis</label>
                <select
                  value={ruleForm.eligibleBasis}
                  onChange={(e) => setRuleForm((f) => ({ ...f, eligibleBasis: e.target.value as any }))}
                  className={`${spaSelectClass} w-full`}
                >
                  <option value="NET_SERVICE_ONLY">Net Service Revenue Only (Strips Embedded VAT)</option>
                  <option value="GROSS_SERVICE">Gross Service Charge (Excludes Retail &amp; Packages)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setRuleModalOpen(false)} className={spaSecondaryBtnClass}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={spaPrimaryBtnClass}>
                  {saving ? 'Saving...' : 'Save Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
