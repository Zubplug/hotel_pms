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
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';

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
  ACCRUED: 'bg-amber-100 text-amber-800 border-amber-200',
  APPROVED: 'bg-blue-100 text-blue-800 border-blue-200',
  PAID: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  VOIDED: 'bg-rose-100 text-rose-700 border-rose-200',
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
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
            <Wallet className="w-3.5 h-3.5" />
            <span>{locationName} • GL 6150 / 2155 → HR Payroll</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            {canManage ? 'Therapist Commissions & Payout Rules' : 'My Therapist Commissions'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Automatically accrued from eligible service revenue upon session completion and bridged into Nigerian Payroll.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canManage && (
            <button
              onClick={() => setRuleModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              New Commission Rule
            </button>
          )}
        </div>
      </div>

      {offlineError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex items-center justify-between">
          <span>{offlineError}</span>
          <button onClick={loadData} className="underline font-medium">
            Retry
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Accrued (Pending Approval)</span>
            <Coins className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{formatNaira(metrics.accrued)}</p>
          <p className="text-xs text-slate-500 mt-1">{metrics.accruedCount} session(s) awaiting manager approval</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Approved for Next Payroll</span>
            <BadgeCheck className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{formatNaira(metrics.approved)}</p>
          <p className="text-xs text-slate-500 mt-1">Claimed automatically on next HR payroll run</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Paid via Payslips</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{formatNaira(metrics.paid)}</p>
          <p className="text-xs text-slate-500 mt-1">Settled on generated payslips</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Recent Commissions</span>
            <Sparkles className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{formatNaira(metrics.total)}</p>
          <p className="text-xs text-slate-500 mt-1">{rules.filter((r) => r.isActive).length} active rule(s)</p>
        </div>
      </div>

      {/* Tabs + Controls */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab('LEDGER')}
              className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
                tab === 'LEDGER' ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Commission Ledger ({commissions.length})
            </button>
            {canManage && (
              <button
                onClick={() => setTab('RULES')}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
                  tab === 'RULES' ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Commission Rules ({rules.length})
              </button>
            )}
            <button
              onClick={() => setTab('PAYROLL')}
              className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
                tab === 'PAYROLL' ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Salary &amp; Commission Summary ({payrollSummary.length})
            </button>
          </div>

          {tab === 'LEDGER' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Therapist, service, rule..."
                  className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Approve {selectedIds.length} for Payroll
                </button>
              )}
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading commission records...</div>
        ) : tab === 'PAYROLL' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left">Practitioner</th>
                  <th className="px-4 py-3 text-left">Compensation Model</th>
                  <th className="px-4 py-3 text-right">Monthly Salary</th>
                  <th className="px-4 py-3 text-right">Accrued Comm.</th>
                  <th className="px-4 py-3 text-right">Approved / Paid Comm.</th>
                  <th className="px-4 py-3 text-right">Total Estimated Payout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payrollSummary.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No active practitioners found for this Spa location.
                    </td>
                  </tr>
                ) : (
                  payrollSummary.map((row) => (
                    <tr key={row.therapistId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-slate-900">{row.displayName}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {row.compensationType === 'SALARY_ONLY'
                            ? 'Salary Only'
                            : row.compensationType === 'SALARY_PLUS_COMMISSION'
                              ? `Salary + Commission${row.defaultCommissionPercent != null ? ` (${row.defaultCommissionPercent}%)` : ''}`
                              : `Commission Only${row.defaultCommissionPercent != null ? ` (${row.defaultCommissionPercent}%)` : ''}`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700 tabular-nums">{formatNaira(row.monthlySalary)}</td>
                      <td className="px-4 py-3 text-right text-amber-700 tabular-nums">{formatNaira(row.accruedCommission)}</td>
                      <td className="px-4 py-3 text-right text-emerald-700 tabular-nums">{formatNaira(row.approvedCommission)}</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                        {formatNaira(row.totalEstimatedPayout)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'LEDGER' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  {canManage && (
                    <th className="px-4 py-3 text-left w-10">
                      <input
                        type="checkbox"
                        checked={selectableAccruedIds.length > 0 && selectedIds.length === selectableAccruedIds.length}
                        onChange={toggleSelectAllAccrued}
                        aria-label="Select all accrued commissions"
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
              <tbody className="divide-y divide-slate-100">
                {filteredCommissions.length === 0 ? (
                  <tr>
                    <td colSpan={canManage ? 8 : 7} className="px-4 py-10 text-center text-slate-500">
                      No therapist commissions found for this filter. Complete treatment sessions with an active rule to accrue commissions.
                    </td>
                  </tr>
                ) : (
                  filteredCommissions.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      {canManage && (
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            disabled={c.status !== 'ACCRUED'}
                            checked={selectedIds.includes(c.id)}
                            onChange={() => toggleSelect(c.id)}
                          />
                        </td>
                      )}
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {new Date(c.earnedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                          <span>{c.therapist?.displayName || 'Therapist'}</span>
                        </div>
                        {!c.therapist?.staffId && (
                          <span className="text-[11px] text-amber-700">Unlinked from HR Staff</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{c.service?.name || 'Spa Service'}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {c.rule
                          ? `${c.rule.name} (${c.rule.ruleType === 'PERCENTAGE' ? `${Number(c.rule.rate)}%` : formatNaira(c.rule.rate)})`
                          : 'Custom'}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700">{formatNaira(c.eligibleRevenue)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatNaira(c.commissionAmount)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 text-xs font-semibold rounded-full border ${
                            STATUS_BADGE[c.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rules.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No commission rules configured yet. Create a default or therapist/service rule to begin accruing commissions.
              </div>
            ) : (
              rules.map((r) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-teal-700" />
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {r.eligibleBasis === 'NET_SERVICE_ONLY' ? 'Net of VAT' : 'Gross Service'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{getRuleScopeLabel(r)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-base font-bold text-teal-800">
                      {r.ruleType === 'PERCENTAGE' ? `${Number(r.rate)}%` : formatNaira(r.rate)}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        r.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {r.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Create Rule Modal */}
      {ruleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">New Spa Commission Rule</h2>
              <button onClick={() => setRuleModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Specificity order: Therapist + Treatment &gt; Therapist Override &gt; Treatment Override &gt; Location Default.
            </p>
            <form onSubmit={handleCreateRule} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rule Name</label>
                <input
                  required
                  value={ruleForm.name}
                  onChange={(e) => setRuleForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Standard Therapist 20% or Hot Stone Bonus"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Therapist (Optional)</label>
                  <select
                    value={ruleForm.therapistId}
                    onChange={(e) => setRuleForm((f) => ({ ...f, therapistId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Treatment (Optional)</label>
                  <select
                    value={ruleForm.spaServiceId}
                    onChange={(e) => setRuleForm((f) => ({ ...f, spaServiceId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Variant (Optional)</label>
                  <select
                    value={ruleForm.variantId}
                    onChange={(e) => setRuleForm((f) => ({ ...f, variantId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">All Variants</option>
                    {services.flatMap((s: any) => (s.variants ?? []).map((v: any) => (
                      <option key={v.id} value={v.id}>
                        {s.name} • {v.name}
                      </option>
                    )))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Department (Optional)</label>
                  <input
                    value={ruleForm.department}
                    onChange={(e) => setRuleForm((f) => ({ ...f, department: e.target.value }))}
                    placeholder="e.g. HAIR, NAILS"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Service Type (Optional)</label>
                  <input
                    value={ruleForm.serviceType}
                    onChange={(e) => setRuleForm((f) => ({ ...f, serviceType: e.target.value }))}
                    placeholder="e.g. HAIR_COLOR, MANICURE"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Rule Type</label>
                  <select
                    value={ruleForm.ruleType}
                    onChange={(e) => setRuleForm((f) => ({ ...f, ruleType: e.target.value as any }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="PERCENTAGE">Percentage (%)</option>
                    <option value="FIXED_AMOUNT">Fixed Amount (₦)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {ruleForm.ruleType === 'PERCENTAGE' ? 'Rate (%)' : 'Flat Payout (₦)'}
                  </label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={ruleForm.rate}
                    onChange={(e) => setRuleForm((f) => ({ ...f, rate: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Eligible Revenue Basis</label>
                <select
                  value={ruleForm.eligibleBasis}
                  onChange={(e) => setRuleForm((f) => ({ ...f, eligibleBasis: e.target.value as any }))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="NET_SERVICE_ONLY">Net Service Revenue Only (Strips Embedded VAT)</option>
                  <option value="GROSS_SERVICE">Gross Service Charge (Excludes Retail &amp; Packages)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 rounded-lg border border-slate-200 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                >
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
